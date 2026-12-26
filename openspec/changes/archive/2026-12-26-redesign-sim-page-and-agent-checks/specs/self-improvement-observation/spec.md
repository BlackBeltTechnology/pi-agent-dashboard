# self-improvement-observation Specification Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
