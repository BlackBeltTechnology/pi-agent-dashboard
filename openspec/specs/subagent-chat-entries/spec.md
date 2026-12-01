# subagent-chat-entries Specification

## Purpose
TBD - created by archiving change background-subagent-ux. Update Purpose after archive.

## Requirements

### Requirement: subagents:mail renders as an event card of rows

The subagents plugin SHALL claim the `custom-entry-renderer` slot for `subagents:mail`. The card SHALL show the header "Background subagent updates" with the event count, followed by one background agent row per event parsed from the body: a question event as an asking row with its question, and a done, stopped or failed outcome as the matching row with its text. Lines addressed to the model (`→ …` hints and the "answer all at once" line) SHALL NOT render. An event whose `bg-` id resolves to a known agent SHALL show that agent's name and task; an unresolved id SHALL show the `bg-` id as the title.

#### Scenario: Three events
- **WHEN** a `subagents:mail` entry reports a blocked question for bg-9f01de, `done` for bg-77c0aa and `failed` for bg-50aa21
- **THEN** the card SHALL read "Background subagent updates · 3 events"
- **AND** it SHALL show an asking row, a tick row and a failed row in that order
- **AND** no `AgentControl(` hint text SHALL render

### Requirement: Mail body is untrusted text

The mail body SHALL be parsed with anchored line patterns and rendered as plain text nodes only: no markdown, HTML or links SHALL be built from it. When no line of the body parses, the card SHALL render the body unchanged as plain preformatted text. The event count SHALL be the number of parsed events.

#### Scenario: Unparseable body falls back
- **WHEN** a `subagents:mail` body matches no event pattern
- **THEN** the card SHALL show the body unchanged as plain text

#### Scenario: Markup in a question stays text
- **WHEN** a question text contains `<img src=x onerror=alert(1)>` or `[link](javascript:x)`
- **THEN** it SHALL render as literal text and no element or link SHALL be created from it

### Requirement: subagents:run renders as one row

The subagents plugin SHALL claim the `custom-entry-renderer` slot for `subagents:run`. Each entry SHALL render as a single background agent row for its agent and outcome (`completed` tick with the result line, `stopped` stop mark, `failed` red mark with the error line), without a header. A body that does not parse, or an entry without a status and without a result, SHALL render as plain preformatted text.

#### Scenario: Stopped run
- **WHEN** a `subagents:run` entry with `status: "stopped"` renders
- **THEN** it SHALL show one row with the stop mark and "stopped"
