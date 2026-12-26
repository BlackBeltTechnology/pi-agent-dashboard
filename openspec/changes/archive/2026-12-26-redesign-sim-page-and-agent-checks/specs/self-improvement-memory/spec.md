# self-improvement-memory Specification Delta

## ADDED Requirements

### Requirement: A web-derived attempt can be kept from agents

A user SHALL be able to decide that a web-derived attempt is not shared. The decision SHALL be stored with the scope's records and SHALL keep the attempt out of every delivery. The latest of an approval and a refusal SHALL be effective.

#### Scenario: Refused attempt is never delivered

- **WHEN** the user keeps a web-derived attempt from agents and a session later edits a harness file in that scope
- **THEN** the delivered memory SHALL NOT contain that attempt's text

#### Scenario: Decision can be changed

- **WHEN** a refused attempt that passes the content screen is approved later
- **THEN** it SHALL be included in later deliveries

#### Scenario: Older reader stays safe

- **WHEN** a version that doesn't know the refusal reads the records of an attempt that was never approved
- **THEN** it SHALL still withhold the attempt

### Requirement: Suggesting a result is limited to check sessions

An agent SHALL be able to suggest a result only in a session started to check one prediction, and only for that prediction. A suggestion SHALL be machine-local, SHALL pass the content screen, and SHALL NOT change the prediction's outcome.

#### Scenario: Nested agent process cannot suggest

- **WHEN** a check session starts another agent process from its shell, also by continuing the latest session
- **THEN** that process SHALL NOT be able to suggest a result

#### Scenario: Suggestion leaves records unchanged

- **WHEN** a check session suggests that a fix didn't work
- **THEN** the prediction's effective outcome SHALL be unchanged
- **AND** no file in the repository SHALL be created or modified by storing the suggestion

#### Scenario: Suggestion with a secret is refused

- **WHEN** a suggested reason contains an API key
- **THEN** the suggestion SHALL be refused and nothing SHALL be stored

## MODIFIED Requirements

### Requirement: Model-facing tool hidden until a harness edit

The system SHALL expose one model-facing tool with a record action and a read-only view action. The tool SHALL NOT be in a session's active tool set until that session makes a harness edit. A session that the user started from the dashboard to check or retry one fix SHALL additionally have one tool limited to that task; no other session SHALL have it.

#### Scenario: Ordinary session never sees the tool

- **WHEN** a session that was not started to check or retry a fix runs to completion without editing any harness path
- **THEN** neither tool SHALL ever appear in the session's active tools

#### Scenario: Tool appears after a harness edit

- **WHEN** a session edits `.pi/skills/x/SKILL.md`
- **THEN** the tool SHALL be in the session's active tools for the following turns

#### Scenario: Tool stays active across reload

- **WHEN** a session that activated the tool is reloaded or resumed
- **THEN** the tool SHALL be active again without a new harness edit

#### Scenario: View returns a stored problem

- **WHEN** the agent calls the tool with the view action and a problem id
- **THEN** the result SHALL contain that problem's name and every attempt, with withheld attempts shown only as placeholders (id, date, reason) without their content

#### Scenario: Check session cannot record

- **WHEN** a check session is running
- **THEN** the record action SHALL NOT be available to it

### Requirement: Delivery only to harness-editing sessions

The system SHALL deliver a scope's memory to a session only after that session makes a harness edit in that scope, at most once per scope between session start or compaction boundaries. Sessions without harness edits SHALL receive no SIM content. A session that the user started from the dashboard to check or retry one fix SHALL additionally be able to read that one note; this SHALL NOT count as delivery of the scope's memory.

#### Scenario: Ordinary session receives nothing

- **WHEN** a session that was not started to check or retry a fix runs to completion without editing any harness path
- **THEN** no SIM content SHALL be added to its context

#### Scenario: Delivered once per epoch

- **WHEN** a session makes three project harness edits without compaction in between
- **THEN** project SIM content SHALL be delivered exactly once

#### Scenario: Fork after delivery keeps it

- **WHEN** a session is forked from a point after project SIM content was delivered and the fork makes a project harness edit before compacting
- **THEN** project SIM content SHALL NOT be delivered again in the fork
- **AND** the tool SHALL be active in the fork

#### Scenario: Fork before delivery gets it

- **WHEN** a session is forked from a point before project SIM content was delivered and the fork makes a project harness edit
- **THEN** project SIM content SHALL be delivered in the fork

#### Scenario: Tree navigation before delivery gets it

- **WHEN** a session navigates its tree to a point before project SIM content was delivered and then makes a project harness edit
- **THEN** project SIM content SHALL be delivered

#### Scenario: Another repository gets its own memory

- **WHEN** a session that received repository A's SIM content edits a harness file of repository B
- **THEN** repository B's SIM content SHALL be delivered

#### Scenario: Reload does not re-deliver

- **WHEN** a session that received project SIM content is reloaded and makes another project harness edit before compacting
- **THEN** project SIM content SHALL NOT be delivered again

#### Scenario: Delivered again after compaction removes it

- **WHEN** a compaction drops the delivered SIM content from context and the session then makes another project harness edit
- **THEN** project SIM content SHALL be delivered again

#### Scenario: Content kept by compaction is not repeated

- **WHEN** a compaction keeps the delivered SIM content in context and the session then makes another project harness edit
- **THEN** project SIM content SHALL NOT be delivered again

#### Scenario: Aborted delivery is retried

- **WHEN** the turn carrying a queued SIM delivery is aborted before the delivery reaches the transcript and the session then makes another project harness edit
- **THEN** project SIM content SHALL be delivered

#### Scenario: Finished check session is ordinary

- **WHEN** a user resumes a finished check session and it edits a project harness file
- **THEN** it SHALL be treated like any other session

#### Scenario: Check session sees one note only

- **WHEN** a check session reads its task
- **THEN** it SHALL receive the checked note and no other stored note
