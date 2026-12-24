# OpenSpec pipeline package

Package `packages/openspec-pipeline` (`@blackbelt-technology/pi-dashboard-openspec-pipeline`). Portable plan → implement → ship flow for any git repo. Works without dashboard. User docs: `packages/openspec-pipeline/README.md`. See change: add-portable-openspec-pipeline.

## Parts

- 4 skills in `packages/openspec-pipeline/.pi/skills/`: `plan-proposal`, `ship-it`, `ship-change`, `setup-openspec-pipeline`.
- 1 agent `agents/CodeReviewer.md`. No `pi.agents` manifest key. Resolved via subagents package tier.
- 1 compiled CLI `openspec-pipeline <sub>` = `dist/cli.js`. Built on `prepare` via `scripts/tsc7.mjs`. No `tsx`.
- 1 JSON Schema `schema/openspec-pipeline.v1.json`. Generated from `src/schema.ts` `toJsonSchema()`. Drift test.
- Runtime dep `yaml` only. No workspace import. Skills never use `npx`. Skill runs `node "<skill dir>/../../../dist/cli.js"`.
- Depends on `eng-disciplines` (`review-code` = default review rubric).
- Source export `./trust-core.js` → `src/trust-core.ts`. Server + Electron bundle consume source, not `dist/`. See Trust request.

## Flow

```mermaid
flowchart LR
  W[setup-openspec-pipeline] -->|writes| C[(.pi/openspec-pipeline.json)]
  C --> R[config --json]
  P[plan-proposal] --> R
  S[ship-it] --> R
  L[ship-change] --> R
  R -->|resolved + configHash + commandsHash| T{trust --check}
  T -->|exit 0| X[exec configKey]
  T -->|exit 4| H[human: trust --grant on TTY]
  H --> X
  P -->|plan commit on base, STOP| S
  S -->|isolate enter / integrate| I[isolate]
  S -->|step 4.5| V[review-prompt + review]
  S --> L
  L -->|isolate finish| I
```

Order: wizard once → `plan-proposal` (base branch, stops at isolation boundary) → `ship-it` (implement + test gate + review) → `ship-change` (verify, PR, CI, merge, archive, cleanup).

## Config path

- `src/config.ts` = only reader of `.pi/openspec-pipeline.json`. Walks up from cwd, stops at `.git`.
- Pipeline: shape check (`src/schema.ts` `CONFIG_SCHEMA`, unknown key = error) → value checks → defaults → mode implications → `{change}`/`{baseRef}` expansion.
- Output: resolved object + `configHash` + `commandsHash` + `projectRoot`.
- Exit: 0 ok · 1 invalid · 2 usage · 3 file missing (names `setup-openspec-pipeline`).
- Value checks run BEFORE substitution. Refs `[A-Za-z0-9._/-]`, no leading `-`. Git called with argv arrays + `--`.
- `in-place` implies `forge.pr=false`, `review.remote.engine=none`, `git.integrate=none`, `gates.staleChangeDirs=false`. Unset → filled. Explicit opposite → error.
- Skills hold no repo literals. Scan test `skill-contract.test.ts` bans `develop`, `.worktrees`, `npm test`, `docker/test-up.sh`, `coderabbitai` outside ```` ```example ```` fences.

## Trust

```mermaid
sequenceDiagram
  participant Sk as skill
  participant Ex as exec
  participant Tr as trust store
  Sk->>Ex: exec verify.test
  Ex->>Ex: resolve config, compute commandsHash
  Ex->>Tr: mainRoot + hash known?
  alt trusted
    Ex->>Ex: expand templates, spawn shell
    Ex-->>Sk: child exit (3/4 remapped to 1)
  else untrusted
    Ex-->>Sk: stderr "exec: untrusted", exit 4
  end
```

- Store `~/.pi/openspec-pipeline-trust.json` (HOME-aware). Key `<mainRoot>\0<commandsHash>`.
- `mainRoot` = parent of `git rev-parse --path-format=absolute --git-common-dir`. Worktrees share grant.
- `commandsHash` = sha256 canonical resolved config minus non-executable allowlist. Default rubric hashed as `<default:eng-disciplines/review-code>`.
- `trust --grant` needs TTY on stdin+stdout, prints every hashed leaf, typed `trust <hash8>`. Else exit 4. Agent cannot self-grant.
- Exit 4 = untrusted only. Child exit 3/4 → 1 + `exec: child exited N`.
- Headless untrusted → `SHIP_IT_BLOCKED.md`, nothing runs.
- Impl: `src/trust.ts`, `src/exec.ts` (re-exports `execMain`).

## Trust request (change: dashboard-grant-pipeline-trust)

See change: dashboard-grant-pipeline-trust.

Human approval without terminal. Same store, key, and hash as `trust --grant`.

```mermaid
sequenceDiagram
  participant Sk as skill step 0
  participant CLI as trust --request
  participant S as dashboard server
  participant H as human
  Sk->>CLI: trust --check exit 4
  CLI->>S: POST /api/pipeline-trust/requests + X-Pi-Local-Proof
  alt refused or already trusted
    S-->>CLI: refusal code, no request created
  else pending
    S-->>CLI: request id
    loop every 2 s, max 11 min
      CLI->>CLI: isTrusted on local store
      CLI->>S: GET /api/pipeline-trust/requests/id
      S-->>CLI: state only
    end
    H->>S: native-result or pipeline_trust_response
    S->>S: recordTrust
  end
  CLI-->>Sk: exit 0 trusted, else exit 4
```

- Files: `src/trust-core.ts` (source export), `src/trust-store.ts` (atomic writer), `src/trust.ts` (`--request` mode).
- Entry points: CLI `trust --request`; web `PipelineTrustDialog` over WS; Electron native box (`packages/electron/src/lib/pipeline-trust-main.ts`).
- D1 trust core: `exports["./trust-core.js"]` + `./package.json`. Server imports under jiti, typechecks from source. No `dist/` build, no second tsconfig.
- D1 exports: `resolveConfigIn`, `describeTrusted`, `findMainRootAsync`, `isTrusted`, `recordTrust`, `trustFilePath`.
- D1 fail closed: `findMainRootAsync` = async `execFile`, 5 s timeout. Timeout or error → `git_unavailable`. Never falls back to `projectRoot`.
- D1 bundle: `BUNDLED_WORKSPACE_PKGS` += `openspec-pipeline`. `bundle-server.mjs` strips `scripts.prepare` from bundled workspace manifests.
- D1 skew: separately installed CLI → `hash_mismatch` at create → terminal fallback.
- D2 admitted checkout: `POST /api/pipeline-trust/requests {cwd, commandsHash?, trustFile}` (tier `operate`, local proof) and WS `pipeline_trust_open {cwd, clientRequestId}` share one create path.
- D2 create: `admitRouteCwd` (`indeterminate` → 503 `cwd-admission-unavailable`; `releaseAdmission` in `finally`) → `resolveConfigIn(canonCwd)` → `projectRoot` must equal `canonCwd` or nearest `.git` ancestor (worktrees included), else `no_config` → `mainRoot` (fail closed), hash, lines.
- D2 refusals (no request created): `other_trust_file`, `hash_mismatch`, `already_trusted`, `no_config`, `config_invalid`, `git_unavailable`. Ladder: kill switch, host gate `enforce`, approver present (operator socket or live Electron boot parent). HTTP also requires prompting enabled.
- D2 keys: `projectRoot + commandsHash`. Same key → same pending id. New hash, same root → supersedes older.
- D2 bounds: HTTP ≤2 pending, 3 creates / 10 min per `projectRoot`. WS ≤2 more pending, no rate limit. TTL 10 min. Terminal states kept 10 min. Memory only. Stored `projectRoot` re-admitted before settle.
- D3 web approval WS-only: browser → `pipeline_trust_open`, `pipeline_trust_response {id, decision, phrase}`. Tier `operate`. Accepted only from `holdsLiveCapability(ws)` sockets.
- D3 server → browser: `pipeline_trust_request {…, nativeOnly}`, `pipeline_trust_state {id, state}` (`approved|denied|expired|superseded`), `pipeline_trust_reply {clientRequestId|id, ok, code?}`. Pending snapshot sent on capability issue.
- D3 approve order: pending → ladder → not `nativeOnly` → `phrase === "trust " + hash.slice(0,8)` → re-admit + re-resolve (`hash_mismatch` on change) → `recordTrust(mainRoot, hash)`.
- D3 no HTTP route settles. First terminal transition wins.
- D4 `trust --request` contract: exit 0 = trusted. Exit 4 = everything else (no dashboard, refusal, terminal non-approved state, 404, 3 consecutive connection errors, 11 min deadline).
- D4 discovery: never reads `dashboard.url`. Host: `PI_DASHBOARD_HOST` → `bindHost` (`~/.pi/dashboard/config.json`) → default. Port: `resolveDashboardPorts`. Dial `localDialHost(host)` (address literal). Proof `X-Pi-Local-Proof` minted from `~/.pi/dashboard/local/token` via vendored `src/vendored/local-credential-proof.ts`.
- D4 wait: poll local `isTrusted()` + `GET /api/pipeline-trust/requests/:id` (tier `observe`, `{state}` only) every 2 s. Killed CLI → request expires by TTL; dialog shows requester + time.
- D5 native-only: `nativeOnly` = `PI_DASHBOARD_ELECTRON_INSTANCE` set AND `computeBootParentAlive()` true. Fails closed from boot. Server outliving app → web dialog. Electron attach mode → web dialog.
- D5 native routes: `GET /api/pipeline-trust/native/pending`; `POST /api/pipeline-trust/requests/:id/native-result {result: "trusted"|"denied"}`. Require verified local proof, loopback peer, no forwarding headers. Bearer, OAuth, trusted-network refused.
- D5 native-result never writes trust. `trusted` accepted only if `isTrusted` already holds. `denied` only ends request.
- D5 native box (main process): polls pending every 2 s, ≤1 approval per id. Values from main's own launched server. `dialog.showMessageBox(parent, …)`: project, full hash, first 8 lines + "…and N more". Buttons: Deny (default + cancel), Show all, Trust. One 120 s `signal` per approval.
- D5 Show all: read-only main-owned `BrowserWindow`. No preload, no IPC, no dashboard origin. Lines rendered into bundled static page. Close re-shows box.
- D5 Trust: re-read state (still pending, same hash) → vendored `recordTrust` (`packages/electron/src/lib/vendored/trust-store.ts`, drift-tested) → post `native-result`. Stale or mismatch → no write. Deny or timeout → `denied`.
- D5 rejected: renderer-initiated review; attach-mode lease (deadlocks); native approve route (any local-proof holder could call it).
- D6 trust written elsewhere: registry checks `isTrusted` every 2 s. Trusted hash → `approved` + `pipeline_trust_state`.
- D7 status: `GET /api/pipeline-trust/status?cwd=` (tier `operate`; admitted; bounded resolve; fail-closed git; no config command runs) → `{hasConfig, valid, trusted, projectRoot, mainRoot}`. OpenSpec settings Folders row "Pipeline config untrusted · Review & trust" → `pipeline_trust_open`.
- D8 skills step 0: interactive: `trust --check` exit 4 → `trust --request`. Only exit 0 continues. Other exit or killed → STOP with terminal instruction. Headless: never calls `--request`; keeps `SHIP_IT_BLOCKED.md`.
- D9 atomic write: re-read map → unique temp `.<name>.<pid>.<rand>.tmp` (0600, same dir) → `rename`. Windows `EPERM`/`EBUSY` retry 3×50 ms. Symlinked path → `realpath`. Concurrent writers may lose update; terminal re-grant recovers.
- Non-goals: hash or trust-key change; session-scoped trust; remote trust-file write; worktree-init confirm (`worktree-init-confirm-over-ws`).
- Risk: same-user process forges browser provenance, drives tab or terminal, or writes file → non-goal. Second non-Electron dashboard on same HOME can approve same hash (trust is per user).

## Task tick guard

See change: guard-task-ticks.

pi extension `pi.extensions` → `src/extension.ts`. Holds agents to at most one task open → done per tool call. Checklist is user's live progress view; tick and `git commit` in separate calls. Pure logic `src/tick-guard.ts`, shell reader `src/shell-reader.ts`, `src/sed-ticks.ts` (reads which tasks in-place `sed`/`perl` ticks), task parser `src/task-lines.ts` shared with `manifest defer --write`. Never writes `tasks.md`.

- Setting `tasks.tickGuard` = `block` (default) | `warn` | `off`, in `.pi/openspec-pipeline.json` of checkout that HOLDS `tasks.md` (worktree's own config). `block` = refuse before running + report after; `warn` = run + report after; `off` = nothing.
- Key on `COMMANDS_HASH_ALLOWLIST`: not part of `commandsHash`, no new trust. Older package versions reject unknown key.
- Refused before running: `edit`/`write` ticking >1 task; in-place `sed`/`perl` in `bash`, `ctx_execute` (shell languages), or `ctx_batch` (older name `ctx_batch_execute`; commands judged together) ticking ≥2 distinct literal ids, or one substitution turning every open box done with no line address on a file with ≥2 open tasks; tick + `git commit` in one call.
- Reported after running (notice appended to result, file never reverted): bulk ticks by scripts, fuzzy `edit` matches, ranges, patterns, unresolved variables.
- Not reported: git `merge`/`pull`/`rebase`/`checkout`/`switch`/`restore`/`stash`/`cherry-pick`/`revert`/`reset`/`am`/`apply`, `manifest defer --write` (unless same call commits), `Agent` and read calls, overlapping calls on same file.
- Deferred tasks: `openspec-pipeline manifest defer --write --tasks <tasks.md> [--test-plan <test-plan.md>]`. Ticks leftovers only when `deferDecision` = `defer` (all deferrable); else writes nothing. Exit 0 = defer, 1 = real work remains, 2 = usage or unreadable input (unreadable `--tasks` or invalid config, not missing test plan). `defer.legacyKeywords` read from checkout holding `--tasks`.
- Missing test plan: `--test-plan` omitted or file missing → `manifest defer` falls back to `defer.legacyKeywords` rule; may tick and exit 0 without manifest check.
- Limits: not a security boundary; hidden bulk ticks get only a notice; git op in same command hides a bulk tick from notice; does not verify work is done; several single-tick calls in one message pass; fails open on any error or invalid config; subagent started without extension is not guarded. Shell reader approximate: `if`/`else` branches read as both run; `local` scope ignored; commands in backticks and filenames built without literal `tasks.md` not seen. Wrong refusal costs one retry.

## Isolation

`src/isolate.ts`: `isolate enter|integrate|finish --change <c> [--mode <m>]`. Entry record `<gitDir>/ship-it/<c>/entry.json` = `{change,mode,branch,planningRef,startRef}`.

| Mode | enter | integrate | finish |
|---|---|---|---|
| `worktree` | change from worktree basename or `--change` | merge `baseRef` | harness down, `git worktree remove` from parent |
| `branch` | branch from local base HEAD, clean tree first entry only, refuse detached HEAD | merge `baseRef` | harness down, switch base, `pull --ff-only` or `rebase --onto baseRef planningRef base`, `branch -D` only when forge says MERGED + tip == head |
| `in-place` | `--change` required, `startRef` = HEAD | skipped | harness down, one archive commit, push iff `git.pushInPlace` |

- `--mode` override allowed only `worktree → branch`. Else refused, nothing changed.
- Forge verify: `gh pr view --json state,headRefOid` / `glab mr view --output json`. `forge.kind: none` → branch kept, "unverified".
- Never `reset`, never `clean`. Conflicts via `git.conflictRecipes` (theirs/ours/union), else abort.

## Review path

```mermaid
flowchart TD
  A[ship-it step 4.5] --> B[review-prompt --new-run]
  B --> C{Agent tool + CodeReviewer resolve?}
  C -->|yes| D[Agent CodeReviewer]
  C -->|no| E[review --subprocess]
  D --> F[parseReviewReply]
  E --> F
  F -->|blocking| G[fix + fix-ledger + no-weakening] --> B
  F -->|clean or round cap| H[proceed]
```

- `src/review-prompt.ts`: builds prompt (whitelisted input, rubric inlined, range `<baseRef>...HEAD`).
- `src/review.ts`: subprocess `pi -p --no-session --model <m> --tools read,grep,find,ls,bash`. Deadline `review.local.timeoutMs`; SIGTERM to process group, SIGKILL +2000 ms. Tree snapshot before/after; change → exit 4.
- Exit 0 pass · 1 block · 2 usage/config · 3 timeout · 4 fault · 5 malformed.
- `src/model-ref.ts`: `@role[:level]` → `provider/id` from `~/.pi/agent/providers.json#roles`. Unresolved → error naming `review.local.model`. Never session default.
- `src/review-gate.ts`: pure decisions. Hard cap `maxRounds` ≤ 2. `src/review-state.ts`: round state from recorded files under `<gitDir>/ship-it/<c>/<run-id>/`. Run record has `mode`, `configHash`, `packageVersion`.

## No dashboard

| Need | Dashboard | Offline |
|---|---|---|
| deps gate | `GET /api/openspec/dependencies` | `src/vendored/*` parser, own file only |
| worktree | REST + `implement-it` | `git worktree add/remove` |
| reviewer model | `@review` role | `review.local.model` |
| reviewer | `Agent` + `CodeReviewer` | `review --subprocess` |
| plan review | `@propose-review-N` | `review.planModels[]` |
| questions | `ask_user` | chat + STOP; headless block file |

Ports: `src/ports.ts` `resolveDashboardPorts` (env > `~/.pi/dashboard/config.json` > 8000).

## Vendoring

- `packages/shared` = source of truth + leaf. No shared → pipeline edge.
- `src/vendored/*` generated copy of `openspec-dependencies` helpers, types, `hookDefHash`. Header names generator.
- Regenerate: `node scripts/sync-vendored.mjs` (repo root; `--check` = drift). Drift test `vendored-drift.test.ts` fails when stale.
- `src/ports.ts` + `src/model-ref.ts` hand-written replacements for `packages/shared` imports.
- `src/vendored/local-credential-proof.ts` ← `packages/shared/src/local-credential-proof.ts` (`trust --request` proof). `packages/electron/src/lib/vendored/trust-store.ts` ← `src/trust-store.ts` (native approve writer). See change: dashboard-grant-pipeline-trust.

## Wizard

- `src/setup/` detector, `detect --json`. Read-only: git config, `package.json` scripts, lockfile, `which gh glab docker openspec`, `.pi/settings.json` `worktreeInit`, `GET /api/health`.
- Mode recommendation: `worktree` if valid `worktreeInit` hook AND dashboard trusts it; else `branch` if forge remote; else `in-place`.
- Forge by hostname: `github.com` → github, `gitlab.` → gitlab, local/`file://` → none, else asked.
- One `ask_user` batch. Writes config (diff on re-run). Never runs project commands.
- Per-mode minimal configs: `.pi/skills/setup-openspec-pipeline/references/{worktree,branch,in-place}.json`.

## Other subcommands

| Sub | Source | Purpose |
|---|---|---|
| `deps-gate` | `src/openspec-deps-gate.ts` | step 1.5 dependency verdict, always exit 0 |
| `stale-dirs` | `src/stale-change-dirs.ts` | resurrected change-dir guard; exit 3 found |
| `manifest` | `src/manifest.ts` | parse test-plan manifest; defer/stop decision |
| `ledger` | `src/ledger.ts` | validate fix ledger via `review-prompt` |
| `spec-collateral` | `src/spec-collateral.ts` | advisory spec scan; `scripts/spec-collateral.mjs` wraps it |

## Tests

- L1 `vitest.config.ts`: unit + contract tests (`src/__tests__/`). L2 `vitest.l2.config.ts`: `pack-install.test.ts`, `*.l2.test.ts` (temp git repos, packed tarball). 1 worker, 180 s.
- `golden-this-repo.test.ts`: this repo's config reproduces pre-migration behaviour.
- `no-stale-paths.test.ts`: no tracked path cites `.pi/skills/{ship-it,plan-proposal,ship-change}`.
- `package-wiring.test.ts`: manifest, no workspace import, skills, docs wiring.

## This repo

- Config `.pi/openspec-pipeline.json`. Repo-only extras stay outside package, referenced from config: `mockups.*`, `gates.enforcers`, `postShip.faqMine`.
- `ship-batch` stays repo-local (`.pi/skills/ship-batch`).
- Rollback: `git revert` migration commit restores repo-local skills.
