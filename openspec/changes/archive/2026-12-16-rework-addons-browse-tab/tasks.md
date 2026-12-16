# Tasks

## 1. Extract the deferred reloader (preparatory refactor)

Blocked by: none

- [x] 1.1 Extract the idle-wait/retry loop from `packages/server/src/runtime-overlay/extension-reload.ts` into `createDeferredReloader({ reload, isBusy, retryMs, maxWaitMs, onSettled })`:
  - `schedule(sid)` checks busy **before** dispatching and replaces any pending attempt for that session;
  - it retries `"refused"`/`"error"` outcomes while busy, up to `maxWaitMs`;
  - `onSettled(sid, "reloaded" | "failed")` fires once per session;
  - a timed-out or ended session emits exactly one terminal `/reload` `command_feedback` `error` (the deferral itself emits none).
  - Point `createExtensionReloadGuard` at it with its behaviour unchanged.
  - Verify: the existing extension-reload tests pass unchanged, and new tests on the `createDeferredReloader` seam cover busy-first (no dispatch while busy), retry, the `maxWaitMs` bound, replacement and `onSettled`.
- [x] 1.2 In `packages/server/src/rpc-keeper/dispatch-reload.ts`:
  - export `isReloadBusy`;
  - add `isReloadArmed(sid)` (forwarded reload in flight);
  - add a `quietRefusal` option that returns `refused` without emitting the refusal `command_feedback`;
  - add an `onForwardedSettled(sid, ok)` hook fired once when a forwarded reload completes or hits its 75 s deadline.
  - Defaults are unchanged.
  - Verify: the existing dispatch-reload tests pass, and new cases assert `quietRefusal` emits no feedback and `onForwardedSettled` fires exactly once per forward.
- [x] 1.3 Add or update the `AGENTS.md` rows for the new module and `dispatch-reload.ts` (`packages/server/src/runtime-overlay/AGENTS.md`, `rpc-keeper/AGENTS.md`), and verify `node scripts/check-conventions.mjs` passes.
- [x] 1.4 Test (L1) in `packages/server/src/__tests__/dispatch-reload-quiet.test.ts`, seam dispatchReload, harness exemplar `packages/server/src/__tests__/dispatch-reload-rollout.test.ts`: package-operation-queue: busy raced in. input: `isReloadBusy` false at check, `dispatchReload` returns `refused` · trigger: drain reload · observable: no refusal `command_feedback` emitted; S deferred; settled once later (test-plan #X2)
- [x] 1.5 Test (L1) in `packages/server/src/__tests__/dispatch-reload-forwarded-watch.test.ts`, seam dispatchReload, harness exemplar `packages/server/src/__tests__/dispatch-reload-forwarded-watch.test.ts`: package-operation-queue: forwarded deadline. input: forwarded reload, no bridge feedback · trigger: advance 75 s · observable: `onForwardedSettled(S,false)` once → `package_reload_settled {S, failed}` (test-plan #X6)

## 2. Server package queue replaces the busy lock

Blocked by: 1

- [x] 2.1 Write failing tests on the `PackageManagerWrapper` seam:
  - a second `run` while one runs returns a job id with `position: 1`;
  - package jobs and `runExclusive` callers run strictly FIFO, with `runExclusive` resolving when its `fn` finishes;
  - a duplicate package job (same action, source, scope, cwd, move destination) returns the existing id with `deduped: true`;
  - the same source with a different scope, cwd or action is accepted;
  - a pi-core job with the same `key` (computed after resolving update-all to names) joins the queued or running one, so both callers get one result, while other exclusive jobs are never deduped;
  - an exclusive job whose callers all abort while it is queued is removed and never runs; one of two joined callers aborting keeps it;
  - `cancel` removes a queued package job (complete with `cancelled: true`), refuses the running job (`running`) and refuses exclusive jobs (`not_cancellable`);
  - `queueState()` reports running + queued, and exclusive jobs carry `label` and an optional `source` (`pi-core:<name>`).
  - Verify: the tests fail against today's busy lock.
- [x] 2.2 Implement `PackageJobQueue` inside `package-manager-wrapper.ts`:
  - `run`, `move` and `reset` enqueue and return at once;
  - `runExclusive(fn, { label, source? })` enqueues and resolves on completion;
  - no `PackageOperationBusyError` from any path;
  - emit queue-change events.
  - Verify: the tests from 2.1 pass, and `package-manager-wrapper(-move/-reset).test.ts` are updated from 409 to queued and pass.
- [x] 2.3 Move preflight stays in the job: at job start it completes with code `already_at_destination` when the destination already lists the package, including when a queued job added it meanwhile. Remove the dead synchronous `409` branch in `package-routes.ts`. Verify: the `package-manager-wrapper-move.test.ts` and `package-routes.test.ts` cases cover "Already at destination" and "Destination gains the package while the move waits".
- [x] 2.4 Add observability: one log line each for enqueue, start, finish, cancel and dedupe (`[package-queue] <event> id=… kind=… source=… position=…`). Verify with a test that captures `console` and asserts one line per event.
- [x] 2.5 Update the row for `package-manager-wrapper.ts` (`packages/server/src/package/package-manager-wrapper.ts.AGENTS.md`), and verify `check-conventions` passes.
- [x] 2.6 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: queue instead of refuse. input: wrapper with install `npm:a` running (stub PM blocks on a promise) · trigger: `run({action:"install",source:"npm:b",scope:"global"})` · observable: returns `{operationId, position:1}`; no throw; `npm:b`'s PM call starts only after `npm:a`'s promise resolves (test-plan #E1)
- [x] 2.7 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper-move.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper-move.test.ts`: package-management: destination gains package while waiting. input: install `npm:pi-flows` global running; move local → global queued · trigger: install completes, then the move starts · observable: move completes `already_at_destination`; settings unchanged by the move (test-plan #E10)
- [x] 2.8 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: order across kinds. input: idle wrapper · trigger: enqueue `runExclusive(piCore)`, `runExclusive(toggle)`, `run(remove npm:c)` in that order · observable: stub call log is exactly `[piCore, toggle, remove]`, never two overlapping (test-plan #E2)
- [x] 2.9 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: dedupe identity. input: install `npm:x` global queued · trigger: enqueue (a) same install global, (b) install `npm:x` local cwd `/a`, (c) remove `npm:x` global, (d) move `npm:x` to local `/b` twice · observable: (a) same id, `deduped:true`; (b), (c) and the first (d) are new ids; the second (d) is deduped; queue length 4 (test-plan #E3)
- [x] 2.10 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: pi-core join. input: pi-core job for `["@earendil-works/pi-coding-agent"]` queued · trigger: second `runExclusive` with key from `{packages: []}` resolving to the same one name · observable: one job in the queue; both promises resolve with the same result object; updater stub called once (test-plan #E4)
- [x] 2.11 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: cancel rules. input: running install A, queued install B, queued exclusive cleanup C · trigger: `cancel(A)`, `cancel(B)`, `cancel(C)`, `cancel("nope")` · observable: A → `{code:"running"}`; B removed, `package_operation_complete {success:false,cancelled:true}` emitted once; C → `{code:"not_cancellable"}`; unknown → 404 at route level (test-plan #E5)
- [x] 2.12 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper-move.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper-move.test.ts`: package-management: move preflight in job. input: global settings list `npm:pi-flows`; move local → global queued · trigger: move job starts · observable: `package_operation_complete {action:"move", success:false, code:"already_at_destination", operationId:moveId}`; no install or remove PM call (test-plan #E9)
- [x] 2.13 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: caller gives up. input: cleanup request queued behind a running install · trigger: client aborts the request · observable: cleanup removed from `queueState()`; its fn never called (test-plan #X8)
- [x] 2.14 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: one joined caller gives up. input: two requests joined on one queued pi-core job · trigger: first request aborts · observable: job stays queued; second request gets the result; updater stub called once (test-plan #X9)

## 3. One reload when package jobs drain; busy sessions after their turn

Blocked by: 1, 2

- [x] 3.1 Write failing tests on the `PackageManagerWrapper` seam (stub `reloadSessions`):
  - three successful package jobs give one reload, after the third;
  - all-failed or all-cancelled package jobs give no reload;
  - exclusive jobs alone give no reload;
  - the drain reload does not hold the queue: a job enqueued during it starts at once, and its own drain gives one more reload;
  - sessions recorded as respawned by a pi-core swap are skipped only when no package job succeeded after the swap (swap then install skips nothing; install then swap skips the swapped ids; failed respawns are not recorded);
  - move and reset no longer reload on their own.
  - Verify: the tests fail.
- [x] 3.2 Implement the `reloadPending` flag (set by package jobs only) and one non-blocking `reloadSessions(skip)` call per drain. Remove the per-operation reload from `executeOperation`, `executeMove` and `executeReset`. `PiCoreUpdater.onAllComplete` (runtime swap) is unchanged but reports its successfully respawned session ids to the wrapper, which clears them on the next successful package job. Verify: the tests from 3.1 pass.
- [x] 3.3 In `server.ts` wire `reloadSessions`:
  - per `reloadFanOutTargets()` id minus skipped ids, in parallel (`Promise.allSettled`);
  - `isReloadBusy` or `isReloadArmed` first, so busy sessions go to `createDeferredReloader` without dispatch or feedback;
  - otherwise `dispatchReload(sid, { quietRefusal: true })`: `respawn`/`forwarded` count as reloaded, a late `refused` is deferred silently, `error` (including an ended session) is failed;
  - return `{ reloaded, deferred, failed }`;
  - emit `package_reload_settled` from `onSettled`, including forwarded-deadline failures;
  - log `[package-queue] reload deferred timed out session=…`.
  - forwarded reloads settle through `onForwardedSettled` → `package_reload_settled`.
  - Verify: a test with a fake dispatcher (busy → idle, busy-raced refusal, armed forward, forwarded deadline failure, dead-bridge streaming, ended session, slow respawn) sees one landed reload per session, no refusal feedback for busy ones, exactly one terminal feedback per deferred session, other sessions not waiting on the slow respawn, and the right settled events.
- [x] 3.4 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: reload once per drain. input: stub `reloadSessions` · trigger: (a) 3 successful package jobs; (b) 3 failed; (c) toggle + cleanup only; (d) 2 ok + 1 cancelled · observable: (a) 1 call after the third; (b) 0; (c) 0; (d) 1 (test-plan #E6)
- [x] 3.5 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: reload without hold. input: drain reload stub that resolves after 5 s (fake timers) · trigger: enqueue install `npm:z` 10 ms into the drain · observable: `npm:z` PM call starts before the reload stub resolves; after `npm:z` succeeds, a second `reloadSessions` call follows (test-plan #E7)
- [x] 3.6 Test (L1) in `packages/server/src/__tests__/package-manager-wrapper.test.ts`, seam PackageManagerWrapper API, harness exemplar `packages/server/src/__tests__/package-manager-wrapper.test.ts`: package-operation-queue: pi-core swap ordering. input: swap reports respawned ids `[s1,s2]` · trigger: (a) install ok, then swap, then drain; (b) swap, then install ok, then drain; (c) swap with s2 respawn failed, then drain after an earlier install · observable: (a) skip set `{s1,s2}`; (b) skip set empty; (c) skip set `{s1}` (test-plan #E8)
- [x] 3.7 Test (L1) in `packages/server/src/__tests__/deferred-reloader.test.ts`, seam createDeferredReloader (drain fan-out), harness exemplar `packages/server/src/__tests__/runtime-extension-reload.test.ts`: package-operation-queue: parallel drain. input: 10 fake sessions, one respawn stub taking 5 s, the rest 10 ms · trigger: time until the other 9 report reloaded · observable: < 100 ms (they don't wait for the slow one) (test-plan #P2)
- [x] 3.8 Test (L1) in `packages/server/src/__tests__/deferred-reloader.test.ts`, seam createDeferredReloader, harness exemplar `packages/server/src/__tests__/runtime-extension-reload.test.ts`: package-operation-queue: busy session after its turn. input: session S `streaming`+connected at drain; becomes idle at t=7 s (fake timers) · trigger: drain reload · observable: no dispatch and no `command_feedback` before 7 s; exactly one `dispatchReload(S)` by t ≤ 9 s; one terminal `/reload` `completed` (test-plan #X1)
- [x] 3.9 Test (L1) in `packages/server/src/__tests__/deferred-reloader.test.ts`, seam createDeferredReloader, harness exemplar `packages/server/src/__tests__/runtime-extension-reload.test.ts`: package-operation-queue: never idle. input: S stays busy (fake timers) · trigger: advance 10 min + 2 s · observable: one `package_reload_settled {S, failed}`; exactly one terminal `/reload` `error`; log line `[package-queue] reload deferred timed out session=S` (test-plan #X3)
- [x] 3.10 Test (L1) in `packages/server/src/__tests__/deferred-reloader.test.ts`, seam createDeferredReloader, harness exemplar `packages/server/src/__tests__/runtime-extension-reload.test.ts`: package-operation-queue: session ends while deferred. input: S deferred; S removed from the registry at t=3 s · trigger: retry tick · observable: no further dispatch; `package_reload_settled {S, failed}` once (test-plan #X4)
- [x] 3.11 Test (L1) in `packages/server/src/__tests__/deferred-reloader.test.ts`, seam dispatchReload + createDeferredReloader, harness exemplar `packages/server/src/__tests__/dispatch-reload-rollout.test.ts`: package-operation-queue: dead-bridge streaming. input: S `streaming`, bridge disconnected, headless PID · trigger: drain reload · observable: `dispatchReload(S)` called immediately (respawn); not deferred (test-plan #X5)

## 4. Wire protocol, routes and route tiers

Blocked by: 2, 3

- [x] 4.1 Shared types:
  - `package_queue_state`, `package_queue_drained`, `package_reload_settled` in `packages/shared/src/browser-protocol.ts`;
  - `package_operation_complete` drops `sessionsReloaded` and gains `cancelled?`;
  - `pi_core_update_complete` is unchanged;
  - REST shapes in `rest-api.ts` (package 202 with `position` / `deduped?`; move and reset keep `moveId`/`phases`/`resetId`/`publishedSource`; the queue state).
  - Verify: `npx tsc -p packages/shared` and the dependent packages type-check.
- [x] 4.2 Broadcast `package_queue_state` on every queue change, `package_queue_drained` after each drain and `package_reload_settled` per deferred session. Verify: a server test captures broadcasts for two queued installs (state → state → complete → complete → drained once).
- [x] 4.3 Routes:
  - `/api/packages/{install,remove,update}` answer `202 { operationId, position, deduped? }`;
  - `move` and `reset-to-npm` add `operationId` and `position` to their existing 202 bodies;
  - `/api/pi-core/update`, `/api/packages/cleanup`, `/api/addons/:id/toggle` (global) and `/api/runtime/update` wait for the queue via `runExclusive` with their response shapes unchanged and no busy 409;
  - toggle `dryRun` bypasses the queue;
  - the toggle takes `ADDONS_HUB_LOCK_KEY` and the settings/plugin-config locks inside its exclusive job, and the lock-order header comment in `addons-routes.ts` is updated;
  - waiting request routes (pi-core, cleanup, toggle) lift the socket timeout with `awaitHold`'s transport (`access/hold-request.ts`) and pass an abort signal that drops the caller on disconnect;
  - `/api/runtime/update` keeps answering `202` at once; its background stage waits as an exclusive job;
  - new `GET /api/packages/queue` and `DELETE /api/packages/queue/:id` (409 `running` / `not_cancellable`, 404 unknown).
  - Verify: `package-routes`, `pi-core-routes`, `package-health-routes`, `addons-routes` and `runtime-routes` tests (Fastify `inject` seam) are updated (no busy 409, kept shapes), plus new cases for queue GET/DELETE, "toggle waiting holds no hub lock" (a folder toggle answers while a global toggle waits), "waiting request outlives the 10 s socket timeout", and "disconnect while queued removes the job".
- [x] 4.4 Add the new routes to `packages/shared/src/route-tiers.ts` (GET `observe`, DELETE `operate`, network-guard parity), and add a test that the cancel route rejects untrusted origins. Use the `security-hardening` skill for the job-id input (validate format, no path use).
- [x] 4.5 MCP:
  - add `list_package_queue` and `cancel_package_job` to `packages/mcp-server-plugin/src/server/tools.manifest.ts`;
  - regenerate `generated/tools.ts`;
  - update the `install_package` description for the 202 shape.
  - Verify: the mcp-server-plugin tests pass.
- [x] 4.6 Run `doubt-driven-review` on the final REST and WS contract diff (busy 409 removed, `sessionsReloaded` moved, new messages) before it is merged into the branch, and record the outcome in design.md.
- [x] 4.7 Docs, delegated to DocScribe:
  - `docs/security/http-route-inventory.md` (new routes);
  - the package queue and drain-reload section of `docs/architecture.md`;
  - a CHANGELOG `[Unreleased]` entry with the BREAKING notes.
  - Verify: the docs build or lint passes, and `check-conventions` passes.
- [x] 4.8 Test (L1) in `packages/server/src/__tests__/package-routes.test.ts`, seam Fastify inject routes, harness exemplar `packages/server/src/__tests__/package-routes.test.ts`: package-install: 202 shapes kept. input: Fastify `inject` with stub wrapper · trigger: POST install / move / reset-to-npm · observable: install `{operationId,position}`; move `{moveId,phases,operationId,position}`; reset `{resetId,publishedSource,phases,operationId,position}`; status 202 each (test-plan #E11)
- [x] 4.9 Test (L1) in `packages/server/src/__tests__/addons-routes.test.ts`, seam Fastify inject routes, harness exemplar `packages/server/src/__tests__/addons-routes.test.ts`: addons-feature-catalog: toggle waits without the hub lock. input: global toggle waiting behind a running install · trigger: POST a folder toggle and GET `/api/addons/catalog` · observable: both answer before the install finishes (test-plan #X10)
- [x] 4.10 Test (L1) in `packages/server/src/__tests__/runtime-routes.test.ts`, seam Fastify inject routes, harness exemplar `packages/server/src/__tests__/runtime-routes.test.ts`: package-operation-queue: runtime stage waits in background. input: install running; Electron launch · trigger: POST `/api/runtime/update` · observable: 202 at once; `stage` stub starts only after the install; `POST /api/runtime/rollback` meanwhile answers `409 staging_busy` (test-plan #X11)
- [x] 4.11 Test (L1) in `packages/server/src/__tests__/addons-routes.test.ts`, seam Fastify inject routes (real listener), harness exemplar `packages/server/src/access/__tests__/hold-request.test.ts`: package-operation-queue: held request outlives socket timeout. input: real Fastify listener (`connectionTimeout` 10 s), install stub running 12 s · trigger: POST `/api/addons/:id/toggle` (global) · observable: response 200 after ~12 s; socket not destroyed; socket timeout restored after finish (test-plan #X7)

## 5. pi updates itself (`pi update` with npm fallback)

Blocked by: 2

- [x] 5.1 Write failing tests in `packages/server/src/__tests__/pi-core-updater.test.ts` for `runPiSelfUpdate`, using a fake spawn and a temp pi package dir with fixture outputs captured in the spike:
  - installed version equal to the targeted release (parsed from "Updated pi from X to Y" / "Updating pi with …@<v>") → updated;
  - an "Updated" line while the installed version did not change (the pnpm-misdetected case) → failed, no fallback;
  - with a user command configured, pi's "Updated" line is trusted (pi re-checked `pi --version` on PATH);
  - "Ran …, but `pi --version` reports …" → failed, no fallback;
  - "already up to date" → success with no fallback;
  - "Could not determine latest" (exit 1) → npm fallback;
  - "not writable" / "PI_SELF_UPDATE_COMMAND" / "run from WSL" (exit 0 or 1) → npm fallback;
  - exit 0 with no known verdict → failed with the last lines, no fallback;
  - with `PI_SELF_UPDATE_COMMAND` / `selfUpdateCommand` set, unavailable or failed outcomes never fall back to npm;
  - managed installs and non-pi core packages → npm directly;
  - `launchSource === "electron"` → runner never called.
  - Verify: the tests fail.
- [x] 5.2 Implement `runPiSelfUpdate` in `pi/pi-core-updater.ts`:
  - spawn `node <pi pkg dir>/dist/cli.js update` with the managed-Node env, piping output to `phase: "output"`;
  - classify by pi's verdict lines plus the installed version against the targeted release;
  - fall back to `defaultRunNpmUpdate`, emitting an output line "pi's own update was unavailable; using npm".
  - Verify: the tests from 5.1 pass, and the existing `pi-core-updater` / `pi-core-updater-managed-path` tests pass.
- [x] 5.3 `PiCoreChecker`: the pi row reads its latest version from `https://pi.dev/api/latest-version` (honouring `PI_OFFLINE`), falling back to `fetchPackageMeta`. Verify: `pi-core-checker.test.ts` cases with a fake fetch cover feed OK, feed down → npm, and both down → null.
- [x] 5.4 Change the npm path's permission hint to `sudo npm install -g <pkg>@latest` everywhere it appears. Verify: the `pi-core-updater` permission-hint test asserts the new text.
- [x] 5.5 Update the rows for `pi-core-updater.ts` and `pi-core-checker.ts` in `packages/server/src/pi/AGENTS.md` (or their sidecars), and verify `check-conventions` passes.
- [x] 5.6 Test (L1) in `packages/server/src/__tests__/pi-core-updater.test.ts`, seam runPiSelfUpdate, harness exemplar `packages/server/src/__tests__/pi-core-updater.test.ts`: pi-core-version-check: pi update outcome. input: fake spawn with spike fixture outputs + temp pi pkg dir (version 1.8.0) · trigger: run the pi-core update with each fixture: updated (pkg.json → 1.10.0), up-to-date, offline, not-writable, WSL-refused, pnpm-misdetected ("Updated" but pkg.json stays 1.8.0), "Ran … but reports", unknown · observable: updated → success, no npm; up-to-date → success, no npm; offline → npm called once; not-writable → npm called once; WSL-refused → npm called once; pnpm-misdetected → failed, no npm; "Ran…" → failed, no npm; unknown → failed with last 3 lines, no npm (test-plan #E12)
- [x] 5.7 Test (L1) in `packages/server/src/__tests__/pi-core-updater.test.ts`, seam runPiSelfUpdate, harness exemplar `packages/server/src/__tests__/pi-core-updater.test.ts`: pi-core-version-check: user command never overridden. input: `PI_SELF_UPDATE_COMMAND="mise use -g npm:{installSpec}"` set; fixtures unavailable / failed · trigger: run the pi-core update · observable: npm never spawned; result failed with pi's output (test-plan #E13)
- [x] 5.8 Test (L1) in `packages/server/src/__tests__/pi-core-updater.test.ts`, seam runPiSelfUpdate, harness exemplar `packages/server/src/__tests__/pi-core-updater-managed-path.test.ts`: pi-core-version-check: who uses pi update. input: packages: pi global, pi managed, `pi-agent-dashboard` global; `launchSource` electron/standalone · trigger: run the updater for each · observable: only pi global + standalone spawns `cli.js update`; the others spawn npm directly; electron never spawns `cli.js update` (test-plan #E14)
- [x] 5.9 Test (L1) in `packages/server/src/__tests__/pi-core-checker.test.ts`, seam PiCoreChecker, harness exemplar `packages/server/src/__tests__/pi-core-checker.test.ts`: pi-core-version-check: latest source. input: fake fetch: pi.dev ok `1.10.0` / pi.dev ECONNREFUSED / both down; `PI_OFFLINE=1` · trigger: `getStatus(true)` · observable: pi row latest `1.10.0` from pi.dev; npm value when pi.dev down; `null` + `updateAvailable:false` when both down; pi.dev not called when offline (test-plan #E15)
- [x] 5.10 Test (L1) in `packages/server/src/__tests__/pi-core-updater.test.ts`, seam runPiSelfUpdate (npm fallback), harness exemplar `packages/server/src/__tests__/pi-core-updater.test.ts`: pi-core-version-check: npm permission hint. input: npm fallback stderr `EACCES` · trigger: pi-core update via npm · observable: error text contains `sudo npm install -g @earendil-works/pi-coding-agent@latest`, not `npm update -g` (test-plan #E16)
- [ ] 5.11 Manual check: pi-core-version-check: pi update in the real container. input: Docker harness, pi downgraded to 1.8.0; second run with `PI_OFFLINE=1` · trigger: click Update on the pi row · observable: [judgment: row shows the new version after the update; offline run shows npm-fallback progress and still updates] (needs a writable global prefix in the harness; manual smoke) (test-plan: manual-only) (test-plan #X14)

## 6. Client mirrors the server queue

Blocked by: 4

- [x] 6.1 Rewrite `packages/client/src/lib/package/package-queue.ts` as a mirror:
  - state comes from `package_queue_state`, `package_progress`, `pi_core_update_progress`, `package_operation_complete`, the pi-core POST response and `GET /api/packages/queue` on WS reconnect;
  - enqueue marks (source, action) `queued` before the POST;
  - a frame always wins over the 202, which only records `operationId`;
  - drop FIFO, dedupe, 409 retry and dispatch by kind.
  - Verify: `package-queue.test.ts` and `package-queue-pi-core.test.ts` are rewritten for the mirror, covering reconnect resync, WS-before-202 ordering, progress lines, cancel by (source, action), pi-core POST completion and a server restart (empty state → idle), and they pass.
- [x] 6.2 `usePackageOperations`:
  - keep every current field (`operation`, `install`, `remove`, `update`, `coreUpdate`, `move`, `moveStateFor`, `clearMove`, `resetToNpm`, `statusFor`, `messageFor`, `queueDepth`, `runningSource`, `isAnyRunning`, `clearOperation`, `handleMessage`);
  - add `cancel(source, action?)`;
  - route `move` / `resetToNpm` through the queue, with `moveTracker` keeping partial-success bookkeeping.
  - Verify: `package-queue.integration.test.tsx` (fake WS seam), `usePackageOperations-pi-core.test.tsx`, `unified-packages-section-visible-queue`, `-core-cross-domain-queue` and `-core-survives-unmount` are updated and pass.
- [x] 6.3 Held requests in the client: a dropped toggle, cleanup or pi-core request shows "unknown: refreshing" and re-reads the catalog or versions instead of an error (`lib/addons/addons-api.ts`, `package-health-api.ts`, the pi-core POST in `package-queue.ts`). Verify: tests simulate a network error and assert a refresh with no error text.
- [x] 6.4 Remove `locked` / `lockedReason` (`PackageRow.tsx`, `plugin-row-parts.tsx`, `AddonFeatureRow.tsx`, `UnifiedPackagesSection.tsx` `moveLocked`), so Move, Reset-to-npm and "Reset to published version" queue and show Queued. Make `coreUpdate` accept several names, and have "Update All" (Core group and Updates tab) call it once. Verify: the row tests assert Move and Reset stay enabled while another job runs, and "Update All" sends one POST with every name.
- [x] 6.5 Update the `AGENTS.md` rows for every touched client file (`package-queue.ts.AGENTS.md`, `usePackageOperations.ts.AGENTS.md`, `PackageRow.tsx`, `UnifiedPackagesSection.tsx.AGENTS.md`, `move-tracker.ts`), and verify `check-conventions` passes.
- [x] 6.6 Test (L1) in `packages/client/src/components/__tests__/AddonFeatureRow.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations mirror (row render), harness exemplar `packages/client/src/components/__tests__/AddonFeatureRow.test.tsx`: package-install: no locked controls. input: mirror with a running pi-core job, then a running package install · trigger: render a feature row with a local part (`publishedVariantSource`) and Move · observable: Move and "Reset to published version" enabled in both cases; clicking them marks the part Queued (test-plan #E24)
- [x] 6.7 Test (L1) in `packages/client/src/components/__tests__/unified-packages-section-visible-queue.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations mirror, harness exemplar `packages/client/src/components/__tests__/unified-packages-section-visible-queue.test.tsx`: package-install: Update All one job. input: 2 updatable core packages · trigger: click Core "Update All" · observable: exactly one POST `/api/pi-core/update` with both names (test-plan #E25)
- [x] 6.8 Test (L1) in `packages/client/src/lib/__tests__/package-queue-pi-core.test.ts`, seam usePackageOperations mirror, harness exemplar `packages/client/src/lib/__tests__/package-queue-pi-core.test.ts`: package-install: pi-core response rules. input: POST answers 400 unknown / 200 `results:[]` / 200 per-package error · trigger: `coreUpdate` · observable: 400 → error text verbatim, 1 POST; empty → no error; per-package → exact `results[0].error`, 1 POST (test-plan #E26)
- [x] 6.9 Test (L1) in `packages/client/src/components/__tests__/package-queue.integration.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations + fake WS, harness exemplar `packages/client/src/components/__tests__/package-queue.integration.test.tsx`: package-install: mirror vs 202 race. input: fake WS + fetch where `package_queue_state(running)` and `package_operation_complete(success)` arrive before the 202 · trigger: `install("npm:a")` · observable: row ends `success`; never returns to `queued` after the 202 resolves (test-plan #F1)
- [x] 6.10 Test (L1) in `packages/client/src/components/__tests__/package-queue.integration.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations + fake WS, harness exemplar `packages/client/src/components/__tests__/package-queue.integration.test.tsx`: package-install: reconnect resync. input: mirror shows `npm:a` queued, `npm:b` running · trigger: WS reconnect with `GET /api/packages/queue` → empty (server restarted) · observable: both rows settle to idle; `queueDepth` 0 (test-plan #F2)
- [x] 6.11 Test (L1) in `packages/client/src/hooks/__tests__/usePackageOperations-pi-core.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations + fake WS, harness exemplar `packages/client/src/hooks/__tests__/usePackageOperations-pi-core.test.tsx`: package-install: progress line. input: running install `npm:a`; running pi-core job · trigger: `package_progress` / `pi_core_update_progress` frames "added 12 packages" · observable: row message equals the latest line; unmounted and remounted component shows the same line (test-plan #F3)
- [x] 6.12 Test (L1) in `packages/client/src/components/__tests__/package-queue.integration.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations + fake WS, harness exemplar `packages/client/src/components/__tests__/package-queue.integration.test.tsx`: package-install: cancel by action. input: mirror has queued update and queued remove for `npm:foo` · trigger: `cancel("npm:foo","remove")` · observable: DELETE sent with the remove job's id only; update stays queued (test-plan #F4)
- [x] 6.13 Test (L1) in `packages/client/src/components/__tests__/package-queue.integration.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations + fake WS, harness exemplar `packages/client/src/components/__tests__/package-queue.integration.test.tsx`: package-operation-queue: large queue. input: 38 queued jobs; mirror fed 76 `package_queue_state` frames (start + finish each), each listing all jobs · trigger: the summary line text reflects each frame within 500 ms (fake timers at 0 delay; real-timer render time per frame < 500 ms) · observable: one full drain of 38 jobs (test-plan #P1)
- [x] 6.14 Test (L1) in `packages/client/src/components/__tests__/package-queue.integration.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam usePackageOperations + fake WS, harness exemplar `packages/client/src/components/__tests__/package-queue.integration.test.tsx`: package-install: dropped held request. input: toggle / cleanup / pi-core fetch rejects with a network error · trigger: client call · observable: no error text shown; catalog / health / versions re-fetched once (test-plan #X12)

## 7. One install control with Cancel

Blocked by: 6

- [x] 7.1 Add `InstallAction` (idle / queued + Cancel / running with the latest progress line / done + Manage / error + Retry, `whitespace-nowrap`) and use it in `PackageCard`, the recommended rows and the `PackageRow` install paths. Verify: `InstallAction` component tests cover each state, Cancel calls `cancel(source, action)`, and the label never wraps at 320 px.
- [x] 7.2 Show the error text on the row's meta line with Retry. Verify: a test feeds a failed `package_operation_complete` and asserts the message and Retry.
- [x] 7.3 Test (L1) in `packages/client/src/components/__tests__/InstallAction.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam InstallAction component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.banner.test.tsx`: package-browse: install control never wraps. input: `InstallAction` in containers of width 320, 375, 1000 px (jsdom, computed style) · trigger: render each state · observable: label element has `white-space: nowrap`; states render exact labels Install / Queued / Installing… / Installed + Manage / Failed + Retry (test-plan #E22)
- [x] 7.4 Test (L1) in `packages/client/src/components/__tests__/InstallAction.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam InstallAction component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.banner.test.tsx`: package-browse: install fails. input: `package_operation_complete {success:false, error:"npm ERR! 404"}` · trigger: render the row · observable: Failed mark, meta line shows the error, Retry re-enqueues the same (action, source, scope) (test-plan #X13)

## 8. Browse layout (variant A)

Blocked by: 7

- [x] 8.1 `PackageBrowser`:
  - a pinned search box over recommended and npm (merged client-side, recommended first, deduped by source, type from `dashboardPlugin`, downloads from the matching npm hit);
  - type chips with All;
  - no-query view = compact Recommended (6 rows, "Show all N", "Install N suggested", "Install all missing" under Show all) followed by Popular on npm;
  - keep the `showInstalledSection` default and the cross-scope badges;
  - built from the settings kit (`Section`, `ItemRow`, `BTN`, `CONTROL`).
  - Verify: the `PackageBrowser` component tests cover the merged order, type and downloads on recommended results, the pinned search being the first control, compact recommended, the type-chip row (All + 5) and the `addons-hub` rules (installed-global not repeated, folder-only kept, the "all installed" line).
- [x] 8.2 Install from a name or URL as a folded `<form>`: Enter or Install… opens `PackageInstallConfirmDialog`, Cancel keeps the text, and Confirm queues and clears. `onConfirmInstall(source, pkg?, { onConfirmed })` lets a parent-owned dialog (`AddonsDiscoverTab`, `DirectorySettings/PackagesPage.tsx`) clear the field on confirm only. Verify: tests press Enter and assert the dialog is open and the field still holds its value, for both the internal and a parent-owned dialog.
- [x] 8.3 Replace the page-level banner with a one-line queue summary near the search box ("Installing <name> · N queued") and a short drain notice from `package_queue_drained` / `package_reload_settled`. Verify: `PackageBrowser.banner.test.tsx` is updated for the summary and the drain notice.
- [x] 8.4 Point `AddonsDiscoverTab` and the folder `DirectorySettings/PackagesPage.tsx` at the new layout. Remove the "Browse Packages" heading. Verify: `settings-extend-pages.test.tsx` and `FolderAddonsPage.test.tsx` pass with the new structure.
- [x] 8.5 Add `addons: "add-ons"` to `SETTINGS_PAGE_ALIASES` (`packages/client/src/components/settings/pages/registry.ts`). Verify: a registry test asserts `/settings/addons` redirects to the Add-ons page.
- [x] 8.6 Check theme parity: `node scripts/theme-token-guard.mjs` reports no new violations. Take screenshots of Base dark, Base light and one other palette from `themes.ts`.
- [x] 8.7 Update the `AGENTS.md` rows for `PackageBrowser.tsx` (sidecar), `AddonsDiscoverTab.tsx`, `RecommendedExtensions.tsx.AGENTS.md`, `PackageCard.tsx`, `PackagesPage.tsx` and `registry.ts`, and verify `check-conventions` passes.
- [x] 8.8 Test (L1) in `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.installed-section.test.tsx`: package-browse: merged search. input: recommended fixture (39, incl. `pi-web-access`, a `dashboardPlugin` entry) + npm fixture for `web` · trigger: type `web` in `PackageBrowser` · observable: rows: recommended `web` matches first (Suggested/Recommended marks), then npm; `pi-web-access` once; dashboard-plugin entry typed `dashboard-plugin`; `pi-web-access` shows `167k/wk` from the npm hit (test-plan #E17)
- [x] 8.9 Test (L1) in `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.installed-section.test.tsx`: package-browse: debounce. input: fake timers, fetch spy · trigger: type `w`,`e`,`b` at t=0,100,200 ms · observable: no search request at 599 ms; exactly one request with `q=web` at 600 ms (test-plan #E18)
- [x] 8.10 Test (L1) in `packages/client/src/components/__tests__/PackageBrowser.search.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.installed-section.test.tsx`: package-browse: type chips. input: merged results for `web` · trigger: click Extensions, then Dashboard plugins, then All · observable: only `extension` rows / only `dashboard-plugin` rows / all rows; chip row is All + 5 chips, no Installed pill (test-plan #E19)
- [x] 8.11 Test (L1) in `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`: package-browse: compact recommended. input: recommended fixtures with 0, 5, 6, 7, 39 listable entries · trigger: render Browse with an empty query · observable: 0 → "all recommended add-ons are installed" line; 5 → 5 rows, no Show all; 6 → 6 rows, no Show all; 7 → 6 rows + "Show all 7"; 39 → 6 rows + "Show all 39" (test-plan #E20)
- [x] 8.12 Test (L1) in `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/RecommendedExtensions.test.tsx`: addons-hub: recommended appears once. input: `pi-flows` global active; `pi-simplify` folder-only; `pi-flows` hub-off · trigger: render Browse · observable: no `pi-flows` row in Recommended; `pi-simplify` row with folder state; searching `flows` shows `pi-flows` with Installed mark (test-plan #E21)
- [x] 8.13 Test (L1) in `packages/client/src/components/__tests__/PackageBrowser.url-install.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.installed-section.test.tsx`: package-install: URL form keeps text. input: `PackageBrowser` with an internal dialog, and with parent `onConfirmInstall` · trigger: type `npm:pi-simplify`, press Enter, then Cancel; again Enter, then Confirm · observable: after Enter: dialog open, input value `npm:pi-simplify`; after Cancel: value kept; after Confirm: value `""` and one install enqueued (test-plan #E23)
- [x] 8.14 Test (L1) in `packages/client/src/components/settings/pages/__tests__/registry.test.ts`, seam settings registry, harness exemplar `packages/client/src/components/settings/pages/__tests__/registry.test.ts`: settings alias. input: `SETTINGS_PAGE_ALIASES` · trigger: resolve `/settings/addons` · observable: redirects to `add-ons` (test-plan #E27)
- [x] 8.15 Test (L1) in `packages/client/src/components/__tests__/FolderAddonsPage.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component (folder host), harness exemplar `packages/client/src/components/__tests__/FolderAddonsPage.test.tsx`: package-browse: same layout in the folder tab. input: folder `PackagesPage` with fixtures · trigger: render · observable: pinned search input is the first control; compact Recommended; folded URL install present (test-plan #E28)
- [ ] 8.16 Manual check: package-browse: visual quality. input: Browse in Base dark, Base light, one other palette at 375 / 768 / 1440 px · trigger: a human reviews the screenshots · observable: [judgment: matches the accepted mock (variant A), no clipped or wrapped labels, readable contrast] (test-plan: manual-only) (test-plan #F8)
- [x] 8.17 Test (L1) in `packages/client/src/components/__tests__/PackageBrowser.banner.test.tsx` (vitest runs `.test.tsx` from this `__tests__` dir; L1 level), seam PackageBrowser component, harness exemplar `packages/client/src/components/__tests__/PackageBrowser.banner.test.tsx`: package-browse: summary + drain notice. input: mirror frames: running + 2 queued, then drained `{reloaded:2,deferred:1}`, then settled `{s3: reloaded}` · trigger: render Browse · observable: summary "Installing <name> · 2 queued"; notice says 2 reloaded and 1 after its turn; the notice updates to 3 reloaded then hides; no info-tone notice element is rendered (static guard passes) (test-plan #F9)

## 9. User documentation

Blocked by: 5, 8

- [x] 9.1 Update `packages/docs-site/src/content/docs/openspec-packages/addons-discover.mdx`: the Browse tab (search over recommended and npm, compact Recommended, install from URL, Queued/Cancel, one reload after the queue drains), and the pi row updating through `pi update` with npm fallback. Verify with `pnpm --filter ./packages/docs-site build`.
- [x] 9.2 Update `packages/docs-site/src/content/docs/openspec-packages/packages.mdx` (folder Packages tab, same layout, queue behaviour). Verify with the docs-site build.
- [ ] 9.3 Re-record screen renders: update the capture targets and `covers` ids for the Browse tab and run `capture` into `packages/docs-site/frames/` (never hand-edited). Verify `check-frames` and `check-inventory` pass. (Partial: capture targets updated — URL-form steps now open the fold and use `url-submit`; `check-frames` passes; frames NOT re-recorded (needs the running docker harness); `check-inventory` flags `dialog:ResolveStaleDialog`, uncovered and unrelated to this change.) (test-plan: manual-only) — deferred: `pnpm capture` fails on ~40 unrelated dialog stills in the docker harness; re-record post-merge.

## 10. Integration checks

Blocked by: 4, 5, 8

- [x] 10.1 Re-run the in-repo REST callers that expect 202 (`tests/e2e/plugins-tab-live.spec.ts`, `package-providers-install.spec.ts`, `plugin-lane-runtime.spec.ts`) and the QA plugin tests `qa/tests/49-51`, and verify they pass unchanged.
- [x] 10.2 Run the full suite: `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log`, then `grep -nE 'FAIL|Tests +[0-9]+ failed' /tmp/pi-test.log` returns nothing. Also run `npm run quality:changed`.
- [x] 10.3 Run `review-code` on the full diff and fix findings until no blocking items remain.
- [x] 10.4 Test (L3) in `tests/e2e/addons-hub.spec.ts`, seam Playwright Docker harness, harness exemplar `tests/e2e/addons-hub.spec.ts`: package-browse: two tabs see the same queue. input: Docker harness (`PI_E2E_SEED=1`), two browser contexts on Add-ons › Browse · trigger: context A installs two recommended packages · observable: A shows Installing… then Queued; B shows the same states within 2 s; after both finish, both show Installed (test-plan #F5)
- [x] 10.5 Test (L3) in `tests/e2e/addons-hub.spec.ts`, seam Playwright Docker harness, harness exemplar `tests/e2e/addons-hub.spec.ts`: package-browse: cancel in the browser. input: as F5 with the second install queued · trigger: click Cancel on the queued row in B · observable: row returns to Install in A and B; only one install ran (`GET /api/packages/installed`) (test-plan #F6)
- [x] 10.6 Test (L3) in `tests/e2e/addons-hub.spec.ts`, seam Playwright Docker harness, harness exemplar `tests/e2e/addons-hub.spec.ts`: package-browse: pinned search. input: Docker harness, Browse with 39 recommended + popular rows · trigger: scroll the settings content to the bottom · observable: the search input's bounding box stays inside the viewport top area (top ≥ tab bar bottom, < 120 px below it) (test-plan #F7)
- [x] 10.7 Test (L3) in `tests/e2e/addons-hub.spec.ts`, seam Playwright Docker harness, harness exemplar `tests/e2e/terminal-reload-inprocess.spec.ts`: session-reload-on-package-change: one reload end-to-end. input: Docker harness with one seeded headless session · trigger: install two recommended packages back to back from Browse · observable: the browser WS receives exactly one live `/reload` terminal `command_feedback` for the session, after the second install completes (collected as in `terminal-reload-inprocess.spec.ts`) (test-plan #X15)

## Workflow follow-up

- Ship and archive through `ship-it` / `ship-change` once review gates pass.
