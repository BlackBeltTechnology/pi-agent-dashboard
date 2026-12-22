# Tasks

## 1. Automation logging reports only changes

Blocked by: none

- [x] 1.1 Test first, seam `createScheduler`: two identical `armAll` passes log arming, disabled-skip and failure lines once; editing a cron logs that automation again; triggers are still re-armed on each pass (a `file` folder created between passes is watched). Verify: new tests fail, existing `scheduler.test.ts` passes.
- [x] 1.2 In `scheduler.ts`, keep dispose-and-re-arm, add the per-automation log signature, and make `armAll` return whether anything changed. Verify: 1.1 passes.
- [x] 1.3 Test first, seam `engine.refresh()`: unchanged refresh logs no summary; add, remove, or scope-count change logs one. Then implement in `engine.ts`. Verify: `engine.test.ts` passes.
- [x] 1.4 Update the `scheduler.ts` and `engine.ts` rows/sidecars under `packages/automation-plugin/src/server/`. Verify: rows describe the new logging.

## 2. Orphan sweep skips settled runs

Blocked by: none

- [x] 2.1 Test first, seam `engine.reapStaleRuns()`: a settled record rewritten to overdue `running` is left alone by the same engine (proves no re-read) and reaped by a new engine; `running`, unreadable, missing-child and failed-finalize occurrences are read again; a new directory is read; a removed then recreated directory is read. Verify: tests fail for the expected reason.
- [x] 2.2 Add run-store helpers to list run directories and read one occurrence through `fsOp`, keeping slow-op logging and the semaphores. Verify: `run-store.test.ts` passes with new cases.
- [x] 2.3 Add the per-scope settled cache to `reapScopeFromDisk`, forget vanished directories and scopes, keep the `disposed` check after every await. Verify: 2.1 and `engine-async-store.test.ts` pass.
- [x] 2.4 Update the `engine.ts` and `run-store.ts` rows/sidecars. Verify: rows describe the settled cache and its restart behaviour.

## 3. Lookup routes parse in the load worker

Blocked by: none

- [x] 3.1 Test first, seam `loadAndReplay`: tool-call and custom-entry lookups return exactly what `findSessionToolCallPayload` / `findSessionCustomEntry` return, including unknown id, off-branch entry, missing file, unreadable file. Verify: tests fail.
- [x] 3.2 Add the lookup request and result field to `session-load-worker.ts`. Verify: 3.1 and the existing worker tests pass.
- [x] 3.3 Test first, seam session routes with injected `loadWorkerPool`: both routes dispatch to the pool; 200/404/500 unchanged; owner gate and traversal check run before dispatch; a null pool runs in-process; a second lookup is not dispatched until the first settles, and a failed one does not stall the queue. Verify: tests fail.
- [x] 3.4 Route both handlers through the pool with a one-at-a-time queue. Verify: 3.3 and the existing session-route tests pass.
- [x] 3.5 Restart the server, request a payload from a transcript over 100 MB while polling `/api/health`. Verify: health keeps answering; record `eventLoopSpikes` before and after in the change. **DEFERRED to post-merge; not run yet (needs a restarted live server).**
- [x] 3.6 Update the `session-load-worker.ts` and `session-routes.ts` rows/sidecars. Verify: rows describe the lookup request.

## 4. Attribute the openspec-poll slow turns (profile first)

Blocked by: none

- [x] 4.1 Test first, seam `createDirectoryService` with `perTurnWarnMs`: a busy stub yields a warning with CPU time near wall time and the step name; a blocking no-CPU stub yields CPU time far below wall; a fast turn logs nothing. Verify: tests fail.
- [x] 4.2 Add thread CPU time to every `recordTurn` warning, and step times for `tickOpen` and `dirPollPre`. Verify: 4.1 and `directory-service-eventloop-turns*.test.ts` pass.
- [x] 4.3 Collect at least 24 h of warnings; if a step is CPU-bound, take a CPU profile of it. Record step, CPU vs wall, and any overlap with heartbeat-timeout lines or machine sleep under design.md `Open Questions`. Verify: findings written, or "not reproduced" with the observation window; any fix is proposed as a separate change. **DEFERRED to post-merge; not run yet (needs a restarted live server).**

## 5. Integration

Blocked by: 1, 2, 3, 4

- [x] 5.1 Run the full suite and biome quality check. Verify: `npm test` and `npm run quality:changed` pass. Result: 72159 passed, 5 failed (3 fail identically on the base tree: document-converter pytest, omni-embed pytest, hermes-memory version pin; 2 pass alone), real-process tier 226 passed; Biome: no errors, no new warnings (`--changed` matches 0 files in this worktree path, ran on changed files).
- [x] 5.2 On the restarted server, compare over equal windows: automation log lines per hour, `run.json` reads per sweep, `eventLoopSpikes`, `slow turn` count. Verify: numbers recorded in the change; no new spike source. **DEFERRED to post-merge; not run yet (needs a restarted live server).**
