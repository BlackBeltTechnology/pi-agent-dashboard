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
