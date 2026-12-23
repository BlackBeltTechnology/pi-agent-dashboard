# Design

## Context

Source: the last 120 or so runs each of `CI` and `Nightly tests` on 2026-12-22 (221 runs, 151 of them failed or rerun). A test counts as flaky only if its job failed and the same job then passed on a later attempt of the same commit. This misses flakes that were never rerun, so the counts are a lower bound.

## Causes

"Runs" is the number of runs with a failure followed by a pass on the same commit.

### Shown by experiment

| Test | Runs | Cause | Evidence |
|---|---|---|---|
| `packages/agent-teams-plugin/src/bridge/__tests__/inproc-bridge-wiring.test.ts` "the spawn path carries…" | 3 | Waits 40 `setImmediate` turns, but the spawn path does several real file reads (`inproc-spawn-checks.ts`). A busy file-I/O thread pool outlasts 40 turns. | Thread pool kept busy: 3 of 3 fail. Same load with polling: 3 of 3 pass. Slowing `git` had no effect. The file also has a 30 ms sleep before a one-shot check (lane reconnect case). |
| `packages/blender/src/__tests__/render-module.test.ts` X7(a) | seen on 2 branches | `helpers/fake-renderer.mjs` calls `process.exit()` right after 200 stderr writes, so unflushed output is lost. `render.ts` waits for `close` and is correct. | The same write-then-exit pattern in `node:26` on Linux lost the last line in 231 of 300 runs; macOS 0 of 300. CI output stops around line 171 of 200. The test itself has not failed on demand, so task 1.3 first runs the real helper. |
| `packages/kb-plugin/src/server/__tests__/kb-routes.test.ts` "reflects new sources…" | 1 | Polls for 20 × 25 ms = 500 ms. | 4 of 8 runs fail under CPU load. |
| `packages/agent-teams-plugin/src/server/__tests__/store-persistence.test.ts` S79 | 1 | Expects more than 5 disk writes, but queued writes are merged when the disk is slow (CI saw exactly 5). | With 50 ms per write: today 3 of 3 fail, with the rounds from decision 5, 0 of 3. |
| `packages/kb/src/__tests__/query-worker-close.test.ts` | 3 | `helpers/blocking-query-worker.mjs` writes its `.entered` file before it starts the blocking child process. The test then aborts, and the worker can still be terminated in that gap, so it exits early. | 200 ms added in that gap: 4 of 8 tests fail, 3 of 3 runs, including the case hidden by `retry: 2`. Same gap with the file written by the child: 3 of 3 runs pass. |
| `scripts/__tests__/knip-scan.test.mjs` #E7, unused file | not rerun on the same commit | `biome-undeclared-dependencies.test.mjs` writes `src/__oracle_probe__.ts` and `src/__e11_probe__/{x,y}.ts` into `packages/demo-plugin` while Knip scans the tree. | A CI failure names the first file. With the second pair on disk, Knip reports both files. |

### Read from code, not yet reproduced

| Test | Runs | Likely cause |
|---|---|---|
| `google-plugin` `setup-timing.test.ts` (4 cases) | 7 case-runs | Fake time advances while real file I/O is pending, so the 60 s step limit can expire first. `e969b0430` (2026-12-15) added one I/O yield per tick; it still failed on 12-21 and 12-22. The real I/O is `node:fs/promises` in `src/server/setup/capture.ts`. Failing cases: "59 s and 59.999 s pass", R5a "clears the terms", B176 "done is terminal too", "capture → wizardStep 4". |
| `kb-extension` `git-provider-worker.test.ts` | 4 | Compares the text of two searches, but the footer and `details` include live state: forge sync (`forge syncing`) and commit indexing, which stops being awaited after `searchWaitMs` (2 s). The fixture's remote is a github.com URL, so forge sync also starts a real `gh`. Confirmed 2026-12-23: the CI log shows `forge syncing` against `forge unavailable: gh is not authenticated`. |
| `client` `MentionPicker.test.tsx` | 1 | Checks focus once, right after the list appears; focus is set in a later effect. |
| `automation-plugin` `home-folder-scope.test.ts` | 1 | Deletes its temp folder while queued run records may still be written (`ENOTEMPTY`). `drainRunStore()` in `run-store.ts` waits for them; other tests in the package already use it. |
| `blender` `real-binary.test.ts` | 1 | The Blender reset in `beforeEach` runs under the default 10 s hook limit, and the first one includes Blender's start. The shared `afterAll` waits up to 15 s for shutdown under the same 10 s limit. |
| `server` `event-wiring-core.test.ts` #E26, #E27 | local only (#E26) | Sleep 80 to 150 ms, then check once. |
| `server` `large-resume-replay.test.ts` E11, E12 | local only | `registerAfterHydration` sleeps 200 ms and `hydrate` 100 ms, then check once; E11 (a) and (b) have their own 150 ms waits. If the first subscribe has not been handled when the second register arrives, the reset has no receiver: a "wipe" row fails and a "no wipe" row passes without proving anything. Fails on `develop` too. |

### Unknown

| Test | Runs | What is known |
|---|---|---|
| `kb-routes.test.ts` S60 | 2 | The reindex job ends in `error`, not `idle`. The test does not print `lastError`, so CI logs hide the reason. Could be a product bug. |
| `kb-search-perf.test.ts` | 2 | `spawnedWorker` is false. Despite its name it means "the last job ran on a worker and ended ok", so a failed job looks the same as no worker. The harness collects the job log but does not return it. It may share a cause with S60. |
| `client` `CardSectionsContext.focus.test.tsx` F7 | 1 | An element expected to be present is null. Found 2026-12-23: a click on the chip before its mount effect has run is lost, a product bug (change `fix-folder-banner-chip-lost-click`). |

## Decisions

1. **Wait for the outcome, not for time.** Use `vi.waitFor` or the package's existing poll helper, always with an explicit timeout: the `vi.waitFor` default of 1 s is as fragile as the waits it replaces. Poll limits stay well below the test timeout, so a failure reports what was missing and not just "timed out".
2. **Test timeouts.** `kb-plugin`, `google-plugin` and `agent-teams-plugin` use Vitest's 5 s default. So do `kb` and `kb-extension`, whose tests start workers and call git. All five get 30 s, the value `parallel-test-execution` sets for other packages that start processes or do heavy I/O. Default poll limit there: 20 s. Passing tests take no longer.
3. **An absence cannot be polled for.** E11/E12 also assert that a wipe did *not* happen. The server logs `[replay] register <sid> skipWipe=` and sends the reset in the same synchronous step (`event-wiring.ts`). So the test counts those lines for the session just before it sends the register, waits for one more, then sends a WebSocket ping on the *browser* socket and waits for the pong. Frames arrive in order, so any reset has arrived by then. Before the register, the test waits until the browser has received the final `event_replay` of its subscribe, so the socket is known to be subscribed. The first register's replay must be finished before the browser subscribes: the test waits for `[replay] exit <sid> cause=complete`. E11 and E12 also boot with `idleMs: 5_000`, as other cases in the file do. With the default 250 ms, the idle exit sends a second reset, and a slow wait would count it. The store and reset checks stay as they are. A later session event is not used: it would change the stored count the test compares.
4. **Fail first.** Each fix is preceded by a run that fails for the stated reason. If the stated cause cannot be made to fail, the test moves to "Unknown".
5. **Compare what the test is about.** `git-provider-worker` keeps the full text comparison, with forge sync switched off in the fixture's KB config and `git.searchWaitMs` raised, so both searches see finished indexing and the same footer. No case in that file is about forge sync. `store-persistence` keeps the random write latency, because that is what exercises reordering, and today's 1 ms gap between triggers. It works in at least 10 rounds: each round fires three write triggers without waiting, then awaits `persistence.idle()`. Every round produces at least one write, and writes can still overlap within a round if the store stops queueing them. Waiting after every write would remove that overlap, and the test would pass with the queue deleted. Measured with the write chain removed from `enqueue` in `persistence.ts`: today's test fails 4 of 5 runs, and so does the version with rounds.
6. **Biome probes move to `packages/demo-plugin/src/generated/`.** Knip ignores `**/generated/**`; Biome does not. Checked with both probes there: Biome reports `noUndeclaredDependencies` and `useImportType`, Knip reports 0 files. `knip.json` and the lane's parallelism stay unchanged.
7. **`setup-timing` counts real file I/O.** The test wraps `node:fs/promises` with `vi.mock` and counts calls in flight. The clock moves in steps of at most 250 ms and only while the count is still zero after yielding to the event loop (chained calls drop to zero for a moment), both in `advanceUntil` and where this file jumps directly, because file I/O can start in the middle of a long jump. Real-time delays in the mock use the real `setTimeout`, captured before the fake timers are installed; otherwise the held clock never moves again. `capture.ts` is not changed.
8. **Diagnose before fixing the unknowns.** First make the failure say why: S60 prints `lastError`, and the `kb-search-perf` harness returns its job log. A product bug gets its own change, and the task here closes with a link to it.

## Running the tests

`npm test -- <file>` ignores the file name, and two gates skip tests silently. Use `npx vitest run <file>` with the `HOME` and `NODE_OPTIONS` of the `test:parallel` script, plus:

| File | Also needed |
|---|---|
| `knip-scan` and `biome-undeclared-dependencies` | `npm run test:ci-scenarios` (sets `RUN_CI_SCENARIOS=1`) |
| Blender `real-binary` | `BLENDER_WASM_E2E=1` and a Node with JSPI |

`large-resume-replay` is left out of `npm test` but runs when named directly, or with `npm run test:slow`.

A run counts only if it reports the expected number of passed tests and none skipped.

**Load.** "CPU load" means 6 `yes` processes per core. "Busy thread pool" means 8 parallel `crypto.pbkdf2` calls (400,000 rounds) started just before the step under test.

## Measured

Runs that passed, out of 10, under CPU load on the same Mac (2026-12-23). `develop` is `b74c67478`; the counts cover only the cases this change touches.

| Test | `develop` | Branch |
|---|---|---|
| `event-wiring-core` #E26 | 0 | 10 |
| `event-wiring-core` E10 (preferences) | 6 | 10 |
| `kb-routes` "reflects new sources…" | 1 | 10 |
| `large-resume-replay` E11, E12 | 5 rows failed, 1 or 2 runs each | 10 |
| `query-worker-close` r3 case | 8 | 10 |
| Blender `real-binary` (hook timeout) | 0 | 10 |
| `inproc-bridge-wiring`, `render-module`, `store-persistence`, `setup-timing`, `git-provider-worker`, `MentionPicker`, `home-folder-scope`, `CardSectionsContext` F7, `kb-routes` S60, `kb-search-perf`, `knip-scan`, `biome-undeclared-dependencies` | 10 | 10 |

CPU load alone does not trigger the causes in the last row. Those were shown by forcing the stated condition; the results are in `tasks.md`.

`large-resume-replay` E3, F4, X4 and X6 still fail under this load on the branch, as F4, X4 and X6 do on `develop`. They use the fixed waits that `proposal.md` leaves out.

## Risks

- A longer wait can hide a real slowdown. Speed is checked in the nightly budget lane, not here.
- Load-dependent failures cannot be proven gone, only made unlikely. The final check compares failure rates before and after under the same load.

## Decided: the fixed-wait guard is a separate change

The guard that bans fixed waits covers client tests only. These flakes recur because server and plugin tests are not covered. Extending it needs a baseline of today's occurrences that may only shrink. Owner decision, 2026-12-22: a separate change later, so these fixes land quickly.
