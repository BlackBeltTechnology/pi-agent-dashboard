# Tasks

Tests come first in each group: write them, see them fail for the stated reason, then implement. Groups 1 and 5 can ship alone; 2 and 3 need group 1; 4 needs groups 2 and 3.

Every test that starts the runner or the stress script clears `CI` and the `PI_TEST_*` variables, uses its own port, and waits for events instead of fixed times.

## 1. Load record

Blocked by: none

Seams: `machine-load.mjs`, the `test-run.mjs` CLI, the Vitest configs and the workflow contract tests.

- [ ] 1.1 Add to `scripts/__tests__/machine-load.test.mjs` · input: Linux memory pressure 9.9, 10, 10.1; CPU pressure 59.9, 60, 60.1; macOS level 1, 2, 4 · trigger: the overload rule runs · observable: overloaded: no, yes, yes for each of the three series. Exemplar: `scripts/__tests__/slow-tier-args.test.mjs`. (test-plan #E1)
- [ ] 1.2 Add to `scripts/__tests__/machine-load.test.mjs` · input: timer 499, 500, 501 ms late; on 18 cores, 4.4, 4.5, 4.6 cores used outside the run · trigger: the overload rule runs · observable: overloaded: no, yes, yes for both series. Exemplar: `scripts/__tests__/slow-tier-args.test.mjs`. (test-plan #E2)
- [ ] 1.3 Add to `scripts/__tests__/machine-load.test.mjs` · input: CPU 100% busy, every other value within its limit · trigger: the overload rule runs · observable: not overloaded. Exemplar: `scripts/__tests__/slow-tier-args.test.mjs`. (test-plan #E3)
- [ ] 1.4 Add to `scripts/__tests__/machine-load.test.mjs` · input: recorded `sysctl`, `ps` and `/proc/pressure` output that is valid, empty, malformed or missing · trigger: the parsers run · observable: valid output gives the literal recorded numbers; the rest gives `null`, never 0. Exemplar: `scripts/__tests__/slow-tier-args.test.mjs`. (test-plan #E4)
- [ ] 1.5 Add to `scripts/__tests__/test-run.test.mjs` · input: failed file from 10 s to 14 s; one overloaded sample at 7.9, 8, 16 or 16.1 s; also a file whose start equals its end · trigger: the command fails · observable: "not overloaded", "overloaded", "overloaded", "not overloaded"; "unknown" for the last file. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E5)
- [ ] 1.6 Add to `scripts/__tests__/test-run.test.mjs` · input: main report without failures, real-process report with one failed file · trigger: the command fails · observable: the load line names that real-process file. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E6)
- [ ] 1.7 Add to `scripts/__tests__/test-run.test.mjs` · input: fixture command that exits with 0, 1 or 7 and prints its arguments; arguments `a b` and `--flag=x` · trigger: the runner wraps it · observable: same exit code; arguments printed unchanged and in order. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E7)
- [ ] 1.8 Add to `scripts/__tests__/test-report-switch.test.mjs` · input: both Vitest configs with `PI_TEST_REPORT` and `CI` each set and unset, in and out of an agent session · trigger: the configs load · observable: report written when either is set; retry is 1 only with `CI`; without `CI` the console reporter is the one Vitest picks itself. Exemplar: `scripts/__tests__/coverage-config.test.mjs`. (test-plan #E8)
- [ ] 1.9 Extend `packages/shared/src/__tests__/publish-workflow-contract.test.ts` · input: `package.json` with `test` calling the runner · trigger: the contract test follows `pnpm test` · observable: it still finds both boundary checks, `test:parallel` and `test:real-process`; a budget variable on any of them still fails. (test-plan #E9)
- [ ] 1.10 Extend `packages/shared/src/__tests__/ci-vitest-report-artifact.test.ts` · input: `ci.yml` · trigger: the contract test reads it · observable: unit shards use the runner; the load upload runs on success and failure, has the attempt number in its name and `continue-on-error`; every other upload has `overwrite: true`. (test-plan #E10)
- [ ] 1.11 Add to `scripts/__tests__/test-run.test.mjs` · input: command with a child and a detached grandchild, both ignoring `SIGTERM` · trigger: the runner gets `SIGTERM`, then in a second case `SIGINT` · observable: both processes are gone before the runner exits; exit code is not 0. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X1)
- [ ] 1.12 Add to `scripts/__tests__/test-run.test.mjs` · input: same command tree · trigger: `SIGKILL` to the runner's process group · observable: polling finds the child and the grandchild gone. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X2)
- [ ] 1.13 Add to `scripts/__tests__/test-run.test.mjs` · input: `test-results` is not writable; command exits with 0 or 1 · trigger: the run ends · observable: a warning, and exit code 0 or 1 as given by the command. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X3)
- [ ] 1.14 Add to `scripts/__tests__/test-run.test.mjs` · input: both reports of an earlier failed run on disk; command exits with 1 without writing any · trigger: the run ends · observable: no file name from the earlier reports in the output. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X4)
- [ ] 1.15 Add to `scripts/__tests__/test-run.test.mjs` · input: the wrapped command starts the runner again · trigger: both end · observable: report and load record of the outer run have the outer content; the inner run printed no wait line. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X5)
- [ ] 1.16 Implement `scripts/lib/machine-load.mjs`: parsers, sampler and overload rule. Verify E1 to E4 pass on macOS and in Linux CI.
- [ ] 1.17 Implement `scripts/test-run.mjs` with its watchdog, the recording and the comparison with failed files; no gate yet. Verify E5 to E7 and X1 to X5 pass.
- [ ] 1.18 Move today's `test` command to `test:suite`, make `test` call the runner with a trailing `--`, and let both Vitest configs read `PI_TEST_REPORT`. Verify E8 and E9 pass, and that `npm test` and `pnpm test` give the same result as before.
- [ ] 1.19 Run the `ci.yml` unit shards through the runner, upload the load record and set `overwrite: true` on the other uploads. Verify E10 passes and the artifact exists in a real run. If more than 10% of samples in a green shard count as overloaded, raise the Linux limits and record the values in `design.md`.

## 2. Local gate

Blocked by: 1

Seam: the `test-run.mjs` CLI.

- [ ] 2.1 Add to `scripts/__tests__/test-gate.test.mjs` · input: run A holds the slot from another worktree · trigger: run B starts · observable: B prints A's worktree and PID, and B's command starts after A's command has ended (order from a shared log file). Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E11)
- [ ] 2.2 Add to `scripts/__tests__/test-gate.test.mjs` · input: limits shortened by variables; one holder that never ends · trigger: the limit for the same holder expires; in a second case the total limit · observable: B runs its command and warns that another full run is active. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E12)
- [ ] 2.3 Add to `scripts/__tests__/test-gate.test.mjs` · input: injected clock; holder changes just before the limit for the same holder · trigger: the original limit passes · observable: the waiting run is still waiting. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E13)
- [ ] 2.4 Add to `scripts/__tests__/test-gate.test.mjs` · input: slot held and machine busy; `CI`, `PI_TEST_GATE=off`, nested, or none set · trigger: the run starts · observable: no wait in the first three cases; a wait in the last. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E14)
- [ ] 2.5 Add to `scripts/__tests__/test-gate.test.mjs` · input: injected CPU use 79.9, 80 and 80.1%; busy then calm; always busy; memory pressure unknown · trigger: the calm-machine wait runs · observable: no wait, wait, wait; no warning after calming down; a warning naming the value when always busy; no wait for an unknown value; `PI_VITEST_MAX_WORKERS` unchanged in the command. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E15)
- [ ] 2.6 Add to `scripts/__tests__/test-gate.test.mjs` · input: port answers with HTTP, 1 MB of data, terminal control characters, or nothing · trigger: the run starts · observable: the command runs without a slot after a warning; the output holds no control characters from the reply. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X6)
- [ ] 2.7 Add to `scripts/__tests__/test-gate.test.mjs` · input: holder answers only the second attempt · trigger: a second run starts · observable: it waits for the slot. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X7)
- [ ] 2.8 Add to `scripts/__tests__/test-gate.test.mjs` · input: holder closes the connection without data and exits · trigger: a second run asks it · observable: the second run holds the slot; a third run is told the PID of the second. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X8)
- [ ] 2.9 Add to `scripts/__tests__/test-gate.test.mjs` · input: holder whose tests ignore `SIGTERM`; a waiting run · trigger: `SIGKILL` to the holder · observable: the waiting run's command starts only after the old tests are gone (order from a shared log file). Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X9)
- [ ] 2.10 Implement the shared slot module with the validated holder line, the limits and a status line every 30 s. Verify E11 to E14 and X6 to X9 pass.
- [ ] 2.11 Implement the calm-machine wait. Verify E15 passes.
- [ ] 2.12 Start `npm test` in three worktrees at once. Verify they run one after the other and that each waiting run names the holder. Record the durations in the change.

## 3. Pull request rerun

Blocked by: 1

Seams: the `rerun-failed-tests.mjs` CLI, the `check-result.mjs` CLI, the outside-error reporter and the workflow contract tests.

- [ ] 3.1 Run `doubt-driven-review` on design decision 4 before writing code. Verify every finding is resolved or recorded in `design.md`.
- [ ] 3.2 Extend `scripts/__tests__/rerun-failed-tests.test.mjs` · input: 0, 1, 3 and 4 unchanged failed files that pass on rerun · trigger: pull request mode runs · observable: 0: refused, 1 and 3: exit code 0, 4: exit code 1 without a rerun. (test-plan #E16)
- [ ] 3.3 Extend `scripts/__tests__/rerun-failed-tests.test.mjs` · input: one failed file that is changed; is environment-gated; `base: null` with `enumerated: true`; `enumerated: false`; no selection; a push event · trigger: pull request mode runs · observable: each: no rerun, exit code 1, the reason is named. (test-plan #E17)
- [ ] 3.4 Extend `scripts/__tests__/rerun-failed-tests.test.mjs` · input: one unchanged file that fails once and passes on rerun · trigger: pull request mode runs · observable: exit code 0; a warning and the job summary name the file; the record holds the first failure message; the first report is byte-identical. (test-plan #E18)
- [ ] 3.5 Extend `scripts/__tests__/rerun-failed-tests.test.mjs` · input: failed slow-tier file with `RUN_SLOW_TESTS=1` · trigger: the rerun starts · observable: the file is in the rerun report with status `passed`. (test-plan #E19)
- [ ] 3.6 Add to `scripts/__tests__/check-result-records.test.mjs` · input: records with 3 excused files in total, then 2 + 2 · trigger: `check-result.mjs` runs on a pull request · observable: exit code 0; then exit code 1 naming all 4 files. Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. (test-plan #E20)
- [ ] 3.7 Add to `scripts/__tests__/check-result-records.test.mjs` · input: empty shard without a record; `enumerated: false` with 3 of 4 records; push event without records · trigger: `check-result.mjs` runs · observable: passes; fails naming the missing shard; passes. Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. (test-plan #E21)
- [ ] 3.8 Extend `packages/shared/src/__tests__/ci-affected-selection-contract.test.ts` · input: `ci.yml` · trigger: the contract test reads it · observable: the rerun is in the same step as the tests and only on pull requests; an incomplete record is uploaded before the tests and the final one always after; both keep 90 days and carry the attempt number. (test-plan #E22)
- [ ] 3.9 Extend `scripts/__tests__/rerun-failed-tests.test.mjs` · input: count of outside errors is 1, missing, or malformed · trigger: pull request mode runs · observable: no rerun, exit code 1. (test-plan #X10)
- [ ] 3.10 Extend `scripts/__tests__/rerun-failed-tests.test.mjs` · input: on rerun: the test fails again; a test that passed at first is skipped; the failed test is missing; the file is missing; an outside error occurs · trigger: the rerun ends · observable: each: exit code 1, no file excused. (test-plan #X11)
- [ ] 3.11 Add to `scripts/__tests__/vitest-outside-errors.test.mjs` · input: fixture with one unhandled rejection; fixture whose Vitest process is killed · trigger: Vitest runs with the reporter · observable: count 1; no count file. Exemplar: `scripts/__tests__/coverage-config.test.mjs`. (test-plan #X12)
- [ ] 3.12 Add to `scripts/__tests__/check-result-records.test.mjs` · input: record missing, malformed or incomplete; attempt 1 complete with attempt 2 incomplete; complete record with load `null` · trigger: `check-result.mjs` runs on a pull request · observable: fails naming the shard in the first four cases; passes in the last. Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. (test-plan #X13)
- [ ] 3.13 Implement the reporter that counts errors raised outside tests, with a configurable output path. Check its hook against the installed Vitest version. Verify X12 passes.
- [ ] 3.14 Implement the pull request mode of `rerun-failed-tests.mjs` and the records. Verify E16 to E19, X10 and X11 pass, and that the existing release-mode tests still pass.
- [ ] 3.15 Extend `check-result.mjs` with the records and the total. Verify E20, E21 and X13 pass.
- [ ] 3.16 Wire the rerun and the records into `ci.yml`. Verify E22 passes and that `verify-executed.mjs` still reads the first report.
- [ ] 3.17 On a throwaway pull request, add an unchanged-file failure that passes on rerun, then a changed-file failure. Verify the first is green with a warning and the second is red. Remove the failures.

## 4. Stress check

Blocked by: 2, 3

Seams: the `stress-tests.mjs` CLI, the `check-result.mjs` CLI and the workflow contract tests.

- [ ] 4.1 Add to `scripts/__tests__/stress-tests.test.mjs` · input: stub test runner; 2 of 10 rounds fail; or no failure with 2 and with 3 completed rounds · trigger: the check ends · observable: exit code 1 with "2 of 10"; exit code 0 with a warning; exit code 0 without one. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E23)
- [ ] 4.2 Add to `scripts/__tests__/stress-tests.test.mjs` · input: changed `a.test.ts` passes, unchanged `a.test.tsx` fails · trigger: the check ends · observable: exit code 0. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E24)
- [ ] 4.3 Add to `scripts/__tests__/stress-tests.test.mjs` · input: changed list with a deleted, an uncollected, a real-process, a budget, a slow-tier, an environment-gated and a normal unit test file · trigger: files are chosen · observable: only the normal file runs; slow-tier and environment-gated files are listed with a reason. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E25)
- [ ] 4.4 Add to `scripts/__tests__/stress-tests.test.mjs` · input: `base: null`; label present; label cannot be read · trigger: the check runs · observable: success with a warning; success with "skipped by label"; the rounds run. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E26)
- [ ] 4.5 Add to `scripts/__tests__/stress-tests.test.mjs` · input: a failed round with and without `--report-only` · trigger: the check ends · observable: exit code 0 with a warning; exit code 1. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E27)
- [ ] 4.6 Add to `scripts/__tests__/stress-tests.test.mjs` · input: local stress run holds the slot · trigger: a gated run starts · observable: the gated run names the stress run and waits; with `PI_TEST_RUNNER_ACTIVE` the stress run itself does not wait. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #E28)
- [ ] 4.7 Add to `scripts/__tests__/check-result-records.test.mjs` · input: stress result success, failure, cancelled or skipped, on a pull request and on a push · trigger: `check-result.mjs` runs · observable: on a pull request only success passes; on a push skipped passes. Exemplar: `scripts/__tests__/select-affected-tests-cli.test.mjs`. (test-plan #E29)
- [ ] 4.8 Extend `packages/shared/src/__tests__/ci-affected-selection-contract.test.ts` · input: `ci.yml` · trigger: the contract test reads it · observable: `stress` runs only on pull requests, is in `ci-result`, has a 25 minute limit, both read permissions, no `continue-on-error`, and uploads its Vitest reports. (test-plan #E30)
- [ ] 4.9 Add to `scripts/__tests__/stress-tests.test.mjs` · input: shortened time limit; round 4 never ends · trigger: the limit is reached · observable: round 4 is stopped and not counted; exit code 0 with 3 rounds. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X14)
- [ ] 4.10 Add to `scripts/__tests__/stress-tests.test.mjs` · input: one file fails, or all its tests skip, in the round without load · trigger: the check runs · observable: exit code 1 naming the file; or listed as not tested. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X15)
- [ ] 4.11 Add to `scripts/__tests__/stress-tests.test.mjs` · input: in one round the report is missing, malformed, lacks a requested file, or an outside error occurs · trigger: the check ends · observable: that round counts as failed; exit code 1. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X16)
- [ ] 4.12 Add to `scripts/__tests__/stress-tests.test.mjs` · input: load processes running · trigger: the check succeeds, fails, or gets `SIGTERM` · observable: polling finds every load process gone in all three cases. Exemplar: `scripts/__tests__/rerun-failed-tests.test.mjs`. (test-plan #X17)
- [ ] 4.13 Implement `scripts/stress-tests.mjs` and `npm run test:stress -- <files>`. Verify E23 to E28 and X14 to X17 pass.
- [ ] 4.14 Add the `stress` job to `ci.yml` with `--report-only`, and extend `check-result.mjs` for it. Verify E29 and E30 pass.
- [ ] 4.15 Calibrate in CI: 30 stable test files pass all rounds in 3 runs, and a fixture with a 500 ms wait limit fails. Record the load level and results in `design.md`.
- [ ] 4.16 If calibration passes, remove `--report-only`; otherwise keep it and ask the owner. Verify on a throwaway pull request that a fragile test makes the check red, and that adding `stress:skip` and re-running the job makes it green.

## 5. Skills

Blocked by: none

Seam: the skill text and package tests in `eng-disciplines`.

- [ ] 5.1 Extend `packages/eng-disciplines/src/__tests__/package-wiring.test.ts` · input: package manifest and packed file list · trigger: the wiring test runs · observable: `stable-tests` is registered and its `SKILL.md` is packed. (test-plan #E31)
- [ ] 5.2 Extend `packages/eng-disciplines/src/__tests__/discipline-skill-text.test.ts` · input: text of `stable-tests` · trigger: the text test runs · observable: triggers for waits, timers, processes, files and ports; the 8 causes each with a wrong and a right example; "not a fix" rule; checklist with repeated runs under load; pointer to `systematic-debugging`; no path or command of this repository. (test-plan #E32)
- [ ] 5.3 Extend `packages/eng-disciplines/src/__tests__/discipline-skill-text.test.ts` · input: text of `scenario-design` and its schema · trigger: the text test runs · observable: no speed or load row routed to a blocking level; the example for this repository names `*.budget.test.ts`; "within 500ms" is gone. (test-plan #E33)
- [ ] 5.4 Extend `packages/eng-disciplines/src/__tests__/discipline-skill-text.test.ts` · input: text of `scenario-design` · trigger: the text test runs · observable: rules for the awaited signal and for the later event after which an absence is checked. (test-plan #E34)
- [ ] 5.5 Write `packages/eng-disciplines/.pi/skills/stable-tests/SKILL.md`, register it in `package.json`, and add it to the package `README.md` and `AGENTS.md`. That `AGENTS.md` is 94 bytes below its size limit: shorten existing rows, and do not split the file, because `scenario-design` must not get sidecar files. Verify E31 and E32 and the skill description checks pass.
- [ ] 5.6 Update `scenario-design` and `references/test-plan-schema.md` as listed in design decision 6. Verify E33 and E34 pass.
- [ ] 5.7 Give two fresh agents the same task, a test for a background job, one with and one without the skill. Verify that the test written with the skill uses no fixed sleep and passes 10 rounds under load (`test:stress`, or a manual load loop before group 4 is done); improve the skill if not.

## 6. Instructions and documentation

Blocked by: 1, 2, 3, 4, 5

Seam: the instruction files themselves.

- [ ] 6.1 Add to `scripts/__tests__/stable-tests-pointers.test.mjs` · input: root `AGENTS.md` and the `implement` skill · trigger: the test reads them · observable: both name `stable-tests`; the `implement` skill names `npm run test:stress`. Exemplar: `scripts/__tests__/repo-hygiene.test.mjs`. (test-plan #E35)
- [ ] 6.2 Add `stable-tests` to the root `AGENTS.md` checkpoint table and to the `implement` skill, together with `test:stress`, the gate and `PI_TEST_GATE`. Verify E35 and `node scripts/dox-byte-gate.mjs` pass.
- [ ] 6.3 Update the `ci-troubleshoot` skill: rerun records, load records and the stress job. Verify that its artifact names match `ci.yml`.
- [ ] 6.4 Have DocScribe update `docs/ci.md` and `docs/faq.md`, and record durable design decision 4 there. Verify with `kb_search` that "npm test waits" and "flaky warning on a pull request" find the new text.
- [ ] 6.5 Run the full suite and `openspec validate prevent-flaky-tests --strict`. Verify both pass.

## Workflow follow-up

- After merge, propose the fixed-wait guard for server and plugin tests as its own change.
- After 30 days, review the rerun records and repair the most frequent tests first.
