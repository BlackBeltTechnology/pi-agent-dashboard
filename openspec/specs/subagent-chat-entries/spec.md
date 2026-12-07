# subagent-chat-entries Specification

## Purpose
TBD - created by archiving change background-subagent-ux. Update Purpose after archive.

## Requirements

### Requirement: subagents:mail renders as an event card of rows

The subagents plugin SHALL claim the `custom-entry-renderer` slot for `subagents:mail`. The card SHALL show the header "Background subagent updates" with the event count, followed by one roster row per event parsed from the body: a question event as an asking row with a question callout carrying its question and question id, and a done, stopped or failed outcome as the matching row with its whole summary text. A summary SHALL include every line after its event line up to the next event line, a producer hint line (two-space indent, `→ continue it:` or `→ reply now:`, then `AgentControl(`), the "answer all at once" line or the end of the body. Hint lines and the "answer all at once" line SHALL NOT render. Each row SHALL show the run number and worktree from its event line. An event whose `bg-` id resolves to a known agent SHALL show that agent's display name (else type) and task, and its stats only when the agent's current run equals the event's run; an unresolved id SHALL show the `bg-` id as the title. A body that carries the store's `…[N chars hidden]…` marker or the display cut's `«N earlier lines hidden»` marker SHALL show the card note "Part of this update was cut in transit". A long summary SHALL collapse locally (no payload request).

#### Scenario: Three events
- **WHEN** a `subagents:mail` entry reports a blocked question for bg-9f01de, `done` for bg-77c0aa and `failed` for bg-50aa21
- **THEN** the card SHALL read "Background subagent updates · 3 events"
- **AND** it SHALL show an asking row, a done row and a failed row in that order
- **AND** no `AgentControl(` hint text SHALL render

#### Scenario: Multi-line summary is kept whole
- **WHEN** the `done` summary for bg-f30fa1 spans 8 lines followed by the indented `  → continue it:` hint
- **THEN** its row's outcome SHALL contain all 8 lines and no hint text

#### Scenario: Cut mail is flagged
- **WHEN** a mail body contains `…[1200 chars hidden]…` between two events
- **THEN** the card SHALL show "Part of this update was cut in transit"

#### Scenario: Multi-line question
- **WHEN** a question's quoted text spans 3 lines before the reply hint
- **THEN** the question callout SHALL show all 3 lines and its question id

#### Scenario: Arrow line inside a summary is kept
- **WHEN** a summary line reads `→ next: run the suite` without the producer's two-space indent and hint label
- **THEN** that line SHALL stay part of the summary

### Requirement: Mail body is untrusted text

The mail body SHALL be parsed with anchored line patterns in linear time. Question text, ids and headers SHALL render as plain text nodes. Summary text SHALL render only through the host `markdownContent` UI primitive under the `client-untrusted-content-sanitization` markdown policy. When no line of the body parses, the card SHALL render the body unchanged as plain preformatted text. The event count SHALL be the number of parsed events.

#### Scenario: Unparseable body falls back
- **WHEN** a `subagents:mail` body matches no event pattern
- **THEN** the card SHALL show the body unchanged as plain text

#### Scenario: Markup in a question stays text
- **WHEN** a question text contains `<img src=x onerror=alert(1)>` or `[link](javascript:x)`
- **THEN** it SHALL render as literal text and no element or link SHALL be created from it

#### Scenario: Unsafe markup in a summary is neutralised
- **WHEN** a summary contains `<img src=x onerror=alert(1)>` and `[x](javascript:alert(1))`
- **THEN** no element SHALL carry an `onerror` attribute and no link SHALL have a `javascript:` href

### Requirement: subagents:run renders as one row

The subagents plugin SHALL claim the `custom-entry-renderer` slot for `subagents:run`. Each entry SHALL render as a card headed "Background run ended" with its run number and one roster row: title and task from the entry, else session state; stats; a status pill (`completed` or `idle` → Done, `stopped` → Stopped, `error` or `failed` → Failed, `aborted` → Aborted); and its outcome. A body that does not parse, or an entry without a status and without a result, SHALL render as plain preformatted text.

#### Scenario: Stopped run
- **WHEN** a `subagents:run` entry with `status: "stopped"` and no result renders
- **THEN** it SHALL show one row with the Stopped pill and no outcome block

#### Scenario: Completed run shows identity and stats
- **WHEN** a `subagents:run` entry carries `subagentType: "CodeReviewer"`, `description`, `turnCount: 70`, `tokens: "119.1k"` and `durationMs: 236087`
- **THEN** the row SHALL show "CodeReviewer", the description, and "run 1 · turn 70 · 119.1k tokens · 3m 56s"

#### Scenario: Old entry without identity fields
- **WHEN** a `subagents:run` entry has only `id`, `agentId`, `run`, `status` and `result`, and the agent is not in session state
- **THEN** the row SHALL be titled with the `bg-` id and show its outcome

### Requirement: A run card loads its full entry on demand

A `subagents:run` card with an entry id SHALL offer "Show run details", also on its plain-text fallback. Activating it SHALL request the full entry through the slot's payload seam and show the payload's `result` as the outcome and a "Run timeline" of its `details.entries`. A re-expand SHALL keep the last payload visible while loading. On a miss, the card SHALL show the stored result as plain text with the note "Full entry unavailable". A card without an entry id SHALL offer no such control.

#### Scenario: Full result and timeline after expand
- **GIVEN** a run card whose body result was cut to 4 000 characters by the store
- **WHEN** the user activates "Show run details" and the payload arrives with a 12 000-character persisted result and 20 timeline entries
- **THEN** the outcome SHALL show all 12 000 characters
- **AND** a "Run timeline" list SHALL show 20 entries

#### Scenario: Agent not loaded is still inspectable
- **GIVEN** a run card whose agent is not in session state
- **WHEN** the user expands it and the payload arrives
- **THEN** Open SHALL stay disabled and the run timeline SHALL render

#### Scenario: Short result still has run details
- **WHEN** a stopped run with no result and an entry id renders
- **THEN** "Show run details" SHALL be offered

#### Scenario: Payload unavailable
- **WHEN** the payload request fails
- **THEN** the stored result SHALL render as plain text, without markdown, with the note "Full entry unavailable"

#### Scenario: Re-expand keeps the timeline
- **GIVEN** a run card that loaded its payload, then collapsed
- **WHEN** the user expands it again
- **THEN** the previous result and timeline SHALL stay visible while the new request loads
