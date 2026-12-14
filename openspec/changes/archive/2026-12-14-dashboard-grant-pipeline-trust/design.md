# Design

## Context

See proposal.md - Why.

Current state (cited):

- **Trust store.**
  - `~/.pi/openspec-pipeline-trust.json`, key `<mainRoot>\0<commandsHash>`.
  - Written by `recordTrust()` with a plain `writeFileSync` (`packages/openspec-pipeline/src/trust.ts:64-71`).
  - `trust --grant` refuses a non-TTY caller (`trust.ts:108`) and asks for `trust <hash8>` (`trust.ts:117`).
  - `describeTrusted()` lists every hashed leaf (`trust.ts:82`).
  - `findMainRoot` runs `spawnSync("git", …)` without a timeout (`trust.ts:74-79`).
- **Config resolution.**
  - `resolveConfig` (`config.ts:559`) finds the config through `findProjectRoot(cwd)` (`config.ts:545`). That function walks up until a `.git` or the filesystem root.
  - The hash replaces a default rubric with the constant `DEFAULT_RUBRIC_SYMBOL` (`config.ts:24`, `hashView` `config.ts:457`). It does not depend on where the config lives, but the config read does: a worktree can hold an edited config that differs from the main checkout's.
- **Dashboard discovery.**
  - `dashboard.url` is hashed (`COMMANDS_HASH_ALLOWLIST`, `config.ts:32-39`) and `null` in this repo.
  - The pipeline already finds the local dashboard through `resolveDashboardPorts(env, readDashboardFileConfig())` (`packages/openspec-pipeline/src/ports.ts`; used by `openspec-deps-gate.ts:81`, `setup/detect.ts:209`). `readDashboardFileConfig` reads only `port`/`piPort`, not `host`.
- **Local proof.**
  - With `requireLocalProof` (default true, `packages/shared/src/config.ts:1778`), a non-`observe` loopback request needs `X-Pi-Local-Proof` (`packages/server/src/auth/localhost-guard.ts:461-476`).
  - The header comes from `httpProofHeaders` (`packages/shared/src/local-credential-proof.ts:203`). It binds an address literal (`canonicalBinding`, `:66`), so `localhost` throws, and `localDialHost(bindHost)` (`:182`) picks the literal.
  - In-handler verified-proof-only precedent: `packages/server/src/routes/pi-trust-query-routes.ts:153-160`.
- **Tiers.** Every `/api` route needs a tier in `packages/shared/src/route-tiers.ts`, and every browser WS type needs one in `packages/shared/src/ws-message-tiers.ts`. Both are enforced by coverage tests.
- **Eligibility and settle.**
  - `ProvisioningRegistry.checkEligibility()` checks the kill switch, the prompt toggle, host gate `enforce` and operator count (`packages/server/src/access/provisioning.ts:391-398`).
  - Provisioning settles over WebSocket, only from a socket that `holdsLiveCapability(ws)` and is operate-tier (`packages/server/src/pairing/browser-gateway.ts:1950`). This works from the cross-origin shell.
  - Capability issuance relies on provenance signals, not authentication (`packages/server/src/access/capability-issuance.ts` header).
- **Cwd admission.** `admitRouteCwd` (`packages/server/src/lib/route-admission.ts:57`) is the shared guard for any route that takes a `cwd` (`core-cwd-admission`).
- **Electron.**
  - The server knows it was launched by Electron from `PI_DASHBOARD_ELECTRON_INSTANCE` (`packages/server/src/runtime-overlay/runtime-doctor.ts:55`).
  - Main dials its local server with proof through `localApiBase` + `localProofHeaders` (`packages/electron/src/lib/local-proof-bootstrap.ts:34-49`).
  - `navigateToServer` can move the main window to a remote server (`local-proof-bootstrap.ts:217-250`).
  - Electron updates the server through runtime overlays independently of the shell (`main.ts:829`).
  - `BUNDLED_WORKSPACE_PKGS` lists the workspace packages copied into the app (`packages/electron/scripts/bundle-server.mjs:143`).
  - `MessageBoxOptions.signal` needs a parent window on macOS (Electron typings).
- **Package build.** `packages/openspec-pipeline` ships only `dist/` (gitignored), built with `"declaration": false` and no `exports`. Its `prepare` runs `../../scripts/tsc7.mjs`. The server runs under jiti from source.
- **Boot-parent liveness.** `computeBootParentAlive()` (`packages/server/src/lifecycle/boot-parent-liveness.ts`, surfaced at `routes/system-routes.ts:1318`).

## Goals / Non-Goals

Goals:
- One human decision with three entry points: the terminal; the Electron native box (with a read-only, main-owned "Show all" window) when the desktop app launched the server and is alive; the web dialog otherwise.
- One trust store.
- Nothing shown that a requester supplied.

Design-level non-goals:
- No change to the hash or the trust key.
- No session-scoped pipeline trust.
- No remote write of the trust file.
- The worktree-init confirm hole is a separate change: `worktree-init-confirm-over-ws`.

## Decisions

### D1 — One trust core, imported from source by the server (durable)

Context: the dialog must show exactly what `exec` will run.

Choice:
- `@blackbelt-technology/pi-dashboard-openspec-pipeline` gains `exports["./trust-core.js"] → "./src/trust-core.ts"` (plus `"./package.json"`), the same source-export pattern as `packages/shared`.
- The server imports it under jiti and typechecks it from source, so no `dist/` build and no second tsconfig are needed.
- `trust-core.ts` re-exports `resolveConfigIn`, `describeTrusted`, `findMainRootAsync`, `isTrusted`, `recordTrust` and `trustFilePath`:
  - `resolveConfigIn` resolves bounded to the checkout (D2).
  - `findMainRootAsync` uses async `execFile` with a 5 s timeout and **fails closed**: a timeout or error is `git_unavailable`, never a fallback to `projectRoot`.
- The CLI keeps its sync code paths.
- Electron: `BUNDLED_WORKSPACE_PKGS` adds `"openspec-pipeline"`, and `bundle-server.mjs` strips `scripts.prepare` from bundled workspace manifests, next to the `devDependencies` strip it already does (the package's `prepare` calls `../../scripts/tsc7.mjs`, which does not exist in the bundle). The bundle-freshness inputs already include `packages/*/src`.
- Electron main never loads the trust core (D5).

Version skew with a separately installed CLI → `hash_mismatch` at create → the terminal fallback.

Rejected alternatives:
- (a) A requester-named CLI path. The agent controls it.
- (b) A server re-implementation. Two sources of truth.
- (c) A built `dist/` export. Needs a second build that tests and bundles miss (review finding).

### D2 — Requests are built from an admitted checkout (durable)

Entry points:
- `POST /api/pipeline-trust/requests { cwd, commandsHash?, trustFile }` (tier `operate`, local proof)
- The WS `pipeline_trust_open { cwd, clientRequestId }` (D3)

Both run the same create path:
1. Admit `cwd` with `admitRouteCwd`. Map `indeterminate` to the shared 503 `cwd-admission-unavailable`, and `releaseAdmission` in `finally`.
2. Resolve with `resolveConfigIn(token.canonCwd)`. The config's `projectRoot` must be `canonCwd` itself or the nearest ancestor holding `.git` (a checkout root, worktrees included). A config found above a non-git folder is `no_config`.
3. Derive `mainRoot` (fail closed), the hash and the lines.

Refusals, none of which create or announce a request:
- `other_trust_file`: the caller's `realpath(trustFile)` differs from the server's `realpath(trustFilePath())`.
- `hash_mismatch`, `already_trusted`, `no_config`, `config_invalid` (with the resolver's lines), `git_unavailable`.
- Ladder: kill switch; host gate `enforce`; an approver (an operator socket, or a live Electron boot parent under D5); and, for the HTTP create only, prompting enabled.

Keying and bounds:
- Pending requests are keyed by `projectRoot + commandsHash`. The same key returns the pending id; a new hash for the same `projectRoot` supersedes the older one.
- HTTP creates: at most 2 pending, rate-limited per `projectRoot` (3 per 10 minutes).
- WS (human) opens: at most 2 more pending, never rate-limited.
- TTL 10 minutes; terminal states kept 10 minutes; memory-only.
- Before settling, the stored `projectRoot` is re-admitted.

### D3 — Web approval: WebSocket, capability, phrase, re-verify (durable)

Browser → server messages (both `operate` in `ws-message-tiers.ts`, accepted only when `holdsLiveCapability(ws)`, as with `provision_response`):
- `pipeline_trust_open`
- `pipeline_trust_response { id, decision, phrase }`

Server → browser messages (capability-holding operate sockets only):
- `pipeline_trust_request { …payload, nativeOnly }`
- `pipeline_trust_state { id, state: "approved"|"denied"|"expired"|"superseded" }`
- `pipeline_trust_reply { clientRequestId | id, ok, code? }`
- A snapshot of pending requests is sent when a socket is issued its capability, so a reloaded tab gets its dialog back.

Wiring: the new types are classified in `frameClassOf` (`state`), `ws-road-classification.ts` and `ws-message-scope.ts`. The new routes are classified in `route-tiers.ts` and `http-road-classification.ts`.

On approve, in order:
1. Request still pending.
2. Ladder.
3. Not `nativeOnly` (D5).
4. `phrase === "trust " + hash.slice(0,8)`.
5. Re-admit `projectRoot`, re-resolve, refuse `hash_mismatch` on change.
6. `recordTrust(mainRoot, hash)`.

No HTTP route settles a request. The first terminal transition wins.

### D4 — `trust --request` (durable: public CLI contract)

- **Discovery.** The CLI never reads a config value. Host comes from `PI_DASHBOARD_HOST`, else `bindHost` in `~/.pi/dashboard/config.json` (`readDashboardFileConfig` extended); port comes from `resolveDashboardPorts`. It dials `localDialHost(host)` (an address literal) and mints `X-Pi-Local-Proof` from `~/.pi/dashboard/local/token`.
- **Vendored code.** `httpProofHeaders`, `canonicalBinding` and `localDialHost` are vendored from `packages/shared/src/local-credential-proof.ts` into `src/vendored/`. `sync-vendored.mjs` and `vendored-drift.test.ts` gain the file.
- **No dashboard.** No token, a connection error, or any refusal → the terminal fallback, exit 4.
- **Wait.** Poll local `isTrusted()` and `GET /api/pipeline-trust/requests/:id` (tier `observe`, response `{ state }` only) every 2 s:
  - trusted → exit 0
  - a terminal non-approved state, a 404, 3 consecutive connection errors, or 11 minutes elapsed → exit 4
- **Orphans.** A killed CLI leaves its request to expire (TTL), and the dialog says who asked and when.

### D5 — Inside the desktop app only the native path approves (durable)

Context: an agent can drive or forge a browser tab; the user chose native-only inside Electron.

`nativeOnly` holds while the server was launched by Electron (`PI_DASHBOARD_ELECTRON_INSTANCE`) **and** its boot parent is alive (`computeBootParentAlive()`, `packages/server/src/lifecycle/boot-parent-liveness.ts`).
- This fails closed from boot.
- A server that outlives its app falls back to the web dialog.
- Electron attached to an external server (attach mode) does not change anything; the web dialog applies there.

Native routes `GET /api/pipeline-trust/native/pending` and `POST /api/pipeline-trust/requests/:id/native-result { result: "trusted"|"denied" }`:
- In the handler they require a verified local proof from a loopback peer with no forwarding headers (`pi-trust-query-routes.ts:153-160` precedent). Bearer, OAuth and trusted-network callers are refused.
- `native-result` never writes trust. `"trusted"` is accepted only when `isTrusted` already holds, and `"denied"` only ends the request.

Main serves the server it launched, whatever its window shows. It polls native-pending every 2 s and opens at most one approval per id:
1. Take `projectRoot`, `mainRoot`, `commandsHash` and the lines from its own launched server. The server recomputed them from disk; the renderer is never involved.
2. Show (or re-create) the main window as the parent, then `dialog.showMessageBox(parent, …)` with: project, full hash, the first 8 lines and "…and N more", and **Deny** (default and cancel), **Show all**, **Trust**. One 120 s `signal` covers the whole approval.
3. **Show all** opens a read-only main-owned `BrowserWindow` with no preload, no IPC, no dashboard origin, and the lines rendered into a bundled static page. Closing it re-shows the box.
4. On **Trust**, re-read the request state: still pending, same hash. Then write with the vendored `recordTrust` (`src/vendored/` copy of the trust-store writer, with a drift test) and post `native-result`. Anything else, including a stale request → no write.
5. On Deny or timeout → post `denied`.

Rejected alternatives:
- (a) Renderer-initiated review. The decision would pass through the web layer.
- (b) A lease for attach mode. It deadlocks without a runtime tree (review finding).
- (c) A native approve route. Any local-proof holder, the agent included, could call it.

### D6 — Trust written elsewhere settles requests (one line)

For pending requests, the registry checks `isTrusted` every 2 s. A trusted hash moves the request to `approved` and broadcasts `pipeline_trust_state`.

### D7 — Human-triggered surface (one line)

`GET /api/pipeline-trust/status?cwd=` (tier `operate`; admitted; bounded resolve; fail-closed git; no config command runs) returns `{ hasConfig, valid, trusted, projectRoot, mainRoot }`. The OpenSpec settings Folders list shows "Pipeline config untrusted · Review & trust", which sends `pipeline_trust_open`.

### D8 — Skills step 0 (one line)

Interactive runs: on `trust --check` exit 4, run `CLI trust --request`. Only exit 0 continues; any other exit or a killed command means STOP with the terminal instruction. Headless runs never call `--request` and keep `SHIP_IT_BLOCKED.md`.

### D9 — Atomic trust writes (one line)

The writer (the package's and the vendored copy) re-reads the map, writes a unique temp file (`.<name>.<pid>.<rand>.tmp`, mode 0600) in the same directory, `rename`s it with a Windows `EPERM`/`EBUSY` retry (3×50 ms), and writes through a symlinked path's `realpath`. Concurrent writers can still lose an update. That is accepted, and the terminal re-grant is the recovery.

## Seams under test

- `openspec-pipeline trust --request` CLI (new): no config value used, address-literal proof, `other_trust_file`, wait-loop exits (trusted, terminal, 404, connection loss, deadline). Misses the UI.
- `PipelineTrustRegistry` (new; the server's unit of truth): keys, supersede, HTTP/WS slot split, TTL, rate limit, ladder, observed approval. Misses transport.
- `/api/pipeline-trust/*` routes via Fastify inject (existing seam): admission, bounded resolve, tiers, verified-proof-only native routes, no echo of requester text. Misses WS.
- Browser-gateway WS handlers (existing gateway seam): capability/tier gating, admission on open, `nativeOnly`, phrase, re-hash, replies, connect snapshot. Misses rendering.
- Client `PipelineTrustDialog` + OpenSpec settings folder row via RTL (existing client seam): phrase gating, the desktop-app state, refusal replies. Misses native UI.
- Electron main `pipeline-trust` module with `dialog`, `BrowserWindow`, `fetch` and timers injected (new; main logic is otherwise untestable): only launched-server requests, one approval per id, Deny default, Show all read-only, one 120 s timeout, stale-request re-check, write only on Trust. Misses a real OS dialog.
- `trust-core` source export (new): resolves from server typecheck and under jiti; vendored writer and proof helpers match by drift test. Misses runtime skew.
- `skill-contract.test.ts` (existing, `packages/openspec-pipeline/src/__tests__/`): skills step 0 wording (interactive `trust --request`, exit-0-only continue, headless unchanged). Misses runtime skill behaviour.
- `bundle-server.mjs` (existing script test seam): `openspec-pipeline` bundled with `scripts.prepare` stripped. Misses a full installer run.

## Risks / Trade-offs

- [Same-user process forges browser provenance, drives a tab or terminal, or writes the file] → Non-goal, stated plainly. Inside Electron the web path is closed (D5). Outside it, the web path is as strong as the terminal path.
- [Version skew with a separately installed CLI] → `hash_mismatch`, then the terminal fallback.
- [Electron window navigated to a remote server] → main still serves the server it launched (D5). The native box re-shows the main window as its parent.
- [Second dashboard (non-Electron) on the same HOME] → its web dialog can approve the same hash, because trust is per user. Accepted: that is another local server the user runs.
- [Request spam] → keyed slots, separate HTTP and human slot pools, rate limits, TTL.
- [Server under jiti imports pipeline source] → a server restart picks up pipeline edits; the implement matrix gains "openspec-pipeline src (trust core) → restart the server".

## Migration Plan

Additive: no route or file format changes for existing callers. Rollback is a code revert. Existing grants stay valid, and the terminal path is unaffected.
