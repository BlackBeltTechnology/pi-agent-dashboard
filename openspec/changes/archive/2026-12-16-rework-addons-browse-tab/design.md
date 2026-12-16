# Design

## Context

See proposal.md (Why). Current state, from a read-only spike on 2026-12-15:

```mermaid
sequenceDiagram
  participant T as Browser tab (client PackageQueue)
  participant S as PackageManagerWrapper (busy lock)
  participant P as pi sessions
  T->>S: POST /api/packages/install X
  S->>S: busy=true, npm install X
  S->>P: reloadSessions() (awaited, holds the lock)
  S-->>T: WS package_operation_complete X
  T->>S: POST install Y (next in client queue)
  S->>P: reloadSessions() again
  Note over S: a second tab / CLI / MCP POST while busy -> 409
```

**The busy lock**
- `PackageManagerWrapper` (`packages/server/src/package/package-manager-wrapper.ts:288`) has a single-flight `busy` lock.
- `run` (:361), `move` and `reset` throw `PackageOperationBusyError` (:911) while the lock is held. The routes map that to 409 (`routes/package-routes.ts:166,199,231,313,373`).
- `move`'s identity preflight runs **inside** the async `executeMove` (`package-manager-wrapper.ts:720`). `already_at_destination` arrives as a failed WS completion `code` (:816); the route's `409` branch (`package-routes.ts:309`) is dead code. Its 202 body is `{ moveId, phases }` (:299). Reset's is `{ resetId, publishedSource, phases }` (:366), and the client requires `publishedSource` (`client/src/lib/package/packages-api.ts:120`).
- `runExclusive` (:344) shares the lock and the 409. Its users:
  - pi-core update (`pi/pi-core-updater.ts:204`);
  - `/api/packages/cleanup` (`routes/package-health-routes.ts:82`);
  - the global add-on toggle (`routes/addons-routes.ts:192`), called inside `withSettingsWriteLock(ADDONS_HUB_LOCK_KEY)` (:191);
  - Electron runtime staging (`server.ts:3744`). Staging sets its own `staging` reservation **before** `exclusive(...)` (`routes/runtime-routes.ts:139-184`) and answers `409 staging_busy` to other runtime mutations (:122-129, :231).
- The main listener has a 10 s socket `connectionTimeout` (`tls/tls-listener.ts:43`). `access/hold-request.ts` (`awaitHold`) is the existing pattern for holding a request: disable the socket timeout, restore it on finish, detect a client abort via `reply.raw` `close`.

**Reloads**
- `executeOperation` calls `reloadSessions()` after every success, before it releases the lock (`package-manager-wrapper.ts:584`). Move and reset reload once per composite op (:662, :802).
- pi-core is different. `onAllComplete` (`server.ts:3684-3698`) respawns **every headless session, streaming ones included** (`respawnForRuntimeSwap`). A binary swap cannot wait for the turn to end (spec `headless-reload` "pi-core update requires a runtime swap").
- The package fan-out (`server.ts:3652`) runs `dispatchReload(sid)` per `reloadFanOutTargets()` id (:3036).
  - `dispatchReload` returns `respawn | forwarded | refused | error` (`rpc-keeper/dispatch-reload.ts:79`).
  - `refused` comes from `isReloadBusy` (:126: compacting, or streaming **with a live bridge**) or from a forwarded reload still armed (75 s deadline). Every `refused` and `error` emits a user-visible error `command_feedback`.
  - A headless `respawn` is awaited end to end: kill (SIGTERM, 2 s, SIGKILL) then spawn (`browser-handlers/session-action-handler.ts:227-300`). A `forwarded` reload returns on socket write, and the bridge reloads afterwards.
  - Spec `headless-reload` "Enumerated reload trigger sources" requires package reloads to take the same path as a reload-button click.
  - Nothing retries a refused session.
  - `runtime-overlay/extension-reload.ts:81` has the only idle-wait/retry loop. It checks busy **before** dispatching.

**The client queue** (`packages/client/src/lib/package/package-queue.ts`)
- FIFO, (source, action) dedupe, 409 retry once (:324), dispatch by kind.
- It matches completion by `operationId` or by `source` across the POST/WS race (:399-424).
- It is read by 10 non-test modules through `usePackageOperations`.
- pi-core completion comes from the POST response, not from WS (`pi-core-version-ui` "Completion finalizes state regardless of mount status").
- `moveTracker` keeps move and reset outside the queue. That is why rows have `locked` (`components/packages/PackageRow.tsx:75`).

**Other facts**
- The URL install field is cleared before the confirm dialog (`components/packages/PackageBrowser.tsx:179`).
- External REST callers assert `202` and poll: `qa/tests/49-51`, E2E `plugins-tab-live`, `package-providers-install`, `plugin-lane-runtime` (whose `docker/lane-npm.sh` is only an npm shim), and the MCP tools `install_package` / `remove_package` / `update_package`.

## Goals / Non-Goals

**Goals:**
- One server-owned queue for package jobs (install, remove, update, move, reset), shared by every browser, the CLI and MCP. The client mirrors it.
- No `PackageOperationBusyError` 409 anywhere. Every other lock user waits for the queue.
- One package reload per drained queue. Busy sessions reload after their turn.
- `usePackageOperations` keeps its public API.

**Non-Goals:**
- Changing pi-core's update **contract**: its synchronous result, its immediate runtime swap, its per-name source key. pi-core **waits** instead of getting a 409. Only the pi row's install mechanism changes (D11).
- Changing add-on toggle, cleanup or runtime-staging semantics or lock order beyond "wait instead of 409".
- Persisting the queue across a restart.
- Running jobs in parallel.

## Decisions

### D1. Package jobs queue in the server; other lock users wait for it (durable)

**Context:** the lock serialises every package-manager write. Package jobs are fire-and-forget (202 + WS). pi-core, toggle, cleanup and staging are request/response calls with their own rules: binary swap, lock order, staging flag.

**Choice:**
- Replace `busy` with a `PackageJobQueue` in the wrapper.
- `run`, `move` and `reset` enqueue a **package job** `{ id, action, source, scope, cwd, enqueuedAt }` and return at once.
- `runExclusive(fn, { label, source? })` enqueues an **exclusive job**. The returned promise settles when `fn` finishes. The caller keeps its request/response shape and its own reload rule.
- Exclusive jobs are never cancellable and never deduplicated, with one exception: pi-core passes `key: "pi-core:<names>"`. The key is computed **after** resolving `{packages: []}` (update all) to the concrete updatable names, then sorted. A pi-core request whose key is already queued or running **joins** that job and awaits the same result instead of running a second update. The mirror shows each package row from the job's per-package `source`s.
- "Update all" (Core group and Updates tab) sends **one** pi-core request with every updatable name, so it becomes one job and one runtime swap, not one per package.
- Jobs of both kinds run strictly FIFO, one at a time.
- **Held requests:** every waiting caller's route wraps its wait in `awaitHold`'s transport (socket timeout off, restored on finish).
  - A client abort while the job is still **queued** drops that caller. The job is removed only when **no** caller is left (joined pi-core jobs are reference-counted), so nothing runs that nobody waits for.
  - An abort while it **runs** lets it finish; its result is still broadcast (toggle → catalog refresh, pi-core → `pi_core_update_complete`).
  - Proxies with their own idle limit (zrok, code-server) may still cut a long wait. The client treats a dropped held request as "unknown: refreshing" and re-reads the catalog or versions instead of showing a failure.

**Lock order:**
- An exclusive caller must not hold another lock while it waits for the queue.
- The add-on toggle moves `ADDONS_HUB_LOCK_KEY` and the settings/plugin-config locks **inside** the exclusive job. They are taken after the job starts, not while it waits.
- Toggle `dryRun` bypasses the queue; it writes nothing.

**Runtime staging:**
- `/api/runtime/update` keeps its shape: it reserves `staging`, answers `202` at once, and its background stage waits in the queue as an exclusive job. No request is held, so the held-request and abort rules do not apply to it. A queued stage is not cancellable.
- While it waits, other runtime mutations answer `409 staging_busy` as they do while it runs. This accepted widening is runtime-specific state, not the package lock, and the wait is visible in the queue.

**Rejected:**
- (a) Every lock user as a queue job with new response shapes (scope option B): it would need new semantics for the pi-core swap, toggle held responses and staging. Declined by the user. The narrower deltas this change does carry (`pi-core-version-check`, `pi-core-version-ui`, `headless-reload`) only cover waiting, the D11 update path and silent deferral.
- (b) A debounced reload with the client queue kept: timing-based, and it leaves the 409s across tabs, CLI and MCP.
- (c) A client `deferReload` hint: exact, but other callers are left out.

### D2. Dedupe and cancel (package jobs only)

- Enqueueing a package job whose **(action, source, scope, cwd, and for move the toScope/toCwd)** matches a queued or running job returns the existing job id with `deduped: true`. The same source in a different scope or folder is distinct work.
- `DELETE /api/packages/queue/:id` removes a queued **package** job.
  - The running job answers `409 { code: "running" }`.
  - An exclusive job answers `409 { code: "not_cancellable" }`.
  - An unknown id answers 404.
- These are the only new 409s. The existing non-busy answers are untouched:
  - `already_at_destination` stays asynchronous: a failed completion with that `code` when the move job runs, as today;
  - the add-on `duplicate-entries` / `stale-confirmation` / unparseable / blockers answers;
  - `staging_busy`.
- Cancel emits `package_operation_complete` with `success: false, cancelled: true`. `cancelled?: boolean` is added to the message type.
  - For a queued move or reset it carries `operationId`/`moveId` = the composite id, so `moveTracker` clears the pending entry. A cancelled composite has no partial success: nothing ran.
- The client cancels **by job id**. `usePackageOperations.cancel(source, action?)` resolves the id from the mirror and picks the queued job for that (source, action), so one source with two queued jobs is unambiguous.

### D3. Wire protocol

**REST (package jobs):**
- `install` / `remove` / `update` answer `202 { operationId, position, deduped? }`.
- `move` keeps `202 { moveId, phases }` and adds `operationId` (= `moveId`) and `position`.
- `reset-to-npm` keeps `202 { resetId, publishedSource, phases }` and adds `operationId` (= `resetId`) and `position`.
- So `packages-api.ts` callers and the composite WS events (`operationId: <moveId>`, spec `package-management`) keep working.

**REST (exclusive callers):**
- Unchanged shapes. `POST /api/pi-core/update` stays synchronous and returns its results. Toggle and cleanup keep their responses.
- They never answer the busy 409. They return when their job ends.

**New routes:**
- `GET /api/packages/queue` returns `{ running, queued[] }`.
- `DELETE /api/packages/queue/:id` cancels.
- Both go into `shared/src/route-tiers.ts`: GET as `observe`, DELETE as `operate`, the same tier as `POST /api/packages/install`, network guard included.
- MCP tools `list_package_queue` and `cancel_package_job`; inventory in `docs/security/http-route-inventory.md`.
- Any `operate`-tier caller may cancel any queued job. This matches install and remove, which already let any operate caller undo another's work.

**WS:**
- New `package_queue_state { running: Job | null, queued: Job[] }` on every enqueue, start, finish and cancel.
  - Job is `{ id, kind: "package" | "exclusive", action?, source?, label, position }`.
- New `package_queue_drained { reloaded, deferred, failed }` after each package drain reload.
- New `package_reload_settled { sessionId, outcome: "reloaded" | "failed" }` when a deferred session's reload lands or times out. The browser updates its drain notice with it.
- `package_progress` and `pi_core_update_progress` are unchanged, and the mirror uses them for the running job's message.
- `package_operation_complete` loses `sessionsReloaded` and gains `cancelled?`.
- `pi_core_update_complete` is **unchanged**, `sessionsReloaded` included (pi-core keeps its swap count).

### D4. Package jobs reload once per drained queue; busy sessions after their turn, silently (durable)

**Context:** reloading per operation multiplies reloads and holds the queue up. A refused reload is never retried.

**Choice:**
- Only a successful **package** job sets `reloadPending`.
  - Exclusive jobs never set it. pi-core keeps its own immediate runtime swap through `onAllComplete`; toggle, cleanup and staging keep not reloading.
  - Failed or cancelled package jobs do not set it.
- `executeOperation` no longer reloads per op.
- `executeMove` / `executeReset` no longer reload themselves. Their single reload is now the drain reload, which still runs after the remove phase.
- When the queue becomes empty with `reloadPending` set, the wrapper clears the flag and starts the drain reload **without holding the queue**.
  - A job enqueued meanwhile starts at once.
  - Its own drain causes one more reload, at most one per busy period.
  - Holding the queue would block for every headless kill and spawn and would still not cover forwarded or deferred reloads, so this design claims no reload/write isolation. pi's resource loader tolerates a reload during a later install today, because per-op reloads already overlap queued work across tabs.
- **Mixed busy periods:** the wrapper records the session ids a pi-core runtime swap respawned (only successful respawns), and **clears the record whenever a package job succeeds afterwards**. At drain, only sessions still in the record are skipped: they were respawned after the last package change, so they already run current packages. A swap before a later install skips nothing.
- **Dispatch:** targets are reloaded in parallel (`Promise.allSettled`), so one slow respawn does not delay the rest. The drain summary is sent when all dispatches settle.
- Per target, the drain reload works like this:
  1. Check busy first with `isReloadBusy` (exported from `dispatch-reload.ts`), plus "forwarded reload armed". A dead-bridge `streaming` session counts as not busy and is reloaded. A busy session goes to the deferred set, with no dispatch.
  2. Otherwise call `dispatchReload(sid, { quietRefusal: true })`. A new option makes a `refused` (busy raced in) **emit no refusal feedback**: the package drain retries it instead.
     - Feedback stays singular (spec `headless-reload` delta): a deferred session gets exactly one terminal `/reload` `command_feedback`, `completed` from the reload that lands or `error` when it times out or the session ends. The deferral itself emits none.
     - The forwarded-reload deadline (`dispatch-reload.ts`, 75 s) gains an `onForwardedSettled(sid, ok)` hook. The drain turns it into `package_reload_settled`.
     - `respawn` counts as reloaded.
     - `forwarded` counts as reloaded on dispatch; a later forwarded-deadline failure arrives as `package_reload_settled { outcome: "failed" }`.
     - `refused` is deferred.
     - `error` counts as failed. This includes a session that ended meanwhile: failed, no retry, its feedback kept because the session is gone anyway.
  3. Deferred sessions go to `createDeferredReloader` (extracted from `extension-reload.ts`, step 1 of tasks). It checks busy before each attempt, retries every `retryMs` while busy up to `maxWaitMs` = 10 min, dispatches with `quietRefusal`, and emits `package_reload_settled` when the reload lands or times out. A session that ends or is removed settles as failed with no further attempts.
- A session deferred from an earlier drain and still pending when the next drain fires is **not** reloaded twice: the new drain replaces its pending attempt with one fresh attempt.
- Across separate busy periods a session gets one reload per drain, as the spec scenario "Job arrives during the reload" states.
- **Spec impact:** `headless-reload` "Enumerated reload trigger sources" is modified. Source 4 (package operations) routes through `dispatchReload` for idle sessions but **defers busy sessions silently** instead of taking the reload-button refusal path. Sources 1-3, 6 and 7 are unchanged.

**Rejected:**
- (a) Reloading immediately, as today: busy sessions refuse and keep old code.
- (b) A manual "Reload N sessions" button: declined by the user.
- (c) Folding pi-core's swap into the drain: it would defer a binary swap and break `headless-reload`.

### D5. The client mirrors the server queue

- `package-queue.ts` keeps one state store, fed by:
  - `package_queue_state` (authoritative for queued and running);
  - `package_progress` / `pi_core_update_progress` (the running job's message);
  - `package_operation_complete` (terminal success, error or cancelled for package jobs);
  - the pi-core POST response (terminal state for pi-core, as today);
  - `GET /api/packages/queue` on WS reconnect.
- It drops FIFO, dedupe, 409 retry and dispatch by kind.
- **Optimistic state without the race:**
  - an enqueue marks its (action, source, scope, cwd) `queued` before the POST;
  - every later frame wins;
  - the 202 only records `operationId` and never downgrades a running or terminal state set by a frame that arrived first. This keeps the guarantee of the removed "arrival order" requirement.
- `usePackageOperations` keeps every current field: `operation`, `install`, `remove`, `update`, `coreUpdate`, `move`, `moveStateFor`, `clearMove`, `resetToNpm`, `statusFor`, `messageFor`, `queueDepth`, `runningSource`, `isAnyRunning`, and the no-op `clearOperation` / `handleMessage`. It adds `cancel(source, action?)`.
- `move` and `resetToNpm` now go through the server queue. `moveTracker` keeps partial-success bookkeeping.
- The `locked` / `lockedReason` row signal is removed for package rows. Move and Reset on **package** rows show Queued instead of being disabled.
- "Reset to published version" is a **package-part** control in the feature row's `⋮` menu (`AddonFeatureRow.tsx:228`), sharing today's `locked` prop with Move (`UnifiedPackagesSection.tsx:219`). With reset now a queue job, `locked` is removed entirely, and the item is disabled only while its own part's job is pending (spec `pi-core-version-ui` delta).
- After a server restart the mirror settles stale `queued` package rows to idle. A pi-core row whose POST is still pending stays busy until its POST settles. A dropped POST counts as "unknown: refreshing" and re-reads versions.

### D6. One install control (one line)

The queue summary and drain notice are a plain text line plus a success-tone notice. No info-tone `*Notice`/`*Banner` is added, because the static guard in `plugin-settings-consistency` ("Info-tone notices are guarded") would fail. `InstallAction` renders idle / queued (with Cancel) / running (latest progress line) / done / error and is used by `PackageCard`, recommended rows and `PackageRow`. Its label is `whitespace-nowrap`.

### D7. Browse layout (one line)

Accepted variant A (`mockups/2026-12-15-addons-browse`, frames 1, 2 and 7), built from the settings kit.
- The `showInstalledSection` default and the cross-scope badges keyed by `source` are kept (spec `package-browse`, unmodified).
- The folder Packages tab keeps passing `showInstalledSection={false}` (`DirectorySettings/PackagesPage.tsx:203`).

### D8. One search over recommended and npm (one line)

The server gains no route. The client merges recommended entries matching the query ahead of `/api/packages/search` results.
- Matching is by the name or description in the manifest, deduped by source (`npm:<name>`, or the git/local source).
- A recommended entry's type is `extension` unless the manifest says `dashboardPlugin`, in which case it is `dashboard-plugin`.
- Weekly downloads come from the matching npm search hit when there is one, else they are not shown.

### D9. URL install is a `<form>`, cleared only on confirm

- Submit opens `PackageInstallConfirmDialog`, and the field clears only on confirm.
- When the parent owns the dialog (`onConfirmInstall`, used by `AddonsDiscoverTab` and `DirectorySettings/PackagesPage.tsx:203`), the prop becomes `onConfirmInstall(source, pkg?, { onConfirmed })`. The parent calls `onConfirmed()` after the user confirms, and `PackageBrowser` clears the field only then.

### D10. `addons` alias (one line)

Add `addons: "add-ons"` to `SETTINGS_PAGE_ALIASES`.

### D11. The pi row updates through pi's own `pi update`, with npm as fallback (durable)

**Context:**
- Extensions already go through pi's in-process `DefaultPackageManager`, the same code as `pi install` / `pi update <source>`. Switching them to the CLI would lose progress callbacks, typed errors and the PM cache, with no gain.
- Only the pi core row spawns raw `npm install -g <pkg>@latest` (`pi/pi-core-updater.ts:91`).
- pi 1.8 ships `pi update` (self-update). It targets the exact pi.dev release, installs with `--ignore-scripts`, honours `PI_SELF_UPDATE_COMMAND` / `selfUpdateCommand`, and detects its install method.
- Spike, 2026-12-15, Docker, pi 1.8.0 → 1.10.0, output piped as the server does:

| Case | `pi update` result | Exit | Time |
|---|---|---|---|
| global npm, outdated | updated | 0 | 11.2 s (npm path 4.3-7.9 s) |
| global npm, current | "already up to date" | 0 | 1.0 s |
| `PI_OFFLINE` / pi.dev unreachable | "Could not determine latest" | 1 | 0.6 s |
| `PI_SELF_UPDATE_COMMAND` set | updated (user command) | 0 | 5.9 s |
| global prefix not writable | unavailable, names the exact npm command | 1 | 0.8 s |
| dashboard-managed dir | unavailable | 1 | 0.9 s |
| pnpm 11 global | "set PI_SELF_UPDATE_COMMAND" (misdetected as npm); exit 0 in the spike harness, but pi 1.8 sets exit 1 there (`package-manager-cli.js:1058`) | 0/1 | 1.1 s |
| read-only bundle (Electron-like) | fails to start | 1 | 0.03 s |

**Choice:**
- `PiCoreUpdater` keeps its `runNpmUpdate` seam (:39) and gains `runPiSelfUpdate(pkg, onOutput)`. It is used **only** for `@earendil-works/pi-coding-agent` with `installSource: "global"`.
- The runner spawns `node <pi pkg dir>/dist/cli.js update` with the managed-Node env, with stdout/stderr piped to `phase: "output"`.
- The outcome follows pi's verdict text **and** our version read; never the exit code. pi re-checks the version itself (via `pi --version` on PATH) only on the user-command path (`package-manager-cli.js:699-707`), and with a user command configured its "Updated" line is trusted as-is:
  - the package's `package.json` now equals the release pi targeted (parsed from "Updated pi from X to Y" or "Updating pi with …@<version>") → `updated`. The "Updated" line alone is **not** enough: on pi's default npm/pnpm path it is printed right after the child exits 0, without a re-check (`package-manager-cli.js:1076`). Only the user-command path re-checks.
  - "already up to date" → `up-to-date`;
  - "Could not determine latest" → `offline`;
  - "not writable" / "PI_SELF_UPDATE_COMMAND" / "using the package manager" / "run from WSL" (pi refuses to update a Windows install from WSL, `package-manager-cli.js:52`) → `unavailable`;
  - "Ran …, but `pi --version` reports …" or anything else → `failed`.
- `offline` and `unavailable` fall back to `defaultRunNpmUpdate` (today's path, unchanged).
- `failed` reports the last output lines and does **not** fall back.
- **When a user override (`PI_SELF_UPDATE_COMMAND` / `selfUpdateCommand`) is configured, nothing ever falls back to npm**: the user chose how pi is installed, and npm would install a second global pi.
- The npm fallback's permission hint stays `sudo npm install -g <pkg>@latest`. The stale `sudo npm update -g` wording in the "pi-core-updater resolves npm via ToolRegistry" requirement is corrected in the same delta.
- Managed installs and every other core package use npm directly.
- An Electron launch never reaches this runner: the Core group is hidden, and the server skips the runner when `launchSource === "electron"`.
- The checker reads the pi row's latest from the pi release feed (`https://pi.dev/api/latest-version`, 169 ms vs 532 ms for npm, and the same source `pi update` uses), falling back to npm. This prevents "update available" disagreeing with "already up to date".
- The "does not pin its dependencies" note is passed through as one output line, not as an error.

**Rejected:**
- (a) Switching extensions to the `pi install` / `pi update <source>` CLI: a regression (see Context).
- (b) `pi update` with no npm fallback: it regresses read-only prefixes, pnpm and offline setups.
- (c) A separate follow-up change: folded in by user decision; the worst case falls back to exactly today's path.

## Risks / Trade-offs

- **[REST/WS contract change]** Scripts that parse the busy 409 or `package_operation_complete.sessionsReloaded` break.
  - Mitigation: the in-repo callers accept 202 (spike), the pi-core and exclusive shapes are unchanged, and the CHANGELOG carries BREAKING notes. Task 4.6 runs `doubt-driven-review` before the contract lands.
- **[Long exclusive job blocks package jobs]** A multi-minute pi-core update delays installs that used to fail fast.
  - Mitigation: the queue is visible ("Queued behind: Updating pi"), and queued package jobs are cancellable.
- **[Held exclusive responses]** A toggle, cleanup or pi-core request waits behind the queue.
  - Mitigation: no other lock is held while waiting (D1 lock order), the socket timeout is lifted the way `awaitHold` does, and an abort while queued removes the job.
  - A proxy idle cut or a restart drops the request. The client shows "unknown: refreshing" and re-reads the state, not a failure.
- **[Toggle confirmToken goes stale while waiting]** A dry-run token minted before a long wait is more likely to be stale when the toggle runs. That is the existing `stale-confirmation` path: the user sees the fresh report and confirms again. Accepted.
- **[Server restart mid-queue]** Queued package jobs are lost. On reconnect, `GET /api/packages/queue` is empty and the mirror settles stale `queued` rows to idle.
- **[Reload overlaps the next job]** With no drain hold, a session can reload while the next package job writes. pi's resource loader already tolerates this (per-op reloads overlap queued work today); the next drain reloads again with the final state.
- **[Deferred reload never lands]** After 10 min the server logs `[package-queue] reload deferred timed out session=…` and emits `package_reload_settled { outcome: "failed" }`.
- **[pi update output wording changes]** Classification uses pi's message text.
  - Mitigation: an unknown text with no version change counts as `failed`, never success. The fallback trigger list is unit-tested against captured spike outputs. pi's version is pinned in `piCompatibility`, so a wording change shows up in the version-bump CI.
- **[Test churn]** About 8 client queue tests are rewritten, and the 409/reload assertions in `package-routes`, `package-manager-wrapper(-move/-reset)`, `package-health-routes` and `addons-routes` tests are updated. `pi-core-routes` tests change for "waits instead of 409", and `pi-core-updater.test.ts` gains the D11 `runPiSelfUpdate` suite.

## Migration Plan

1. Land the server queue, protocol, route tiers and client mirror together. A mirror without the queue loses ordering; a queue without the mirror keeps 409 handling that never fires.
2. Rollback: revert. There is no persisted state.

## Contract review (task 4.6, `doubt-driven-review`)

Self-review of the REST and WS contract diff (shared types, routes, route tiers, MCP) before merge into the branch. Outcome: **accepted, three findings fixed, two residual risks recorded**.

| Doubt | Check | Result |
|---|---|---|
| Does any in-repo caller still parse the busy 409? | `rg` for `PackageOperationBusyError` and busy-409 catches in addons, pi-core, package-health routes, `server.ts` | None left in server routes. The class stays exported in the wrapper (unused, never thrown). The client queue still has its 409 retry until group 6 removes it; harmless, the server no longer answers it. |
| Is `sessionsReloaded` read anywhere on `package_operation_complete`? | `rg` in client and server | One client read (`package-queue.ts` success message): removed. `pi_core_update_complete` keeps its field (unchanged by design). |
| Does `package_operation_complete` stay wire-compatible for composite ops? | `moveId`, `partialSuccess`, `diagnostics` still forwarded; `cancelled` and `code` added only when set | Yes. `code` (e.g. `already_at_destination`) was already on `OperationResult` but not on the wire type: now typed and sent. |
| Is the cancel route a new write surface? | Tier `operate` (same as install), mutation origin gate covers `DELETE`; id validated by `JOB_ID_RE`, never used as a path; `GET` is `observe` | Tested: untrusted origin → 403, malformed id → 400. |
| Do waiting routes leak a lock while queued? | Toggle takes the hub lock inside the exclusive job; abort drops the queued job | Tested (folder toggle and catalog answer while a global toggle waits; disconnect removes the job). |
| Is the `as any` broadcast cast gone? | `package_reload_settled` now `satisfies PackageReloadSettledMessage`; queue frames `satisfies` their message types | Yes. |

Findings fixed during the review:
1. `package_operation_complete` omitted `code` on the wire although the wrapper sets it: added to the shared type and broadcast.
2. The runtime-update exclusive job had no label (would show as "exclusive" in the queue mirror): labelled `runtime update`.
3. The `/api/pi-core/update` key was not passed: now `pi-core:<sorted names>` so identical requests join (spec "pi-core job joins").

Residual risks (accepted): (a) external scripts that parse the busy 409 or `sessionsReloaded` break; the CHANGELOG carries BREAKING notes. (b) A queued `cleanup` or toggle request can outlive a proxy idle timeout; the client treats a dropped request as "unknown: refreshing".

## Seams under test

- `PackageManagerWrapper` public API (`run`, `move`, `reset`, `runExclusive`, `queueState`, `cancel`, `onQueueChange`):
  - catches FIFO across package and exclusive jobs, package-only dedupe, cancel rules, the single non-blocking drain reload, skipping pi-core-swapped sessions, no reload from exclusive or failed jobs, and the move/reset reload moving to the drain;
  - misses the real npm and pi PM (stubbed).
- `createDeferredReloader` (new, extracted so `extension-reload.ts` and the drain share one tested loop):
  - catches busy-first deferral, retry while busy, the `maxWaitMs` bound, replacement, settled events and singular terminal feedback;
- `dispatchReload` (`quietRefusal`, `onForwardedSettled`, exported `isReloadBusy`/`isReloadArmed`): catches no refusal feedback when quiet and the forwarded-deadline hook firing once.
  - misses real session timing.
- Package and exclusive routes via Fastify `inject` (`package-routes.test.ts`, `package-health-routes.test.ts`, `addons-routes.test.ts`, `pi-core-routes.test.ts`, `runtime-routes.test.ts`):
  - catches the 202 shapes (with `moveId`/`phases`/`publishedSource` kept), `already_at_destination` as a failed completion (no route 409), waiting instead of 409, held-request socket timeout and abort, queue GET/DELETE rules and route-tier admission;
  - misses WS delivery.
- `usePackageOperations` with a fake WS (`package-queue.integration.test.tsx`):
  - catches the mirror from queue state, progress lines, WS-before-202 ordering, reconnect resync, cancel by (source, action) and pi-core POST completion;
  - misses server ordering.
- `PackageBrowser` / `InstallAction` component tests:
  - catch the pinned search, merged results (types and downloads per D8), compact recommended, the URL form, state rendering and the kept Installed section;
  - miss real layout and scroll.
- `runPiSelfUpdate` with a fake spawn and a temp package dir (`pi-core-updater.test.ts`):
  - catches outcome classification from version and text (fixtures are the spike outputs); the npm fallback on offline / unavailable only; `failed` (including exit 0 with no version change, and an "Updated" line without the version) with no fallback; no fallback with a user command configured; managed installs skipping it; and the Electron guard;
  - misses real `pi update` behaviour, which is covered by a Docker smoke task.
- `PiCoreChecker` with a fake fetch: catches the pi row reading the pi release feed with npm fallback.
- Playwright `tests/e2e/addons-hub.spec.ts` (Docker harness):
  - catches two installs → one reload, a second context seeing the queue, and cancel;
  - misses the 10-minute bound.
