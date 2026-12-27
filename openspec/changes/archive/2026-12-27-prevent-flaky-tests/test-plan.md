# Test Plan — prevent-flaky-tests

Stage: design   Generated: 2026-12-22

These tests must follow the rules they protect: they wait for an event or a file entry, never for a fixed time. Limits are shortened through variables or an injected clock. Every test that starts the runner or the stress script clears `CI` and the `PI_TEST_*` variables and uses its own port.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| E1 | flaky-test-prevention: failed run shows load | BVA | L1 | automated | Linux memory pressure 9.9, 10, 10.1; CPU pressure 59.9, 60, 60.1; macOS level 1, 2, 4 | the overload rule runs | overloaded: no, yes, yes for each of the three series |
| E2 | flaky-test-prevention: failed run shows load | BVA | L1 | automated | timer 499, 500, 501 ms late; on 18 cores, 4.4, 4.5, 4.6 cores used outside the run | the overload rule runs | overloaded: no, yes, yes for both series |
| E3 | flaky-test-prevention: high CPU from the suite alone | decision-table | L1 | automated | CPU 100% busy, every other value within its limit | the overload rule runs | not overloaded |
| E4 | flaky-test-prevention: a value cannot be measured | EP | L1 | automated | recorded `sysctl`, `ps` and `/proc/pressure` output that is valid, empty, malformed or missing | the parsers run | valid output gives the literal recorded numbers; the rest gives `null`, never 0 |
| E5 | flaky-test-prevention: overloaded / calm / time range unknown | BVA | L1 | automated | failed file from 10 s to 14 s; one overloaded sample at 7.9, 8, 16 or 16.1 s; also a file whose start equals its end | the command fails | "not overloaded", "overloaded", "overloaded", "not overloaded"; "unknown" for the last file |
| E6 | flaky-test-prevention: real-process test fails locally | EP | L1 | automated | main report without failures, real-process report with one failed file | the command fails | the load line names that real-process file |
| E7 | flaky-test-prevention: runner preserves behaviour | EP | L1 | automated | fixture command that exits with 0, 1 or 7 and prints its arguments; arguments `a b` and `--flag=x` | the runner wraps it | same exit code; arguments printed unchanged and in order |
| E8 | flaky-test-prevention: real-process test fails locally | decision-table | L1 | automated | both Vitest configs with `PI_TEST_REPORT` and `CI` each set and unset, in and out of an agent session | the configs load | report written when either is set; retry is 1 only with `CI`; without `CI` the console reporter is the one Vitest picks itself |
| E9 | flaky-test-prevention: runner preserves behaviour | decision-table | L1 | automated | `package.json` with `test` calling the runner | the contract test follows `pnpm test` | it still finds both boundary checks, `test:parallel` and `test:real-process`; a budget variable on any of them still fails |
| E10 | flaky-test-prevention: CI keeps the record | decision-table | L1 | automated | `ci.yml` | the contract test reads it | unit shards use the runner; the load upload runs on success and failure, has the attempt number in its name and `continue-on-error`; every other upload has `overwrite: true` |
| E11 | flaky-test-prevention: two worktrees run the suite | state-convergence | L1 | automated | run A holds the slot from another worktree | run B starts | B prints A's worktree and PID, and B's command starts after A's command has ended (order from a shared log file) |
| E12 | flaky-test-prevention: wait limit is reached | BVA | L1 | automated | limits shortened by variables; one holder that never ends | the limit for the same holder expires; in a second case the total limit | B runs its command and warns that another full run is active |
| E13 | flaky-test-prevention: several runs wait | state-transition | L1 | automated | injected clock; holder changes just before the limit for the same holder | the original limit passes | the waiting run is still waiting |
| E14 | flaky-test-prevention: CI does not wait / nested run | decision-table | L1 | automated | slot held and machine busy; `CI`, `PI_TEST_GATE=off`, nested, or none set | the run starts | no wait in the first three cases; a wait in the last |
| E15 | flaky-test-prevention: busy machine delays a run | BVA | L1 | automated | injected CPU use 79.9, 80 and 80.1%; busy then calm; always busy; memory pressure unknown | the calm-machine wait runs | no wait, wait, wait; no warning after calming down; a warning naming the value when always busy; no wait for an unknown value; `PI_VITEST_MAX_WORKERS` unchanged in the command |
| E16 | parallel-test-execution: limit per shard | BVA | L1 | automated | 0, 1, 3 and 4 unchanged failed files that pass on rerun | pull request mode runs | 0: refused, 1 and 3: exit code 0, 4: exit code 1 without a rerun |
| E17 | parallel-test-execution: rerun limits | decision-table | L1 | automated | one failed file that is changed; is environment-gated; `base: null` with `enumerated: true`; `enumerated: false`; no selection; a push event | pull request mode runs | each: no rerun, exit code 1, the reason is named |
| E18 | parallel-test-execution: flaky file passes on rerun | state-transition | L1 | automated | one unchanged file that fails once and passes on rerun | pull request mode runs | exit code 0; a warning and the job summary name the file; the record holds the first failure message; the first report is byte-identical |
| E19 | parallel-test-execution: rerun covers whole files | EP | L1 | automated | failed slow-tier file with `RUN_SLOW_TESTS=1` | the rerun starts | the file is in the rerun report with status `passed` |
| E20 | parallel-test-execution: limit across shards | BVA | L1 | automated | records with 3 excused files in total, then 2 + 2 | `check-result.mjs` runs on a pull request | exit code 0; then exit code 1 naming all 4 files |
| E21 | affected-test-selection: aggregate checks records | decision-table | L1 | automated | empty shard without a record; `enumerated: false` with 3 of 4 records; push event without records | `check-result.mjs` runs | passes; fails naming the missing shard; passes |
| E22 | parallel-test-execution: an excused failure stays visible | decision-table | L1 | automated | `ci.yml` | the contract test reads it | the rerun is in the same step as the tests and only on pull requests; an incomplete record is uploaded before the tests and the final one always after; both keep 90 days and carry the attempt number |
| E23 | flaky-test-prevention: a new fragile test / too few rounds | BVA | L1 | automated | stub test runner; 2 of 10 rounds fail; or no failure with 2 and with 3 completed rounds | the check ends | exit code 1 with "2 of 10"; exit code 0 with a warning; exit code 0 without one |
| E24 | flaky-test-prevention: sibling with a similar name | EP | L1 | automated | changed `a.test.ts` passes, unchanged `a.test.tsx` fails | the check ends | exit code 0 |
| E25 | flaky-test-prevention: no unit test file changed | decision-table | L1 | automated | changed list with a deleted, an uncollected, a real-process, a budget, a slow-tier, an environment-gated and a normal unit test file | files are chosen | only the normal file runs; slow-tier and environment-gated files are listed with a reason |
| E26 | flaky-test-prevention: changed files unknown / skipped by label | decision-table | L1 | automated | `base: null`; label present; label cannot be read | the check runs | success with a warning; success with "skipped by label"; the rounds run |
| E27 | flaky-test-prevention: changed unit tests run under load | decision-table | L1 | automated | a failed round with and without `--report-only` | the check ends | exit code 0 with a warning; exit code 1 |
| E28 | flaky-test-prevention: one full local run at a time | state-convergence | L1 | automated | local stress run holds the slot | a gated run starts | the gated run names the stress run and waits; with `PI_TEST_RUNNER_ACTIVE` the stress run itself does not wait |
| E29 | affected-test-selection: aggregate checks the stress job | decision-table | L1 | automated | stress result success, failure, cancelled or skipped, on a pull request and on a push | `check-result.mjs` runs | on a pull request only success passes; on a push skipped passes |
| E30 | ci-cd-pipeline: CI workflow | decision-table | L1 | automated | `ci.yml` | the contract test reads it | `stress` runs only on pull requests, is in `ci-result`, has a 25 minute limit, both read permissions, no `continue-on-error`, and uploads its Vitest reports |
| E31 | stable-tests-skill: ships with the package | EP | L1 | automated | package manifest and packed file list | the wiring test runs | `stable-tests` is registered and its `SKILL.md` is packed |
| E32 | stable-tests-skill: rule for each cause | EP | L1 | automated | text of `stable-tests` | the text test runs | triggers for waits, timers, processes, files and ports; the 8 causes each with a wrong and a right example; "not a fix" rule; checklist with repeated runs under load; pointer to `systematic-debugging`; no path or command of this repository |
| E33 | scenario-design-discipline: speed checks | EP | L1 | automated | text of `scenario-design` and its schema | the text test runs | no speed or load row routed to a blocking level; the example for this repository names `*.budget.test.ts`; "within 500ms" is gone |
| E34 | scenario-design-discipline: asynchronous scenarios | EP | L1 | automated | text of `scenario-design` | the text test runs | rules for the awaited signal and for the later event after which an absence is checked |
| E35 | stable-tests-skill: repository instructions | EP | L1 | automated | root `AGENTS.md` and the `implement` skill | the test reads them | both name `stable-tests`; the `implement` skill names `npm run test:stress` |

### Performance

None. The change sets time limits for waiting, not speed targets.

### Frontend-quirk

None. No user interface is affected.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| X1 | flaky-test-prevention: run is interrupted | fault-injection | L1 | automated | command with a child and a detached grandchild, both ignoring `SIGTERM` | the runner gets `SIGTERM`, then in a second case `SIGINT` | both processes are gone before the runner exits; exit code is not 0 |
| X2 | flaky-test-prevention: the holder is killed | fault-injection (abort) | L1 | automated | same command tree | `SIGKILL` to the runner's process group | polling finds the child and the grandchild gone |
| X3 | flaky-test-prevention: the record cannot be written | fault-injection | L1 | automated | `test-results` is not writable; command exits with 0 or 1 | the run ends | a warning, and exit code 0 or 1 as given by the command |
| X4 | flaky-test-prevention: run stops before the tests start | state-transition | L1 | automated | both reports of an earlier failed run on disk; command exits with 1 without writing any | the run ends | no file name from the earlier reports in the output |
| X5 | flaky-test-prevention: nested run | state-transition | L1 | automated | the wrapped command starts the runner again | both end | report and load record of the outer run have the outer content; the inner run printed no wait line |
| X6 | flaky-test-prevention: another program owns the port | EP | L1 | automated | port answers with HTTP, 1 MB of data, terminal control characters, or nothing | the run starts | the command runs without a slot after a warning; the output holds no control characters from the reply |
| X7 | flaky-test-prevention: slow holder | fault-injection (delay) | L1 | automated | holder answers only the second attempt | a second run starts | it waits for the slot |
| X8 | flaky-test-prevention: the holder ends while being asked | fault-injection (abort) | L1 | automated | holder closes the connection without data and exits | a second run asks it | the second run holds the slot; a third run is told the PID of the second |
| X9 | flaky-test-prevention: the holder is killed | fault-injection (abort) | L1 | automated | holder whose tests ignore `SIGTERM`; a waiting run | `SIGKILL` to the holder | the waiting run's command starts only after the old tests are gone (order from a shared log file) |
| X10 | parallel-test-execution: error outside a test | fault-injection | L1 | automated | count of outside errors is 1, missing, or malformed | pull request mode runs | no rerun, exit code 1 |
| X11 | parallel-test-execution: fails twice / test disappears | fault-injection | L1 | automated | on rerun: the test fails again; a test that passed at first is skipped; the failed test is missing; the file is missing; an outside error occurs | the rerun ends | each: exit code 1, no file excused |
| X12 | parallel-test-execution: error outside a test | fault-injection | L1 | automated | fixture with one unhandled rejection; fixture whose Vitest process is killed | Vitest runs with the reporter | count 1; no count file |
| X13 | parallel-test-execution: record unreadable / re-run lost / no load data | fault-injection | L1 | automated | record missing, malformed or incomplete; attempt 1 complete with attempt 2 incomplete; complete record with load `null` | `check-result.mjs` runs on a pull request | fails naming the shard in the first four cases; passes in the last |
| X14 | flaky-test-prevention: round in progress at the limit | fault-injection (delay) | L1 | automated | shortened time limit; round 4 never ends | the limit is reached | round 4 is stopped and not counted; exit code 0 with 3 rounds |
| X15 | flaky-test-prevention: fails without load / missing tool | EP | L1 | automated | one file fails, or all its tests skip, in the round without load | the check runs | exit code 1 naming the file; or listed as not tested |
| X16 | flaky-test-prevention: round without a usable report | fault-injection (abort) | L1 | automated | in one round the report is missing, malformed, lacks a requested file, or an outside error occurs | the check ends | that round counts as failed; exit code 1 |
| X17 | flaky-test-prevention: load does not outlive the check | fault-injection | L1 | automated | load processes running | the check succeeds, fails, or gets `SIGTERM` | polling finds every load process gone in all three cases |

---

## Coverage summary

- Scenarios by class: edge 35 · perf 0 · frontend 0 · error 17
- Scenarios by level: L1 52
- Scenarios by disposition: automated 52 · manual-only 0
- Checked in a real run instead of by a scenario, before merge: queue of three worktrees (task "three worktrees"), rerun and stress check on a throwaway pull request, stress calibration, and the trial of the skill with two agents.

## New infra needed

- None. Tests of `scripts/` stay in `scripts/__tests__/*.test.mjs`, where this repository keeps them. They are part of `npm test`, although the `L1` path pattern names only `packages/`.
