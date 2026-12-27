# Design

## Context

See `proposal.md` for the motivation. Facts that shape the design:

- `npm test` replaces `HOME` for the tests (`package.json`, `test:parallel`), so a lock under `HOME` would not be shared.
- Node has no `flock`. A PID file needs stale-lock handling.
- `ci.yml` calls `test:parallel` directly on dedicated runners. `publish.yml` calls `pnpm test`, then `scripts/rerun-failed-tests.mjs`.
- `npm test` has two Vitest phases with separate reports: `test-results/vitest.json` (`vitest.config.ts`) and `test-results/vitest-real-process.json` (`packages/server/vitest.real-process.config.ts`). Both are written only when `CI` is set. In the second config `CI` also turns on one retry, so setting `CI` locally is not an option.
- Reports stay on disk between runs. A run that stops before Vitest starts leaves the old ones behind.
- `scripts/test-selection/verify-executed.mjs` reads the first report after the tests, so a rerun must not overwrite it.
- When the diff cannot be resolved, the selector still writes `enumerated: true` with an empty `changed` list; only `base: null` shows it (`scripts/select-affected-tests.mjs`, `main`).
- `ci-result` sees one result for the whole `unit` matrix, not one per shard (`scripts/test-selection/check-result.mjs`).
- `ci-affected-selection-contract.test.ts` requires every job to be in `ci-result` and forbids `continue-on-error` on a job. On a step it is allowed.
- A full `npm test` took about 13 minutes when last measured (archived change `speed-up-vitest-suite`). During this change it took about 30 minutes locally, because the real CodeQL test runs where CodeQL is installed.
- pi's bash tool aborts a command with `SIGKILL` on the shell's process group.

## Decisions

### 1. The slot is a loopback port, not a lock file

**Context.** One full run at a time, across worktrees, without a crashed run blocking everyone.

**Choice.** The runner listens on a fixed port on `127.0.0.1`, below the ephemeral ranges of macOS and Linux. The operating system frees it when the runner dies, even after `kill -9`, so there is no stale lock to clean up. A waiting run connects and reads one short JSON line (tool name, PID, test process group, worktree, start time). That line is untrusted: it is limited in size and time, checked, and only printed with control characters removed.

- Invalid reply: another program owns the port. Run without a slot and say so.
- Connection refused, reset or closed without data: the holder has just ended. Try to take the slot again.
- No reply within 5 s: try 3 times, because a real holder may be slow on a loaded machine. Then treat it as another program.
- Listening not allowed: run without a slot and say so.

The runner starts the command in its own process group. On `SIGINT` or `SIGTERM` it stops that group and any other process still descended from it (some server tests start detached children), waits up to 10 s, kills what is left, and only then frees the slot. Stopping only the shell would leave Vitest running.

An abort with `SIGKILL` hits the runner but no longer the tests. So the runner also starts a small watchdog process in a group of its own, connected by a pipe. When the runner dies for any reason, the pipe closes and the watchdog kills the tests at once, without a grace period. The slot is free slightly earlier, so a run that takes it first waits, for at most 10 s, until the previous holder's process group is gone. It only checks that group and never sends it a signal, because the holder line is untrusted.

A detached process whose parent has already ended can still escape, as it can today.

**Rejected.**
- PID lock file: needs liveness checks and handling of reused PIDs.
- `flock`/`lockf` commands: different on macOS and Linux.
- `runsema` and `psi-slot`: weeks old, 0 and 1 stars; `runsema` cannot measure pressure on macOS.

### 2. The gate delays a run, never blocks or resizes it

| Wait for | Condition | Limit | Then |
|---|---|---|---|
| Slot | another full run holds it | 60 min for the same holder, 3 h in total | run with a warning |
| Calm machine | CPU busy 80% or more over 3 s, or memory pressure too high (decision 3) | 3 min | run with a warning |

The limit restarts when the holder changes, so a queue keeps moving. A fixed limit from the start would make several waiting runs give up at the same moment and start together. 60 minutes for one holder is about twice a full run on this machine (see the results below), so that holder is probably stuck.

The slot is taken before the calm-machine wait, so two waiting runs do not start together when the machine calms down. A status line appears at once and every 30 s, so an agent does not think the command hangs. Swap use is not a signal: this machine had 94% of its swap in use while the kernel reported normal pressure.

The limits are environment variables. Under `CI` both waits are skipped.

A nested runner (`PI_TEST_RUNNER_ACTIVE` set by the outer one) only starts its command: no slot, no wait, no recording, no deleted reports. Otherwise it would wait for load that its own parent creates and overwrite the parent's files.

`npm run test:stress` takes the slot too, because it loads the machine on purpose. It skips the calm-machine wait. The rules for `CI`, `PI_TEST_GATE=off` and nested runs live in the shared slot module, so both scripts follow them; otherwise the tests of the stress script would wait for the `npm test` that runs them.

The `test` script calls `npm run test:suite --`. The trailing `--` is needed: without it, npm treats flags from `npm test -- <flags>` as its own.

### 3. What the load record contains

One sample every 2 s. A sample counts as overloaded when any limit is reached:

| Value | Where | Overloaded at |
|---|---|---|
| Memory pressure | macOS: `kern.memorystatus_vm_pressure_level` | level 2 (`warn`) or 4 |
| | Linux: `/proc/pressure/memory`, `some avg10` | 10% |
| CPU pressure | Linux: `/proc/pressure/cpu`, `some avg10` | 60% |
| CPU used outside the test run | macOS: `ps` | a quarter of the cores |
| How late the sample timer fired | everywhere | 500 ms |
| CPU busy % | everywhere | never on its own; shown only |

A missing value is stored as `null`, never as 0. The suite itself keeps the CPU busy, so high CPU use alone does not count. On Linux, CPU pressure can come from the suite itself; that is still useful in CI, where nothing else runs. The Linux limits are starting values: if a green CI shard has more than 10% overloaded samples, they are raised and the measured values recorded here.

After a failure, the runner compares samples with each failed file's time range in the JSON report, widened by one sample on each side. The result is "overloaded", "not overloaded" or "unknown". It is unknown when there is no sample, or when start and end are equal: Vitest writes the start of the whole run for a file that failed while loading.

The text says "the machine was overloaded while this file ran", not that load caused the failure.

The runner deletes both old reports and the error count (decision 4) before it starts, and turns the reports on through its own variable (`PI_TEST_REPORT`), which both Vitest configs read. The retry setting still depends on `CI` only. The console reporter stays the one Vitest picks by itself: in an agent session that is the short `agent` reporter, and replacing it would flood the agent's output.

### 4. Pull request rerun: excuse little, record everything (durable)

**Context.** The current spec forbids a rerun in `ci.yml` because it can hide bugs. The owner accepted that risk in exchange for fewer false red builds.

**Choice.** Extend `rerun-failed-tests.mjs`, which already does this for releases, with a pull request mode. It refuses, and the shard stays red, when:
- the event is not a pull request;
- the selection is missing, `enumerated` is false, or `base` is empty (the changed files are unknown);
- more than 3 files failed in the shard;
- a failed file is in `changed`;
- a failed file is in `env-gated.json`, or the pull request changes that list. A pytest or Blender wrapper that fails must fail its shard (`affected-test-selection`), and it could skip on the second run;
- the run had an error outside any test, or the count of such errors is missing or unreadable;
- the report is missing or lists no failed file.

The rerun covers whole files and writes its own report and error count; no file of the first run is overwritten. It runs in the same workflow step as the tests, so it keeps settings such as `RUN_SLOW_TESTS`. An exit code of 0 is not enough. All of this must hold:
- every requested file is in the rerun report with status `passed`;
- every test that ran at first, passed or failed, is there as passed. Tests are compared by full name and number, because names can repeat;
- at least one test passed per file. Vitest reports a file whose tests all skipped as `passed`, and a file that failed while loading lists no tests to compare;
- the rerun had no error outside a test.

So a test that skips or disappears on the rerun leaves the shard red.

**Record.** On pull requests, every unit shard that ran tests uploads `rerun-record-unit-<n>-attempt-<a>`, also when nothing failed. "Ran tests" follows `assigned.mjs`: when the selector could not list tests, all four shards run. The record holds the excused files with their first failure message, and the load record if there is one. Missing load data is stored as `null` and never fails anything.

Each shard uploads the record twice: marked `incomplete` before its tests start, and complete at the end. `ci-result` reads the newest attempt of each shard and fails on a missing, unreadable or incomplete record. So neither a lost upload nor an older attempt can pass for a clean shard, while a green shard that was not re-run keeps its valid record. The attempt number keeps the records of earlier attempts, for 90 days. Someone can still re-run a workflow by hand until it is green, as today, but the earlier failures stay on record. The other uploads in `ci.yml` get `overwrite: true`, as in `nightly-tests.yml`, so a second attempt does not fail on an artifact name that exists.

Four shards could each excuse 3 files, so `ci-result` adds them up and fails above 3.

Some tests start Vitest themselves. That inner run inherits the report settings, so the reporter below gives it a folder of its own. Otherwise, after a crash of the main run, a fixture's report could be judged instead.

Vitest's JSON report has no errors raised outside tests. A small reporter writes that count when the run ends; without it, a rerun could drop such an error. If Vitest crashes first, there is no count and no rerun.

**Adversarial review before coding** (task 3.1) found no flaw in the policy, but these details, all adopted: `CI` alone turns the reports on, so the rerun needs its own report folder (`PI_TEST_REPORT_DIR=test-results/rerun`); the final record upload needs `overwrite: true` and `always()`; `ci-result` downloads records on pull requests only, tolerates finding none, and keeps one folder per artifact so that attempts cannot overwrite each other; the changed-list rule for `env-gated.json`, the comparison by number and the one-passed-test rule above.

**Rejected.**
- Rerun only to label, build stays red: does not reduce false red builds. Offered to the owner, not chosen.
- Vitest `retry`: reruns in the same process, leaves little trace, and is forbidden by `parallel-test-execution`.
- Rerun on `develop` pushes: a red there should stay visible.

**Remaining risks.** Two kinds of real fault can be excused when they show up in an unchanged test: a race in production code that the pull request introduced, and a changed test that disturbs another one through shared files. The record makes both traceable, and the nightly runs the full suite.

### 5. Stress check

**Files.** Paths in `changed` that are also assigned to a unit shard. This leaves out deleted files, real-process, budget and packaging files, and tests that no Vitest project collects. Slow-tier and environment-gated files are left out and listed, also when named locally: `test:parallel` excludes the slow tier, and only the existing lanes may turn it on. If the changed files are unknown, the job warns and passes.

**Rounds.**
1. One round without load. A file that fails here fails the check. A file that runs no test, for example because a tool is missing, is left out and listed.
2. Up to 10 rounds under load, all files together, through `npm run test:parallel` so that `HOME` stays isolated. Each round has its own JSON report. Only the requested files count, because Vitest matches names by substring and may run a sibling too. A round also fails when its report is missing or unreadable, a requested file is missing from it, or an error was raised outside a test.
3. At 10 minutes everything stops, including the round in progress, which is not counted. The job limit is 25 minutes, so setup cannot turn this into a timeout.

The script takes the slot through the shared slot module, not through the runner, so its own load is not reported as a busy machine.

**Load.** CPU-bound processes (2 per core to start with) and one process that writes and syncs files. They stop when the script stops, on success, failure or signal.

**Result.**

| Outcome | Exit code |
|---|---|
| A round failed | 1, with "failed N of M rounds" per file |
| No failure, 3 or more rounds | 0 |
| No failure, fewer than 3 rounds | 0, with a warning that the files were not sufficiently tested |

**Job.** `stress` starts on every pull request and decides in its first step whether there is work, so it always writes a summary and always ends as success or failure. `ci-result` expects success on pull requests and a skip on other events; the event name is passed in. The job uploads its reports, like every job that runs Vitest. Until calibration passes, the script runs with `--report-only`, which prints failures as warnings and exits 0. This keeps the contract test's rules.

**Skip label.** The step reads the `stress:skip` label live from the API, with `contents: read` and `pull-requests: read` for this job. Both must be listed, because a job-level block replaces the workflow's permissions. Adding the label and re-running the job is therefore enough; no new push is needed. If the label cannot be read, the check runs.

**Calibration.** 30 stable test files must pass all rounds in 3 separate CI runs, and a fixture with a 500 ms wait limit must fail. If both cannot be met, the job stays report-only and the owner decides.

### 6. One skill for writing, short pointers elsewhere

`stable-tests` is separate from `systematic-debugging` (a failure that already exists) and `scenario-design` (what to test). Its rules come from causes seen in this repo:

| Cause | Rule |
|---|---|
| Fixed sleep or a number of event-loop turns | Wait for the outcome, with an explicit limit well below the test timeout |
| Proving that something did *not* happen after a sleep | Wait for a later event that must come after it, then check |
| Fake clock with real file I/O | Do not mix them without waiting for pending I/O |
| Child process exits before its output is flushed | Wait for `close`; flush before exit |
| "Ready" signalled before it is true | Signal after the state is reached |
| Temp folder deleted while writes are pending | Drain the writer first |
| Shared files or fixed ports between parallel tests | Own temp folder, port 0 |
| Speed or memory limit in a normal test | Non-blocking performance lane |
| Longer timeout, retry or skip as a "fix" | Not a fix; find the cause |

The skill stays generic, because the package is published for other projects. Commands for this repo (`test:stress`) live in the `implement` skill.

`scenario-design` treats speed checks as normal tests in several places, which change together: both "perf" rows in its generic table and in its example for this repo, the performance example in `references/test-plan-schema.md`, and the "receives 409 within 500ms" model example.

The list of levels stays as it is, because `plan-proposal` and the pipeline config accept only those. In this repo a speed check is an `L1` row that names a `*.budget.test.ts` file. The file name alone keeps it out of the blocking lanes, and it matches the `L1` path pattern. A project without such a lane gets a "New infra needed" entry.

## Seams under test

- `scripts/test-run.mjs` CLI (new): the behaviour users get. Catches wrong exit codes, waits and signals. Its tests clear `CI`, `PI_TEST_RUNNER_ACTIVE`, `PI_TEST_GATE` and `PI_TEST_REPORT` first, because the suite itself runs inside the runner. The tests of the slot and stress scripts do the same and use their own port. Misses real multi-day machine behaviour.
- `scripts/lib/machine-load.mjs` (new): pure parsing and the "overloaded" rule, using recorded outputs. Misses future OS format changes.
- `rerun-failed-tests.mjs` selection function and CLI: every refusal reason. Misses GitHub runner behaviour.
- Outside-error reporter (new): run by real Vitest on fixtures, because the hook depends on the Vitest version.
- The two Vitest configs: when reports, retry and the console reporter are on.
- `check-result.mjs` CLI: missing records, the total across shards, and the expected state of `stress` per event.
- `scripts/stress-tests.mjs` CLI (new): fixture tests, one stable and one fragile. Misses races that need a different kind of load.
- `ci.yml` contract tests: wiring. Miss actual execution, so one real pull request run is part of the tasks.
- Skill text tests in `eng-disciplines`: required rules and triggers. Miss whether an agent follows them, so one trial is part of the tasks.

## Risks / Trade-offs

- **Longer waits for agents.** Two full runs now go one after the other. Each runs faster alone, and the status line shows the reason.
- **Unfair queue.** Waiting runs poll, so the order is not guaranteed. The total limit prevents starvation, and with many runs waiting the last one may wait long.
- **The stress check may itself be flaky.** Hence the calibration, the report-only fallback and the label.
- **People may stop reading flaky warnings.** The limit of 3 per run keeps the pressure on, and the records show which tests to repair first.

## Results recorded during implementation

- **Queue of three worktrees, first attempt (task 2.12).** Both waiting runs named the holder at once and waited. The holder needed more than 36 minutes, with a CodeQL analysis and another suite running beside it, so with the original 30 minute limit both waiting runs gave up at the same moment and started together. The owner raised the limits to 60 minutes and 3 hours (2026-12-26).
- **Queue of three worktrees, second attempt (task 2.12).** The runs went one after the other and took 34, 45.5 and 42.5 minutes, with other work on the machine. The third waited 79 minutes in total, because its limit started again with the second holder, and then 3 minutes for memory pressure to fall.
- **Load limits in CI (task 1.19).** In 12 green shards of 3 runs (325 to 484 samples each), at most 0.2% of the samples counted as overloaded; the CPU pressure was 6 to 7% at the median, 10 to 17% at the 90th percentile and 62% at most. The Linux limits stay as they are.
- **Pull request rerun (task 3.17).** An unchanged test that failed once was excused in [#1434](https://github.com/BlackBeltTechnology/pi-agent-dashboard/pull/1434): green shard, warning, and a record with the first error message.
- **Stress calibration (tasks 4.15, 4.16).** Load: 2 CPU-bound processes per core plus one disk writer. In 3 CI runs on [#1433](https://github.com/BlackBeltTechnology/pi-agent-dashboard/pull/1433), 30 stable test files and the 14 of this change passed every completed round: 5, 8 and 5 rounds in 10 minutes. A test with a 500 ms wait limit, which passes when idle, failed 10 of 10 rounds on #1434. So the check blocks from the start.
- **Skill trial (task 5.7).** Two agents (`@fast`) wrote a test for the same background job. Without the skill, the "nothing happens" case slept 100 ms before its check. With the skill, it waited for a later marker job, and every wait had an explicit limit. Both files passed 10 of 10 rounds with 2 CPU-bound processes per core. So the trial shows the rule being followed, not a difference in failure rate. Both agents may also have seen a compressed snapshot of the parent session, so the comparison is not a clean experiment.
- **Full suite (tasks 1.18, 6.5).** All unit shards, the real-process phase and the OS pool passed in CI on [#1432](https://github.com/BlackBeltTechnology/pi-agent-dashboard/pull/1432). Locally no full run was green, on this branch or on `develop`: `pytest-quick-tier` needs the Python module `librosa`, and one to three load-sensitive tests failed in changing combinations; each of them passed 3 of 3 times alone. `role-bindings-watcher` (X8) failed in 3 of 5 local full runs on this branch and in 0 of 1 on `develop`; the cause is open. This change does not touch its files.
