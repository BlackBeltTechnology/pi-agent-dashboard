# subagent-run-lifecycle Specification

## Purpose
TBD - created by archiving change background-subagent-ux. Update Purpose after archive.

## Requirements

### Requirement: The bridge forwards questions and answers as ordered streams

The subagents plugin bridge SHALL forward the producer channels `subagents:question` and `subagents:answer` as `subagent_question` and `subagent_answer`, using `stream` delivery keyed by `agentId`, so neither frame is collapsed. It SHALL NOT forward `subagents:idle`, `subagents:disposed`, `subagents:steer`, `subagents:mail` or `subagents:wait` as session frames.

#### Scenario: Quick question and answer both arrive
- **GIVEN** the socket is constrained
- **WHEN** the producer emits a question and then its answer for agent `a1`
- **THEN** the session SHALL receive both frames, in that order

### Requirement: Background rows show when an agent asks

The client SHALL apply `subagent_question` and `subagent_answer` to the row whose key is the frame's `agentId`, and SHALL keep the frame's `id` (the producer's `bg-` id) on that row as its background id. A question SHALL mark a live row as asking, with the question id; a question that arrives for a row that is already terminal SHALL NOT mark it. An answer SHALL clear the asking mark. Any terminal outcome or heal SHALL also clear it.

#### Scenario: Agent asks and is answered
- **GIVEN** background agent A is running
- **WHEN** `subagent_question {id: "bg-9f01de", agentId: A, question_id: "q3"}` arrives
- **THEN** A's row SHALL show the asking state and carry background id `bg-9f01de`
- **WHEN** `subagent_answer` for A arrives
- **THEN** A's row SHALL show running

#### Scenario: Question cleared by completion
- **GIVEN** A is asking
- **WHEN** `subagent_completed` for A arrives
- **THEN** A's row SHALL show finished, not asking

#### Scenario: Late question after completion
- **GIVEN** A is `completed`
- **WHEN** a `subagent_question` for A arrives
- **THEN** A's row SHALL NOT show the asking state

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
