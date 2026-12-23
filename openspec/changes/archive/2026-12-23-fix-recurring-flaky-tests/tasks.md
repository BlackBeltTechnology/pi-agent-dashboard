# Tasks

Read "Running the tests" in `design.md` first: some files are skipped silently without extra settings. For each fix: make the test fail for the stated reason, fix it, then rerun it under the same condition. Write both results next to the task. These tests already exist, so each one is its own exemplar unless another is named.

## 1. Proven causes

- [x] 1.1 Set `testTimeout: 30_000` in the `vitest.config.ts` of `kb`, `kb-extension`, `kb-plugin`, `google-plugin` and `agent-teams-plugin`
- [x] 1.2 `packages/agent-teams-plugin/src/bridge/__tests__/inproc-bridge-wiring.test.ts`: poll `double.spawnRequests` with a 20 s limit instead of 40 turns, and poll for the second hello instead of the 30 ms sleep. Input: busy thread pool. Trigger: spawn command. Observable: 1 spawn request with 1 factory, 10 of 10 (test-plan #X1)
  - Result: busy thread pool: before 0 of 3 pass, after 10 of 10.
- [x] 1.3 `packages/blender/src/__tests__/helpers/fake-renderer.mjs`: exit only after stderr is flushed. It needs only Node, so run it 300 times in a `node:26` Linux container before and after. Input: 200 lines, exit 1. Trigger: start. Observable: last line received 300 of 300; `render-module.test.ts` stays green (test-plan #X2)
  - Result: last line received in `node:26` on Linux: before 131 of 300, after 300 of 300.
- [x] 1.4 `packages/kb-plugin/src/server/__tests__/helpers/kb-routes-harness.ts`: raise the `pollStats` limit from 4 s to 20 s
- [x] 1.5 `packages/kb-plugin/src/server/__tests__/kb-routes.test.ts` "reflects new sources…": use `pollStats` instead of the 500 ms loop. Input: CPU load. Trigger: config saved with `reindex: true`. Observable: chunk count above 0, 10 of 10 (test-plan #X3)
  - Result: under CPU load: before 1 of 10 pass; after: see `design.md`, "Measured".
- [x] 1.6 `scripts/__tests__/biome-undeclared-dependencies.test.mjs`: write both probes to `packages/demo-plugin/src/generated/` and clean up that folder; update the path in the `lint-ledger.test.mjs` comment. Input: both probes on disk. Trigger: Knip scan. Observable: 0 unused files, and Biome still reports both probes (test-plan #E3)
  - Result: both probes on disk: before, Knip #E7 fails; after, 0 unused files, and Biome reports both.
- [x] 1.7 `packages/agent-teams-plugin/src/server/__tests__/store-persistence.test.ts` S79: work in rounds that end with `persistence.idle()` and keep the random latency (design decision 5). Input: 50 ms extra per write, for the check only. Trigger: 1000 mutations. Observable: more than 5 writes, order never goes back, and with the write chain temporarily removed the test fails at least 4 of 5 runs, as today (test-plan #E2)
  - Result: 50 ms per write: before 0 of 3 pass, after 3 of 3. Write chain removed: the old test fails 3 of 5 runs, the new one 9 of 10.
- [x] 1.8 `packages/kb/src/__tests__/helpers/blocking-query-worker.mjs`: let the blocking child process write the `.entered` file; remove `retry: 2` from `query-worker-close.test.ts` and make its `entered()` helper fail with a message when it gives up. The helper is also used by tests in `kb-extension` and `context-manager`: run those too. Input: 200 ms added between signal and block, for the check only. Trigger: database closes while an abandoned worker holds it. Observable: close resolves only after release, 10 of 10 (test-plan #X11)
  - Result: 200 ms delay before the block: before 4 of 8 tests fail in 3 of 3 runs, after 10 of 10 pass. The r3 case also ran its two setup requests under the host's 600 ms limit, which a slow child start can exceed; they now have their own limit. The barrier under test keeps 600 ms.

## 2. Causes read from code

- [x] 2.1 `packages/server/src/__tests__/event-wiring-core.test.ts` #E26 and #E27: poll for the frame and the stored refusal. Do the same for the 150 ms wait in `event-wiring-preferences-before-initial-prompt` in this file. For "nothing recorded", send a `path_yolo_request` after the report on the same socket and wait for its `path_yolo_result`; the server handles messages in order, so the report has been handled by then. Give that request its own `requestId` and make the last check look up `r1` by id. Replace the two 100 ms sleeps before it as well: messages on one socket are handled in order, so they can go. Input: CPU load. Trigger: register; deny reported. Observable: `path-yolo` listed; one refusal stored, none for the unknown prompt, 10 of 10 (test-plan #X4)
  - Result: under CPU load: #E26 before 0 of 10 pass, E10 (preferences) before 6 of 10; after 10 of 10 for all. #E27 did not fail in the 10 runs before.
- [x] 2.2 `packages/server/src/__tests__/large-resume-replay.test.ts` E11 and E12: follow design decision 3 in `registerAfterHydration` and in E11 (a) and (b): `idleMs: 5_000`, the first replay's exit log before subscribing, then the counted log line and browser ping. In `hydrate` and before the second register in (a) and (b), replace the sleeps with a wait for the subscribe's final `event_replay` on the browser socket. Do not wait for a fingerprint: E11 (h) has none, and it is stored in the same step as the events. Input: CPU load. Trigger: second register. Observable: "no wipe" rows 0 resets and count kept, "wipe" rows 1 reset and count 0, 10 of 10 (test-plan #X5)
  - Result: under CPU load: before, 5 different E11 and E12 rows failed over 10 runs; after, all pass 10 of 10. Other cases in the file (E3, F4, X4, X6) still fail under this load, as before: out of scope, see `proposal.md`.
- [x] 2.3 `packages/google-plugin/src/server/__tests__/setup-timing.test.ts` and `src/__tests__/setup-harness.ts`: count file I/O in flight and hold the fake clock while it is above zero, in steps of at most 250 ms (design decision 7). Input: every `node:fs/promises` call takes 200 ms. Trigger: client step answers after 59.999 s and 61 s. Observable: `done`, and `handoff` with reason `timeout` (test-plan #X6)
  - Result: 200 ms per call: before 4 of 17 tests fail in 2 of 2 runs, after 3 of 3 runs pass. The slow-disk case is now a permanent test.
- [x] 2.4 `packages/kb-extension/src/__tests__/git-provider-worker.test.ts`: switch forge sync off and raise `git.searchWaitMs` in the config that `setup()` writes, for every case that does not set its own `git` config. Input: slow `git` (200 ms per call). Trigger: both searches. Observable: equal text, and a changed result row still fails (test-plan #E1)
  - Result: slow `git` alone does not fail. The cause is forge sync, as the CI log of 2026-12-22 shows (`forge syncing` against `forge unavailable: gh is not authenticated`). With a `gh` that answers after 1.5 s: before 0 of 3 pass, after 10 of 10. An extra commit between the searches still fails the test.
- [x] 2.5 `packages/client/src/components/tool-renderers/__tests__/MentionPicker.test.tsx`: wait for focus on the list. Input: picker open, focus effect not run yet. Trigger: listbox appears. Observable: focus on the list, then on the link after Escape (test-plan #F1)
  - Result: focus delayed by 50 ms: before 0 of 2 pass, after 3 of 3.
- [x] 2.6 `packages/automation-plugin/src/server/__tests__/home-folder-scope.test.ts`: await `drainRunStore()` before deleting the temp folder, as `src/__tests__/work-source-fanout.test.ts` does. If files still appear, find the writer; do not add retries to the delete. Input: run-record writes take 200 ms. Trigger: test ends. Observable: no `ENOTEMPTY` (test-plan #X7)
  - Result: with writes delayed, E2 and E4 still had records pending when the folder was deleted, and files came back afterwards (6 leftover folders in 3 runs); after: none. The `ENOTEMPTY` error itself did not occur on demand.
- [x] 2.7 `packages/blender/src/__tests__/real-binary.test.ts`: give the reset hook the file's `REAL_TIMEOUT_MS`, and the `afterAll` in `helpers/real-binary-session.ts` 30 s. Input: a 12 s delay added before the reset, for the check only. Trigger: `beforeEach`. Observable: hook completes (test-plan #X8)
  - Result: before: "Hook timed out in 10000ms"; after: 19 of 19 tests pass.

## 3. Unknown causes

- [x] 3.1 `packages/kb-plugin/src/server/__tests__/kb-routes.test.ts` S60: put `lastError` and the job log in the failure message. Input: reindex job fails. Trigger: final status check. Observable: the message names the reason (test-plan #X9)
  - Result: with an injected failure the message shows `lastError` and the job log.
- [x] 3.2 `packages/kb-plugin/src/server/__tests__/helpers/kb-perf-harness.ts`: return the job log, and show it in `kb-search-perf.test.ts` when `spawnedWorker` is false. Input: job fails on its worker. Trigger: result check. Observable: "job failed" can be told from "no worker" (test-plan #X10)
  - Result: with an injected failure the message shows `mode=worker … outcome=error` and the reason.
- [x] 3.3 Run S60 and `kb-search-perf` 30 times under CPU load. If either fails, fix the test, or open a change for the product bug and link it here. If neither fails, tasks 3.1 and 3.2 stand as the result: record that the cause is still open, so the next CI failure names it
  - Result: 30 of 30 runs pass for both tests under CPU load. The cause is still open; the next CI failure prints `lastError` and the job log.
- [x] 3.4 `packages/client/src/lib/state/__tests__/CardSectionsContext.focus.test.tsx` F7: find which check fails, then fix it. If 30 runs under CPU load do not fail, give each check a message that names it and record the cause as open. Input: Focus on, then off. Trigger: CPU load. Observable: chip present and banner absent, 10 of 10 (test-plan #F2)
  - Result: cause found: a product bug. A click that lands between the chip's appearance and its mount effect is lost (3 of 3 runs when forced; the three CI failures stop at the same line). Own change: `openspec/changes/fix-folder-banner-chip-lost-click`. F7 now waits for that effect before it clicks and names each check; 10 of 10 under CPU load.

## 4. Already fixed

- [x] 4.1 Check CI history for failures after the fix; move any test that failed again to group 3:
  `csp-report-sink-socket` (server, `32687a073`), `claude-plugin-ensure-dashboard` X5 (scripts, `76c03295a`), `budget-assertions` (scripts, last failure 2026-12-04), `start-dialog` (agent-teams-plugin, `1079452b1`), `hooks.test.ts` (agent-teams-plugin, `ce108de25`)
  - Result: 1500 failed CI and nightly jobs checked. None failed again for the same reason. `budget-assertions` failed on three branches after 2026-12-04, each time for a real finding in that branch's new test. The nightly `csp-report-sink-socket` failure of 12-21 ran on a commit without the fix.

## 5. Verify

- [x] 5.1 Run every touched file 10 times under CPU load on `develop` and on the branch; add both failure rates to `design.md`
  - Result: see `design.md`, "Measured".
- [x] 5.2 Confirm that the diff has no production code, no new `retry` or `skip`, and no removed assertion
  - Result: only test files, test helpers, `vitest.config.ts`, `AGENTS.md` rows and OpenSpec files. No new `retry` or `skip`; one `retry` removed. Every removed assertion line comes back with a wait or a message.
- [x] 5.3 Run `npm test`, `npm run test:slow` and `npm run test:ci-scenarios`; update the `AGENTS.md` rows of changed helpers
  - Result: `npm run test:slow` passes. `npm test`: 4 failures, none in a touched file: the two Python wrappers and the version check that always fail on this Mac, and `role-bindings-watcher` X8, which passes 5 of 5 alone (load; not in the flake list). `test:ci-scenarios`: 6 time-limit failures while another worktree's tests ran; alone, 5 pass, and `shared-heavy-files` (a 10 s file limit) fails on `develop` too.
- [x] 5.4 Start the CI workflow three times on the final commit (`gh workflow run ci.yml --ref <branch>`, always a full run); all three pass without rerunning a job. A failure of S60 or `kb-search-perf` with its new message goes back to 3.3; any other failure is checked against `design.md` and recorded
  - Result: 3 of 3 full runs pass without a rerun, on `05a749271`: runs 51391524866, 51397156063 and 51411572342.
