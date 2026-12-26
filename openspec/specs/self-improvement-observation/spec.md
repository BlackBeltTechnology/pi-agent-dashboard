# self-improvement-observation Specification

## Purpose
Turns the predictions stored with harness-edit attempts into observed outcomes, using later session evidence (failure recurrence, oracle command results) and manual review, without claiming causal proof.

## Requirements

### Requirement: Recurrence outcome

For each signature prediction, the system SHALL count sessions containing the signature among up to N sessions that ended before the attempt and the first N sessions that started after it, in the attempt's project, and SHALL store the counts. Sessions spanning the attempt SHALL be in neither window. A prediction SHALL stay pending until N later sessions exist or the attempt is 30 days old.

#### Scenario: Signature disappears

- **WHEN** the signature occurred in 3 of the 20 sessions before the attempt and in none of the 20 after
- **THEN** the outcome SHALL be `fixed` with source `recurrence`, before 3, after 0

#### Scenario: Signature drops by at least half

- **WHEN** the signature occurred in 10 of 20 sessions before and in 2 of 20 after
- **THEN** the outcome SHALL be `reduced`

#### Scenario: Signature persists

- **WHEN** the signature occurred in 4 of 20 sessions before and in 4 of 20 after
- **THEN** the outcome SHALL be `missed`

#### Scenario: Too little prior evidence

- **WHEN** the signature occurred in fewer than 2 sessions before the attempt
- **THEN** the outcome SHALL be `inconclusive` once evaluated

#### Scenario: Recording session is in neither window

- **WHEN** the session that recorded the attempt hits the signature after recording
- **THEN** that session SHALL count toward neither the before nor the after window

#### Scenario: Running session does not mature a window

- **WHEN** 20 sessions started after the attempt but one of them is still receiving entries
- **THEN** that session SHALL NOT count toward the after window

#### Scenario: Not enough later sessions yet

- **WHEN** fewer than N sessions have run since the attempt and it is younger than 30 days
- **THEN** the prediction SHALL remain pending

#### Scenario: Old attempt always resolves

- **WHEN** an attempt is 30 days old
- **THEN** each of its signature predictions SHALL have a non-pending outcome after the next observation run

### Requirement: Resolved automatic outcomes are stable

Once an automatic outcome is resolved, later observation runs SHALL NOT change it unless the user explicitly requests re-evaluation.

#### Scenario: Resumed session does not rewrite an outcome

- **WHEN** an outcome resolved as `fixed` and a session from its after window is later resumed and hits the signature
- **THEN** the outcome SHALL remain `fixed` until re-evaluation is requested

### Requirement: Observation performance

A first observation run over a corpus of about 6,100 session files SHALL finish within 15 minutes, and a run with at most 10 new or changed session files SHALL finish within 30 seconds, on the reference development machine.

#### Scenario: First full run

- **WHEN** observation runs with an empty signal cache over the local corpus
- **THEN** it SHALL finish within 15 minutes

#### Scenario: Incremental run

- **WHEN** observation runs after 10 new session files were added
- **THEN** it SHALL finish within 30 seconds

### Requirement: Failures count whether or not they were recovered

Failure signatures SHALL be derived from every failed tool result in a session, including failures that were never followed by a successful retry.

#### Scenario: Unrecovered failure counts

- **WHEN** a later session has a failing tool result with the predicted signature and no successful retry
- **THEN** that session SHALL count as containing the signature

### Requirement: Global-scope recurrence is limited to affected projects

For a global-scope attempt, recurrence SHALL be counted only in projects where the signature occurred in the before window, with counts summed over those projects.

#### Scenario: Unrelated project traffic is ignored

- **WHEN** project Q never showed the signature before the attempt and runs 50 sessions after it
- **THEN** project Q's sessions SHALL NOT count toward the attempt's outcome

### Requirement: Oracle outcome

For each oracle prediction, each later command in the attempt's project containing the oracle pattern, whose exit status reflects that pattern, and whose tool result carries an explicit `isError` flag, SHALL produce an outcome (`fixed` on success, `missed` on failure); the latest within 30 days is effective. A pattern with several commands joined by `&&` SHALL match the same commands in the same order, joined by `&&`. Environment assignments in the pattern SHALL be present in the command. A failure SHALL produce no outcome when another command follows with `&&`. A result without the flag has an unknown exit status and SHALL produce no outcome. No match by day 30 SHALL give `inconclusive`.

#### Scenario: Repo test idiom matches

- **WHEN** an attempt predicts oracle `npm test` and a later session runs `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` successfully
- **THEN** the outcome SHALL be `fixed`

#### Scenario: Check with two joined commands matches

- **WHEN** an attempt predicts oracle `npm run build && npm test` and a later session runs exactly that command successfully
- **THEN** the outcome SHALL be `fixed`

#### Scenario: Only part of a joined check is not a match

- **WHEN** an attempt predicts oracle `npm run build && npm test` and a later session runs only `npm test`
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Masked joined check is ignored

- **WHEN** an attempt predicts oracle `npm run build && npm test` and a later session runs `npm run build && npm test; echo done`
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Required environment is missing

- **WHEN** an attempt predicts oracle `RUN_E2E=1 npm test` and a later session runs `npm test`
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Failure of a following command

- **WHEN** an attempt predicts oracle `npm test` and a later session runs `npm test && npm run deploy`, which fails
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Masked exit status is ignored

- **WHEN** an attempt predicts oracle `npm test` and a later session runs `npm test || true`, `npm test; echo done` or `npm run build && npm test`
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Recording session's own test run counts

- **WHEN** the session that recorded an attempt predicting oracle `npm test` later runs `npm test` successfully
- **THEN** the outcome SHALL be `fixed`

#### Scenario: Run outside the repository is ignored

- **WHEN** a later session runs `cd /tmp && npm test`
- **THEN** that run SHALL NOT produce an outcome for the attempt

#### Scenario: Different command is not a match

- **WHEN** an attempt predicts oracle `npm test` and a later session runs `npm test:e2e`
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Pipe without pipefail is ignored

- **WHEN** a later session runs `npm test | tee log` without pipefail
- **THEN** that run SHALL NOT produce an outcome

#### Scenario: Latest run decides

- **WHEN** an attempt predicts oracle `kb dox lint`, a later run fails and a still later run succeeds within 30 days
- **THEN** the effective outcome SHALL be `fixed` with source `oracle`

#### Scenario: No run by day 30

- **WHEN** no matching command ran within 30 days of the attempt
- **THEN** the outcome SHALL be `inconclusive`

#### Scenario: Result without an error flag is unknown, not a success

- **WHEN** an attempt predicts oracle `npm test` and a later session runs `npm test` whose tool result carries no `isError` property
- **THEN** that run SHALL NOT produce an outcome
- **AND** with no other matching run by day 30 the outcome SHALL be `inconclusive`, never `fixed`

### Requirement: Automatic outcomes are machine-local

Recurrence and oracle outcomes SHALL be computed from the sessions on the machine that runs observation and SHALL NOT be written into records shared through version control. They SHALL be presented as local evidence.

#### Scenario: Observation leaves the repository clean

- **WHEN** observation resolves predictions of project-scope attempts
- **THEN** no file in the repository SHALL be created or modified

### Requirement: Manual outcome

A user SHALL be able to mark any prediction fixed, reduced, missed or inconclusive. Manual outcomes SHALL be stored with the scope's records (shared for project scope). The latest manual outcome SHALL take precedence over automatic ones, and both SHALL remain stored.

#### Scenario: Manual mark overrides recurrence

- **WHEN** recurrence marked a prediction `fixed` and the user marks it `missed`
- **THEN** the effective outcome SHALL be `missed`
- **AND** the recurrence outcome SHALL remain stored

### Requirement: Attempt lifecycle

An attempt SHALL be `reverted` once marked reverted, otherwise `observed` once every prediction has a non-pending outcome, otherwise `pending`. Prediction hit rate SHALL be fixed divided by fixed plus reduced plus missed, excluding reverted and backfilled attempts.

#### Scenario: All predictions resolved

- **WHEN** both predictions of a pending attempt receive outcomes
- **THEN** the attempt status SHALL become `observed`

### Requirement: Observation runs outside agent sessions

Observation SHALL NOT run inside pi agent sessions. It SHALL run as a dashboard background job, on demand from the dashboard, or from a command-line tool, and SHALL NOT re-read session files that are unchanged since they were last processed.

#### Scenario: Re-run skips processed sessions

- **WHEN** observation runs twice with no new or modified session files in between
- **THEN** the second run SHALL read no session file contents

#### Scenario: On-demand run

- **WHEN** a user triggers observation from the dashboard
- **THEN** observation SHALL run and report how many predictions changed state

#### Scenario: Dashboard stays responsive during a run

- **WHEN** a dashboard observation run is in progress
- **THEN** the dashboard health endpoint SHALL answer with p95 latency under 500 ms

#### Scenario: Command-line run without the dashboard

- **WHEN** the dashboard is not installed and the user runs the observation command
- **THEN** pending predictions SHALL be evaluated the same way

### Requirement: Check sessions are not evidence

A session started to check a prediction SHALL NOT produce an oracle outcome and SHALL NOT count in any recurrence window. A retry session SHALL count like any other session.

#### Scenario: Ignored suggestion changes nothing

- **WHEN** a check session runs the predicted command successfully, the user ignores its suggestion and observation runs
- **THEN** the prediction SHALL stay pending

#### Scenario: Failures in a check session do not count

- **WHEN** a check session hits the signature of another attempt's prediction
- **THEN** that session SHALL NOT count toward that attempt's windows

#### Scenario: Old check session

- **WHEN** observation evaluates a window that contains a check session from 120 days ago
- **THEN** that session SHALL NOT count
