# Spec Delta

## ADDED Requirements

### Requirement: The session reports its running background subagents as background work
When the background-work probe fires, the subagents plugin bridge SHALL add one entry of its own kind counting the background subagents running now, including those waiting on a question and excluding finished ones. It SHALL add nothing when none run, signal a change when the count changes, add to the list without replacing it, and never throw. Core reads only the count.

#### Scenario: Two background subagents running
- **GIVEN** the session runs two background subagents and nothing else
- **WHEN** the background-work probe fires
- **THEN** the subagents bridge SHALL add one entry with count 2

#### Scenario: Background subagent finished
- **GIVEN** the session's only background subagent has ended, and the bridge still remembers it for reconcile
- **WHEN** the background-work probe fires
- **THEN** the subagents bridge SHALL add no entry

#### Scenario: Background subagent waiting on a question
- **GIVEN** the session's only background subagent is waiting on a question
- **WHEN** the background-work probe fires
- **THEN** the subagents bridge SHALL add one entry with count 1

#### Scenario: Flow entry is kept
- **GIVEN** the flows bridge has already added a `flow` entry to the probe's list
- **WHEN** the subagents bridge answers with one running subagent
- **THEN** both entries SHALL be in the list
