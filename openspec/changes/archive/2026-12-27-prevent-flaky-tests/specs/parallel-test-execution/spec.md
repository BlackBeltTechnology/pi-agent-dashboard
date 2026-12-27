# Spec Delta

## MODIFIED Requirements

### Requirement: CI-only single retry for the real-process phase is reported, never silent
Under `CI`, the real-process project — and only that project — SHALL retry a failed test once. A test that passed on retry SHALL be distinguishable from a clean pass in the vitest JSON report uploaded by CI. Console output SHALL NOT be relied on for this: vitest's default reporter marks a retry only for tests it lists, so a retried PASS leaves no console trace. No other project SHALL configure retries. Outside `CI` the retry count SHALL be zero.

Separately, a failed scheduled `nightly-tests.yml` run SHALL have its failed jobs rerun once, as a whole job, as the `nightly-verification` capability defines. This is not a vitest retry and SHALL NOT add `retry` to any vitest config. `ci.yml` SHALL NOT rerun a failed job automatically. On pull requests only, a unit shard of `ci.yml` SHALL rerun its failed test files once, as "A pull request unit shard reruns failed files once, within limits" and "Limits of the pull request rerun" define.

#### Scenario: Retried test is attributable
- **WHEN** a real-process test fails once and passes on retry in CI
- **THEN** the job SHALL succeed
- **AND** the uploaded report SHALL list that test as passed while retaining the failed attempt's failure message, so the retry is distinguishable from a clean pass

#### Scenario: Locally there is no retry
- **WHEN** the same test fails on a developer machine
- **THEN** the run SHALL fail on the first failure

#### Scenario: A job rerun is not a vitest retry
- **WHEN** the nightly reruns a failed unit shard
- **THEN** no vitest config other than the real-process one SHALL set `retry`

#### Scenario: PR CI gets no rerun
- **WHEN** a unit shard is red after its file rerun was refused or failed
- **THEN** no job SHALL be rerun automatically, and `ci-result` SHALL fail

## ADDED Requirements

### Requirement: A pull request unit shard reruns failed files once, within limits
On a pull request, a `ci.yml` unit shard with failed test files SHALL rerun those whole files once, unless a rerun limit applies. It SHALL succeed only if every requested file passed, every test that ran at first passed, and no error was raised outside a test. A push to `develop` SHALL NOT cause a rerun.

#### Scenario: File fails twice
- **WHEN** a rerun file fails again
- **THEN** the shard SHALL fail

#### Scenario: Test disappears on the rerun
- **WHEN** a test that ran at first is skipped or missing in the rerun, and the rerun exits with code 0
- **THEN** the shard SHALL fail

#### Scenario: Push to develop
- **WHEN** a unit shard fails on a push to `develop`
- **THEN** no file SHALL be rerun

### Requirement: Limits of the pull request rerun
A shard SHALL rerun nothing and stay red when any of these applies:
- more than 3 files failed in the shard;
- a failed file was changed by the pull request, or the changed files are unknown;
- a failed file is on the environment-gated list;
- an error was raised outside a test, or the number of such errors is unknown;
- no failed file can be read from the report.

`ci-result` SHALL fail when more than 3 files were excused across all shards.

#### Scenario: Failed file was changed by the pull request
- **WHEN** one of the failed files was added or changed in the pull request
- **THEN** no file SHALL be rerun and the shard SHALL fail with that reason

#### Scenario: Base of the pull request cannot be resolved
- **WHEN** the selection lists tests but has no resolved base
- **THEN** no file SHALL be rerun and the shard SHALL fail

#### Scenario: Pytest wrapper fails
- **WHEN** a file on the environment-gated list fails
- **THEN** no file SHALL be rerun and the shard SHALL fail

#### Scenario: Limit per shard
- **WHEN** 3 files fail in a shard
- **THEN** they SHALL be rerun
- **AND** when 4 files fail, none SHALL be rerun

#### Scenario: Limit across shards
- **WHEN** two shards each excuse 2 files
- **THEN** both shards SHALL succeed and `ci-result` SHALL fail, naming all 4 files

#### Scenario: Error outside a test
- **WHEN** the run reports an unhandled error outside any test
- **THEN** no file SHALL be rerun and the shard SHALL fail

### Requirement: An excused failure stays visible
Every file excused by a rerun SHALL be shown as a warning and in the job summary, and stored for 90 days with its first failure message and load record. The first test report SHALL be kept unchanged. On a pull request, every unit shard that ran tests SHALL store a record, also when it excused nothing, and `ci-result` SHALL fail when one is missing, unreadable or incomplete. Records of earlier workflow attempts SHALL be kept. Missing load data SHALL NOT make a record unreadable.

#### Scenario: Flaky file passes on rerun
- **WHEN** one unchanged test file fails and passes on the rerun
- **THEN** the shard SHALL succeed with a warning that names the file
- **AND** the stored record SHALL contain the first failure message

#### Scenario: Record is unreadable
- **WHEN** the record of a shard that ran tests is missing, incomplete or cannot be read
- **THEN** `ci-result` SHALL fail and name the shard

#### Scenario: Workflow is re-run
- **WHEN** a shard excused a file in attempt 1 and runs clean in attempt 2
- **THEN** the record of attempt 1 SHALL still be available
- **AND** `ci-result` SHALL count the record of attempt 2 for that shard

#### Scenario: Record of a re-run is lost
- **GIVEN** a shard stored a complete record in attempt 1
- **WHEN** it runs again in attempt 2 and its final record is lost
- **THEN** `ci-result` SHALL fail and SHALL NOT use the record of attempt 1

#### Scenario: No load data
- **WHEN** a shard could not record machine load
- **THEN** its record SHALL say so and `ci-result` SHALL NOT fail because of it
