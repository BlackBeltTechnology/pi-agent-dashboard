# flaky-test-prevention Specification

## Purpose
Keeps test results independent of how busy the machine is: full local runs do not compete, failed runs show the machine load, and new flaky tests are found in the pull request that adds them.

## Requirements

### Requirement: One full local test run at a time per machine
Outside `CI`, `npm test` SHALL hold a machine-wide slot while it runs, shared by all worktrees and independent of `HOME`. A second run SHALL wait for the slot, up to configurable limits for the same holder (default 60 minutes) and in total (default 3 hours), then run anyway with a warning. The operating system SHALL free the slot when the holder dies. If the slot mechanism is unavailable, the run SHALL continue with a warning. `PI_TEST_GATE=off` SHALL disable the slot and the calm-machine wait.

#### Scenario: Two worktrees run the suite
- **GIVEN** `npm test` is running in one worktree
- **WHEN** `npm test` starts in another worktree
- **THEN** the second run SHALL print the holder's worktree and PID at once and wait
- **AND** it SHALL start its tests after the first run ends

#### Scenario: The holder is killed
- **WHEN** the process holding the slot is killed with `SIGKILL`
- **THEN** a waiting run SHALL get the slot without manual cleanup
- **AND** the tests of the killed run SHALL be ended, not left running, before the waiting run starts its own

#### Scenario: The wait limit is reached
- **WHEN** the slot is still held when the limit expires
- **THEN** the run SHALL start its tests and warn that another full run is active

#### Scenario: Several runs wait
- **GIVEN** three runs wait for the slot
- **WHEN** the holder ends and one of them takes the slot
- **THEN** the limit for the same holder SHALL start again for the other two

#### Scenario: Another program owns the port
- **WHEN** the port answers with something other than a valid holder line, or does not answer in 3 attempts
- **THEN** the run SHALL start without a slot and warn
- **AND** it SHALL NOT print the received bytes unfiltered

#### Scenario: The holder ends while being asked
- **WHEN** the holder ends after the port was found in use but before it answers
- **THEN** the second run SHALL try to take the slot again and SHALL NOT run without one

#### Scenario: Nested run
- **WHEN** a command started by `npm test` calls `npm test` again
- **THEN** the inner run SHALL NOT wait for the slot or for a calm machine
- **AND** it SHALL NOT delete or overwrite the reports and load record of the outer run

#### Scenario: Slow holder
- **WHEN** the holder needs longer than one attempt to answer, but answers a later one
- **THEN** the second run SHALL wait for the slot

### Requirement: A busy machine delays a local run for a limited time
Outside `CI`, a full run SHALL measure CPU use and memory pressure before it starts tests. While the machine is busy it SHALL wait up to a configurable limit (default 3 minutes), then run with a warning. The measurement SHALL NOT change the number of workers.

#### Scenario: The machine calms down
- **WHEN** the CPU is above the limit at first and falls below it before the wait expires
- **THEN** the tests SHALL start without a warning about load

#### Scenario: The machine stays busy
- **WHEN** the machine is still busy when the wait expires
- **THEN** the tests SHALL start and the output SHALL name the measured value that was too high

#### Scenario: A value cannot be measured
- **WHEN** memory pressure cannot be read on this system
- **THEN** the run SHALL NOT wait for it and SHALL record the value as unknown

#### Scenario: CI does not wait
- **WHEN** `CI` is set
- **THEN** the run SHALL neither take the slot nor wait for a calm machine

### Requirement: The runner preserves the command's behaviour
The runner SHALL return the exit code of the command it wraps, pass on extra arguments, and forward `SIGINT` and `SIGTERM`. A failure in gating or recording SHALL NOT change the result of the tests.

#### Scenario: Tests fail
- **WHEN** the wrapped command exits with code 1
- **THEN** the runner SHALL exit with code 1, whatever load was recorded

#### Scenario: The run is interrupted
- **WHEN** the runner receives `SIGTERM`
- **THEN** the wrapped command and all processes still descended from it, detached ones included, SHALL end before the slot is freed
- **AND** the runner SHALL exit with a non-zero code

#### Scenario: Extra arguments
- **WHEN** `npm test` is called with extra arguments or flags
- **THEN** the wrapped command SHALL receive them unchanged

#### Scenario: The record cannot be written
- **WHEN** the load record file cannot be written
- **THEN** the runner SHALL warn and still exit with the code of the command

### Requirement: A failed run shows the machine load
The runner SHALL sample machine load during the tests, locally and in the unit shards of `ci.yml`, and write it to `test-results/host-load.json`. When tests fail, it SHALL state for each failed file of either test phase whether the machine was overloaded while that file ran, was not, or that this is unknown. It SHALL NOT state that load caused the failure, and SHALL NOT use a report from an earlier run.

#### Scenario: Overloaded during a failure
- **WHEN** a test file fails and overloaded samples fall between its start and end
- **THEN** the output SHALL name the file, the time range and the value that was too high

#### Scenario: Calm during a failure
- **WHEN** a test file fails and no overloaded sample falls in its time range
- **THEN** the output SHALL say that the machine was not overloaded while the file ran

#### Scenario: High CPU from the suite alone
- **WHEN** CPU use is high but every other recorded value is within its limit
- **THEN** the sample SHALL NOT count as overloaded

#### Scenario: Time range unknown
- **WHEN** a file fails while loading and the report gives no usable time range for it
- **THEN** the output SHALL say that the load during that file is unknown

#### Scenario: Run stops before the tests start
- **GIVEN** reports from an earlier failed run exist
- **WHEN** `npm test` stops in a check before Vitest starts
- **THEN** the output SHALL name no failed test file from the earlier run

#### Scenario: Real-process test fails locally
- **WHEN** a test of the real-process phase fails in a local `npm test`
- **THEN** the output SHALL state the load for that file and the test SHALL NOT have been retried

#### Scenario: CI keeps the record
- **WHEN** a unit shard of `ci.yml` ends, green or red
- **THEN** its load record SHALL be uploaded as an artifact
- **AND** a missing load record SHALL NOT change the result of the shard

### Requirement: Changed unit tests run repeatedly under load
On a pull request, `ci.yml` SHALL run each added or changed unit test file up to 10 times under artificial CPU and disk load, and SHALL stop all rounds after 10 minutes. A failed round SHALL fail the check and report failed and completed rounds per file. The same check SHALL be available locally for named files and SHALL hold the machine-wide slot there. Until its load level has passed calibration, the check SHALL report failures as warnings only.

#### Scenario: A new fragile test
- **WHEN** a pull request adds a test that fails in 2 of 10 rounds under load
- **THEN** the check SHALL fail and report 2 failed rounds of 10 for that file

#### Scenario: No unit test file changed
- **WHEN** a pull request changes no unit test file, or only deletes some
- **THEN** the check SHALL succeed without running tests

#### Scenario: A round without a usable report
- **WHEN** Vitest crashes in a round, or an error is raised outside a test
- **THEN** that round SHALL count as failed

#### Scenario: Too few rounds
- **WHEN** the time limit allows fewer than 3 completed rounds and none failed
- **THEN** the check SHALL succeed with a warning that the files were not sufficiently tested

#### Scenario: Round in progress at the time limit
- **WHEN** the time limit is reached during a round
- **THEN** that round SHALL be stopped and SHALL count neither as passed nor as failed

#### Scenario: Sibling with a similar name
- **WHEN** an unchanged file runs only because its name contains the name of a changed file
- **THEN** its result SHALL NOT affect the check

#### Scenario: Load does not outlive the check
- **WHEN** the check ends by success, failure or `SIGTERM`
- **THEN** no load process SHALL keep running

### Requirement: The stress check names what it did not test
The check SHALL first run the files once without load. A file that fails there SHALL fail the check; a file that runs no test there SHALL be left out. Files left out for any reason, unknown changed files and a skip by label SHALL be shown in the job summary with the reason.

#### Scenario: Test needs a tool that is missing
- **WHEN** all tests of a changed file skip in the round without load
- **THEN** the check SHALL list the file as not tested and SHALL NOT count it as passed

#### Scenario: Test fails without load
- **WHEN** a changed file fails in the round without load
- **THEN** the check SHALL fail naming the file

#### Scenario: Changed files are unknown
- **WHEN** the base of the pull request cannot be resolved
- **THEN** the check SHALL succeed with a warning that no file was tested

#### Scenario: Skipped by label
- **WHEN** the `stress:skip` label is added after a failed check and the job is re-run without a new push
- **THEN** the check SHALL succeed without running tests and the job summary SHALL say that it was skipped by label
