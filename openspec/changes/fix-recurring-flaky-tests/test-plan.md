# Test Plan — fix-recurring-flaky-tests

Stage: design   Generated: 2026-12-22

The behaviours under test are the existing tests themselves. Each row is the condition that breaks one today, and what must hold after the fix. Load terms are defined in `design.md`, "Running the tests".

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | git-provider-worker | decision-table | L1 | automated | slow `git` (200 ms per call), forge sync off | both searches run | both texts are equal; a changed result row still fails |
| E2 | store-persistence S79 | BVA | L1 | automated | each disk write takes 50 ms | 1000 mutations | more than 5 writes seen, order never goes back; fails at least 4 of 5 runs when the write chain is removed |
| E3 | knip-scan #E7 | fault-injection | L1 | automated | both Biome probes on disk | Knip scans the tree | 0 unused files; Biome still reports both probes |

### Performance

None. Speed is out of scope.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | MentionPicker E40 | state-convergence | L1 | automated | picker open, focus effect not run yet | the listbox appears | focus settles on the list, and returns to the link after Escape |
| F2 | CardSectionsContext F7 | state-convergence | L1 | automated | Focus switched on, then off | CPU load, 10 runs | chip present and banner absent, 10 of 10 |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | inproc-bridge-wiring | fault-injection (delay) | L1 | automated | busy thread pool | spawn command sent | 1 spawn request with 1 extension factory, 10 of 10 |
| X2 | render-module X7(a) | fault-injection (abort) | L1 | automated | fake renderer writes 200 lines, exits 1 | started 300 times in a Linux container | last line received 300 of 300 |
| X3 | kb-routes "reflects new sources" | fault-injection (delay) | L1 | automated | CPU load | config saved with `reindex: true` | chunk count above 0, 10 of 10 |
| X4 | event-wiring-core #E26, #E27 | fault-injection (delay) | L1 | automated | CPU load | session registers; deny reported | identity frame lists `path-yolo`; one refusal stored, none for the unknown prompt, 10 of 10 |
| X5 | large-resume-replay E11, E12 | fault-injection (delay) | L1 | automated | CPU load | bridge registers again after hydration | "no wipe" rows: 0 resets, count kept; "wipe" rows: 1 reset, count 0; 10 of 10 |
| X6 | setup-timing | fault-injection (delay) | L1 | automated | every `node:fs/promises` call takes 200 ms of real time | client step answers after 59.999 s and after 61 s of fake time | 59.999 s ends in `done`; 61 s ends in `handoff` with reason `timeout` |
| X7 | home-folder-scope | fault-injection (delay) | L1 | automated | run-record writes take 200 ms | the test ends | temp folder deleted without `ENOTEMPTY` |
| X8 | real-binary | fault-injection (delay) | L1 | automated | Blender reset takes 12 s | `beforeEach` runs | hook completes; no "Hook timed out in 10000ms" |
| X9 | kb-routes S60 | fault-injection (abort) | L1 | automated | the reindex job fails | the test checks the final status | the failure message contains `lastError` and the job log |
| X10 | kb-search-perf | fault-injection (abort) | L1 | automated | the measured job fails on its worker | the test checks the result | the failure message tells "job failed" from "no worker" |
| X11 | query-worker-close | fault-injection (delay) | L1 | automated | 200 ms between the "entered" signal and the block; no `retry` in the file | a database closes while an abandoned worker holds it | the close resolves only after that worker is released, 10 of 10 |

## Coverage summary

- Requirements covered: all 15 test files in groups 1 to 3 of `tasks.md`
- Tasks without a row: 1.1 and 1.4 (settings used by the rows), 3.3 (diagnosis), 4.1 and group 5 (checks)
- Scenarios by class: edge 3 · perf 0 · frontend 2 · error 11
- Scenarios by level: L1 16
- Scenarios by disposition: automated 16 · manual-only 0

## New infra needed

- none
