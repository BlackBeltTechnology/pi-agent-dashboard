# client-render-isolation Specification

## Purpose
Limit what the dashboard client re-renders when live session data changes, while every view that shows the changed data stays current.

## Requirements

### Requirement: Plugin consumers SHALL re-render only for values they read

A change to session state SHALL NOT re-render a memoized plugin context consumer unless a value it reads has changed.

#### Scenario: Another session changes

- **GIVEN** a consumer reading plugin state of session A
- **WHEN** only session B's state changes
- **THEN** the consumer SHALL NOT re-render

#### Scenario: The read value changes

- **GIVEN** a consumer reading plugin state or interactive requests of session A
- **WHEN** that value changes
- **THEN** the consumer SHALL re-render with the new value before the next paint

#### Scenario: Provider re-renders with unchanged inputs

- **WHEN** the shell re-renders and no plugin context input has changed
- **THEN** the plugin context value SHALL be the same object

### Requirement: The session list SHALL skip updates that change nothing it shows

The session list SHALL NOT re-render for a session-state update that leaves every value it displays unchanged.

#### Scenario: Text delta of a streaming session

- **WHEN** a flush changes only a session's transcript or streaming text
- **THEN** the session list and its cards SHALL NOT re-render

#### Scenario: Displayed value changes

- **WHEN** a flush changes a session's context usage, running bash tools, error, notice, retry or history phase
- **THEN** the session list SHALL show the new value

#### Scenario: Handler after a skipped render

- **GIVEN** the shell re-rendered with a new handler and the list was skipped
- **WHEN** the user triggers that action
- **THEN** the latest handler SHALL run

### Requirement: Slot gates SHALL follow the session events they read

A session-card slot gate whose predicate reads a session's events SHALL re-evaluate when those events change, without depending on a parent re-render.

#### Scenario: First goal status arrives

- **GIVEN** a visible card for a session with no goal
- **WHEN** a goal status event is published and no other list data changes
- **THEN** the goal badge SHALL appear on that card

#### Scenario: First flow event arrives

- **GIVEN** a visible card for a session with no flow events
- **WHEN** a flow event is published and no other list data changes
- **THEN** the flows section SHALL appear on that card

### Requirement: Session list time labels SHALL stay current

While the document is visible, elapsed-time labels in the session list SHALL be at most 5 seconds behind.

#### Scenario: Only transcript text is streaming

- **WHEN** no list data changes for 30 seconds in a visible tab
- **THEN** elapsed-time labels SHALL still advance

#### Scenario: Hidden tab

- **WHEN** the document is hidden
- **THEN** the label clock SHALL NOT tick
