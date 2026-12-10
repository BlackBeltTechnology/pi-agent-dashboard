## ADDED Requirements

### Requirement: A steered background agent's next run revives its row

When a `subagent_started` arrives for a row that is `completed` or `failed`, and its `details.slotGrantedAt` is later than the row's stored `slotGrantedAt`, the client SHALL treat the frame as a new run. The row SHALL return to `running`, reset its start time, and drop the previous run's result. A `subagent_started` whose `slotGrantedAt` is not later SHALL NOT change a terminal row.

#### Scenario: Steered agent runs again
- **GIVEN** background agent A completed run 1 with `slotGrantedAt` 100 and the result "run 1"
- **WHEN** `subagent_started` for A arrives with `slotGrantedAt` 300
- **THEN** A's row SHALL show running and no result
- **WHEN** `subagent_completed` for A with the result "run 2" arrives
- **THEN** A's row SHALL show completed with the result "run 2"

#### Scenario: Late frame of the finished run
- **GIVEN** A completed a run with `slotGrantedAt` 100
- **WHEN** a `subagent_started` for A with `slotGrantedAt` 100 arrives
- **THEN** A's row SHALL stay completed

### Requirement: An end of an earlier run does not end the next run

When a real (not healed) `subagent_completed` or `subagent_failed` arrives for a `created` or `running` row, and its `details.slotGrantedAt` is earlier than the row's, the client SHALL ignore it. A `subagent_started` whose `slotGrantedAt` is earlier than the row's SHALL NOT change the row either.

#### Scenario: Deferred end arrives after the next run started
- **GIVEN** A runs run 2 with `slotGrantedAt` 300
- **WHEN** a deferred `subagent_completed` for A with `slotGrantedAt` 100 arrives
- **THEN** A's row SHALL stay running

#### Scenario: Head replayed after a carried restart
- **GIVEN** a reload carried run 2's `subagent_started` (`slotGrantedAt` 300) before the head
- **WHEN** the head replays run 1's `subagent_started` (`slotGrantedAt` 100) and `subagent_completed`
- **THEN** A's row SHALL stay running with `slotGrantedAt` 300
