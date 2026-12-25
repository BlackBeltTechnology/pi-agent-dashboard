# Design

## Context

Motivation: see proposal.md - Why. State that shapes the approach:

- The HTTP route grants (`packages/server/src/routes/git-routes.ts:650-681`) and then runs (`:686`) in one request. Its tier is `control` (`packages/shared/src/route-tiers.ts:351`). It is the only production caller of `recordTrust` in `worktree-init-trust.ts`.
- The starter only checks trust, never grants it (`packages/server/src/git-worktree/start-worktree-init.ts:7`).
- The operator-socket gate exists: `holdsLiveCapability` and `isOperatorSocket` (`packages/server/src/pairing/browser-gateway.ts:1963-1971`).
- The closest precedent is `pipeline_trust_open`: gate, validate, admit `cwd`, answer the asking socket (`packages/server/src/access/pipeline-trust-wiring.ts:135-170`).
- The WS tier gate drops a too-low message without an answer (`packages/server/src/pairing/browser-gateway.ts:2263-2274`).
- The client `send` queues messages while the socket reconnects (`packages/client/src/hooks/useWebSocket.ts:331`). Only `sudo_credential_*` is refused instead (`useWebSocket.ts:58-61`).
- The MCP tool `git_worktree_init` forwards its whole body to the route (`packages/mcp-server-plugin/src/server/generated/tools.ts:70`), so it can confirm today.
- Run-only callers send no hash and are unaffected: `packages/client/src/lib/git/auto-init-worktree.ts:81`, `packages/agent-teams-plugin/src/server/openspec/worktree.ts`, `.pi/skills/ship-batch/scripts/runner.ts:729`.
- Every `/api/git/*` endpoint admits `cwd` before any endpoint-specific outcome (`git-operations-api`, "Git endpoints admit the cwd before endpoint-specific validation").
- An unlisted server frame is class `transcript` and is shed under backpressure (`packages/server/src/pairing/browser-gateway.ts:189`).
- `mirror.grant` writes the choice, then the trust, then the pi snapshot. A snapshot failure throws after the trust is stored (`packages/server/src/access/pi-trust-mirror-service.ts:368-387`).
- A failed run renders in `WorktreeInitChip`, in `FolderActionBanner` (compact label and live region) and in `WorktreeInitStack` (raw code).

## Goals / Non-Goals

**Goals:**
- One code path records worktree-init trust, reachable only from an operator socket.
- A confirm is never replayed, never unanswered from the user's point of view, and never reported as done when it was not.

**Non-Goals:**
- Stopping a same-user process that forges browser headers, drives a tab or writes the trust file. The capability is a provenance signal, not authentication (`packages/server/src/access/capability-issuance.ts`, header comment).
- Native-only approval inside Electron, as pipeline trust has. This prompt follows the access-grant dialog, which the web page answers.
- A pending-request registry. The prompt is opened by the user's own click, so there is nothing to queue or expire.
- Changing the setup prompt's layout or wording. Its choices are only disabled while the approval is sent.

## Decisions

### D1 - Trust is recorded over WebSocket only (durable)

- **Context:** any `networkGuard` caller can approve its own hook over HTTP.
- **Choice:** `worktree_init_confirm` on an operator socket. HTTP answers 400 `confirm_over_ws` whenever `confirmHash` is present, after `cwd` validation and before hook lookup. Presence is `confirmHash !== undefined`, so `null` and `""` are refused too.
- **Rejected:** requiring `X-Pi-Grant-Channel` on HTTP. The client sends it same-origin only, so the cross-origin shell and zrok would lose the prompt.
- **Rejected:** ignoring `confirmHash`. An old tab would loop through the prompt with no explanation.

### D2 - Confirming needs operate tier (durable)

- **Context:** the HTTP confirm needed only `control`.
- **Choice:** list `worktree_init_confirm` as `operate`, with the other trust grants (`packages/shared/src/ws-message-tiers.ts`). A `control` user can still run a trusted hook but can no longer trust one.
- **Rejected:** `control`. It would make arbitrary repository shell easier to approve than a folder grant.

### Other decisions

- **D3 - Handler module.** New `packages/server/src/git-worktree/worktree-init-confirm.ts` exports `createWorktreeInitConfirm({ gateway, admission })`. `server.ts` registers it with a literal `registerHandler("worktree_init_confirm", …)`, because the bus-client verb-completeness test scans for that call. Run that package's `codegen` so the test knows the new verb.
- **D4 - Order.** usable `requestId` → operator gate → shape and scope → `admitRouteCwd` → `resolveConfigRootAsync` on the admitted `token.canonCwd`, never on `msg.cwd` (the run route resolves the same path, so the trust keys match) → `readInitHook` → hash compare → operator gate again → grant → answer. The admission token is released in `finally`. The gate and the grant run with no `await` between them.
- **D5 - Grant moves, with two fixes.** The scope check, `mirror.grant` and `live.setChoice` move from the route into the handler. A non-boolean `piTrust` is still ignored.
  - A `project` grant calls `recordTrust(…, { strict: true })` with or without a mirror, so a failed write is never answered `ok`.
  - The handler notes when `recordTrust` returned. If `mirror.grant` throws after that, only the pi snapshot failed: answer `ok` and log a warning. Any other throw inside the grant step (choice, live choice, trust store), with or without a mirror, answers `trust_not_recorded`.
- **D6 - Refusal is answered.** A socket without a capability gets `not_operator`. The code is decided before `cwd` is touched, so it reveals nothing. A tier-gate drop stays silent and the client timeout covers it. A throw or rejection outside the grant step answers `internal_error`: the gateway does not await custom handlers (`browser-gateway.ts:2697`), so the handler catches its own.
- **D7 - Client module.** New `packages/client/src/lib/git/worktree-init-confirm.ts`: `connect(onMessage, send)` wired from `App.tsx` like `pipelineTrustStore`, plus `confirm(params): Promise<{ ok: true } | { ok: false; code }>`. Results match on `requestId`; unknown ids are ignored. A `send` verdict other than `handed` settles at once as `connection_lost`. `App.tsx` connects it in one effect with deps `[onMessage, send, ws, wsUrl]`, whose cleanup settles pending confirms as `connection_lost`. `ws` alone is too late on a server switch, because the new socket can wait for a ticket (`useWebSocket.ts:290-304`). 15 s without an answer settles as `confirm_timeout`.
- **D8 - Never queued.** `refuseUnqueueable` also refuses `worktree_init_confirm`. A trust grant must not fire after a reconnect the user has forgotten.
- **D9 - One app-level prompt host.** The flow moves out of `WorktreeInitButton` into `packages/client/src/lib/git/worktree-init-approval.ts`. `WorktreeInitPromptHost`, mounted once in `App.tsx` beside `PipelineTrustHost`, renders the prompt. No banner state can then lose it. Today the button owns the prompt, and a revealed compact banner collapses and unmounts it on the first click (`packages/client/src/components/folder/FolderActionBanner.tsx:147-149`).
  - A click or Retry starts a run as today: `initStore.startRun`, then `POST /init`. `init_untrusted` dismisses that run and opens the prompt, whoever asked. A start is ignored while a run is live or a prompt is open for that `cwd`, so a double click sends one request.
  - The prompt stays open with its choices disabled until the confirm settles. Closing it then only hides it. No run is shown meanwhile.
  - `ok` starts the run, unless one is already live. `hash_mismatch` starts over with a plain run request.
  - The flow calls the row's status refetch when it settles, so a collapsed row does not keep a stale "untrusted" status.
  - A server switch resets the flow in `clearInMemoryState` (`App.tsx:1092`): prompt and pending confirm are dropped, and a late answer opens and starts nothing.
- **D10 - Refused state.** A failed approval is a failed run in `initStore` with a new field `approval: "refused" | "unconfirmed"`, its sentence as `message` and no `code`. The next start replaces it like any failed run. The accepted mock is `mockups/2026-12-22-setup-script-approval-refused`.
  - The title follows the field: "Script not approved" for an answered refusal, "Approval not confirmed" for `confirm_timeout` and `connection_lost`, where the trust may already be stored.
  - `WorktreeInitChip` shows title, sentence and the shipped Retry. The compact chip of `FolderActionBanner` shows the title with the shield glyph. `WorktreeInitStack` shows the title where it shows a code today.
  - Own sentences too for `cwd_not_admitted` ("The dashboard doesn't know this folder. Pin it, then try again."), `cwd_admission_unavailable` (the existing `err.cwd_admission_unavailable`) and `no_hook` ("This folder no longer has a setup script."). `bad_request` and `internal_error` share "Something went wrong while approving the script." The raw code goes to the browser console only.
- **D11 - Notices.** "Runs for new worktrees here" is set after `ok`, "Not run" after "Don't run". The flow keeps them per `cwd` until the next start. The button renders them, beside the run chip too: today the chip replaces the first one at once, so it is never seen.
- **D12 - Exposure lists.** The new verb joins the MCP denylist as self-approval risk, `ws-message-scope.ts` as non-session, and `ws-road-classification.ts` as `access.write`. The result frame joins `frameClassOf` as `state`, keyed by `requestId`, so backpressure never sheds it.
- **D13 - Logging.** One server line per outcome: `worktree_init.confirm { ok, code?, scope?, configRoot?, reason? }`. `reason` is the redacted error text of a failed write. `configRoot` appears only after admission; the hook body never does.

```mermaid
sequenceDiagram
  participant U as User
  participant C as Client
  participant W as Gateway (WS)
  participant H as POST /init
  C->>H: run (no hash)
  H-->>C: init_untrusted { hook, hash }
  U->>C: "This session" / "Always for this folder"
  C->>W: worktree_init_confirm
  W->>W: gate, admit cwd, compare hash, gate, record
  W-->>C: worktree_init_confirm_result ok
  C->>H: run (no hash)
  H-->>C: run result
```

## Seams under test

- **Browser gateway socket** (existing; real gateway with fake sockets, as `browser-gateway-pipeline-trust.test.ts`). Catches gate, tier, admission, codes, scope and mirror wiring. Misses a real browser's upgrade headers.
- **`POST /api/git/worktree/init`** (existing; Fastify inject, `routes-git-worktree-init.test.ts`). Catches the HTTP refusal and run-after-trust. Misses WebSocket behaviour.
- **`WorktreeInitButton` and the prompt host rendered with a fake socket** (existing component plus the new host, socket fed through the new client module). Catches confirm-then-run order, failures, timeout and notice. Misses the real server.
- **`FolderActionBanner` and `WorktreeInitStack` rendered** (existing components). Catch the refusal wording in the compact chip and the multi-run list, and approving and retrying from the compact chip. Miss the sidebar around them.
- **`useWebSocket().send`** (existing). Catches queueing of a confirm. Misses UI.
- **MCP denylist and verb classification tables** (existing coverage tests). Catch an exposed or unclassified verb. Miss runtime behaviour.
- **Dashboard page in the docker harness** (existing Playwright). Catches capability issuance, the whole flow and restart. Too slow for edge cases.

## Risks / Trade-offs

- [The trust is stored but the pi snapshot is stale] → logged; the next mirror refresh rewrites it.
- [A `control` user's confirm is dropped silently] → the timeout text names missing permission as a possible cause.
- [A stale tab posts `confirmHash` to a new server] → 400 whose error text says to reload the page.
- [A new client meets an old server, e.g. a remote shell] → no answer; the row fails after 15 s. Updating the server fixes it.
- [Confirm recorded but the answer is lost] → Retry sends a plain run, which succeeds because the trust exists.
- [The hook changes between confirm and run] → the run re-checks the hash and answers `init_untrusted`.

## Migration Plan

- No data migration: `worktree-init-trust.json` keeps its format and existing grants stay valid.
- Server and client ship together. Deploy with a client build and a server restart.
- Rollback: revert the commit. Grants made over WebSocket stay valid for the old code.
- **BREAKING** for scripts and MCP callers that send `confirmHash`: trust the hook once in the dashboard, then call the endpoint without it.
