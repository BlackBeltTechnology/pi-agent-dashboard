# background-subagent-display Specification

## Purpose
Defines how the dashboard presents subagents that the producer runs in the background (`Agent` with `run_in_background: true`): a not-running "started" card in the chat, and the run listed with its own group in the composer dock's Processes lane.

## Requirements

### Requirement: The subagent state SHALL record a background run

When a `subagent_created` or `subagent_started` frame carries `details.background: true`, the subagent's state SHALL be marked as a background run. The mark SHALL persist for the rest of the run and SHALL NOT be cleared by a later frame or state write that omits the field. A subagent whose frames never carry the field SHALL stay a foreground run.

#### Scenario: Background frame marks the subagent
- **WHEN** a `subagent_started` frame for agent A carries `details.background: true`
- **THEN** agent A's state SHALL be marked as a background run

#### Scenario: Later frame without the field keeps the mark
- **GIVEN** agent A was marked as a background run by its `subagent_created` frame
- **WHEN** its `subagent_started` frame, its step frames and its terminal frame arrive without `details.background`
- **THEN** agent A SHALL still be marked as a background run until it leaves the session map

#### Scenario: Older producer
- **WHEN** no frame for agent B carries `details.background`
- **THEN** agent B SHALL be treated as a foreground run, as today

### Requirement: A background Agent call SHALL render as a started card

When an `Agent` tool row's details carry `background: true` and a non-empty string `id`, its card SHALL render in a neutral, not-running state: the subagent name, the description, a "Started in background" label, the `bg-` id from the details, and a pointer to the Processes lane. The card SHALL show no spinner, no live activity, no live stats, no stop control and no detail affordance, and SHALL NOT change while the background run progresses, stops or ends.

#### Scenario: Started card after the call returns
- **WHEN** an `Agent` call returns details `{ background: true, id: "bg-7a3f", status: "running" }` without an `agentId`
- **THEN** its card SHALL show "Started in background" and `bg-7a3f`
- **AND** it SHALL show no running spinner and no activity line

#### Scenario: Card stays the same when the run ends
- **GIVEN** the started card for `bg-7a3f`
- **WHEN** the background subagent later completes, fails or is stopped
- **THEN** the card SHALL still show the started state

#### Scenario: Foreground Agent card unchanged
- **WHEN** an `Agent` row's details do not carry `background: true`
- **THEN** its card SHALL render as today (queued, running, completed, failed or stopped)

#### Scenario: Background call without an id keeps the existing card
- **WHEN** an `Agent` row's details carry `background: true` but no non-empty string `id` (the call was rejected or vetoed)
- **THEN** its card SHALL render as today (it SHALL NOT render the started card)

### Requirement: Background subagents SHALL be listed in their own Processes group

The subagents plugin SHALL contribute background subagents to the Processes lane as a group separate from foreground subagents, reported with the noun `background subagent` (one) or `background subagents` (several). A queued or running subagent SHALL appear in exactly one of the two groups. Each group SHALL report its own count, and a group with no rows SHALL report none.

#### Scenario: Both groups present
- **WHEN** one foreground subagent and one background subagent are running
- **THEN** the Processes lane SHALL show a `Subagent` group with the foreground row and a `Background subagent` group with the background row
- **AND** the lane header SHALL read `2 running` with `1 subagent · 1 background subagent`

#### Scenario: Only background subagents
- **WHEN** two background subagents are running and nothing else
- **THEN** the Processes lane header SHALL name `2 background subagents` and the body SHALL show no group headings

#### Scenario: A finished background run leaves the lane
- **WHEN** a background subagent completes, fails or is stopped
- **THEN** its row SHALL leave the Processes lane, like a foreground subagent's row

#### Scenario: Session ends while a background subagent runs
- **GIVEN** background subagent docs-writer is running and no terminal frame for it has arrived
- **WHEN** the session ends and the server's synthesized `subagent_failed` with `healedBy: "session_ended"` arrives (`session-end-orphan-heal`)
- **THEN** docs-writer SHALL still be marked as a background run, its row SHALL leave the Processes lane, its full-screen view SHALL show it ended with "parent session ended", and its chat card SHALL still show the started state

### Requirement: Background subagent rows SHALL keep the subagent row content

In the composer dock, a background subagent row SHALL show the name, the task, an icon for its state, Stop (when live and stoppable) and Open, plus one latest line. While waiting, it SHALL show `pending` or its queue position and keep Open disabled, as today. Once started, it SHALL show the elapsed time of the current run, or the duration once finished. The state icon SHALL be: tray while running, a question mark when asking, a tick when finished, a stop mark when stopped, a red mark when failed. The latest line SHALL be the live tail while running, the question while asking, the first result line when finished, and the error line when failed. The row SHALL NOT show `type · N steps`, a run badge or a `bg-` id, and SHALL show no further message stream or timeline lines. Open SHALL show no new-window icon. Foreground subagent rows keep `type · N steps`. Rows inside chat cards (`AgentControl` results, `subagents:run`, `subagents:mail`) follow `agent-control-rendering` and `subagent-chat-entries` instead.

#### Scenario: Running background row
- **WHEN** background subagent docs-writer has run for 3 minutes and is streaming text
- **THEN** its row SHALL show `docs-writer`, its task, the tray icon, the elapsed time, Stop and Open
- **AND** one latest line with the streamed text
- **AND** no `docs-writer · N steps`

#### Scenario: Asking background row
- **WHEN** background subagent audit asks "Include tests/fixtures in scope?"
- **THEN** its row SHALL show the question icon, "asking" and the question as its latest line

#### Scenario: Open watches the background run
- **WHEN** the user activates Open on a background subagent row
- **THEN** the full-screen subagent view for that subagent SHALL open, showing its live timeline

#### Scenario: Chat card rows are not dock rows
- **WHEN** a `subagents:run` card renders a finished agent
- **THEN** its row MAY show the `bg-` id, the run number and the whole outcome

### Requirement: A subagent row SHALL show the producer's type and task even without its created frame

When a subagent's state is first built from a `subagent_started` frame, the type SHALL be read from `details.subagentType`, the task from `details.description`, and the name from `details.displayName`, before any top-level field. A row SHALL NOT show the literal `unknown` while any of these is present. A later `subagent_created` SHALL NOT overwrite a type or task already read.

#### Scenario: Started frame only
- **GIVEN** no `subagent_created` for agent a1 reached the client
- **WHEN** `subagent_started { id: "a1", details: { subagentType: "batch-applier-b", description: "Apply nav-waits-in-rules", displayName: "batch-applier-b", status: "running" } }` arrives
- **THEN** the dock row SHALL read `batch-applier-b`, task `Apply nav-waits-in-rules`
- **AND** a foreground row SHALL show meta `batch-applier-b · N steps`, while a background row SHALL show no steps meta

#### Scenario: Neither frame carries a type
- **WHEN** a started frame with no `details.subagentType` and no top-level `type` arrives for an agent with no prior state
- **THEN** the row SHALL show the subagent's name if present, and otherwise the short id, never `unknown`

### Requirement: A truncated terminal frame SHALL still end the row

When a `subagent_completed` or `subagent_failed` arrives as a truncation placeholder carrying the agent id and status, the subagent SHALL become terminal with that status, its row SHALL leave the Processes lane, and its view SHALL say the final result was too large to keep.

#### Scenario: Over-size completion
- **GIVEN** background subagent a1 is running
- **WHEN** `subagent_completed { __truncated: true, id: "a1", details: { status: "completed" } }` arrives
- **THEN** a1 SHALL be `completed`, leave the Processes lane, and its view SHALL show the result-too-large note

### Requirement: An asking background row stays at the top of its group

In the Processes lane, background rows in the asking state SHALL render first in the background group. While the lane scrolls and the background group is in view, they SHALL stay visible at the top of the group.

#### Scenario: Asking agent among many running
- **GIVEN** 22 background agents are running and 1 is asking
- **WHEN** the user scrolls the Processes lane through the background group
- **THEN** the asking row SHALL stay visible above the scrolling running rows
