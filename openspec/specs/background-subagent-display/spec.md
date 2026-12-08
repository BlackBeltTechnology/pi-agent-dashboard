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

A background dock row SHALL use the chat cards' roster row (`agent-control-rendering`). Running: compact row with avatar, name, `bg-` id when known, Running pill, `task · activity`, Open. Queued: Queued pill, `task · #n in queue` (else `pending`), Open disabled. Asking: full row, Asking pill, task, "Asks the parent" callout with question id and text when known. The dock adds elapsed time (running, asking only) and Stop when stoppable. No `type · N steps`, run badge, stats or outcome.

#### Scenario: Running background row
- **WHEN** background subagent docs-writer (`bg-c07e5d`) has run for 3 minutes and is streaming text
- **THEN** its row SHALL be a compact row with `docs-writer`, `bg-c07e5d`, a Running pill, its task and the streamed text, and Open
- **AND** the dock SHALL show the elapsed time and Stop (accessible name `Stop subagent docs-writer`) next to it
- **AND** no `docs-writer · N steps`

#### Scenario: Queued background row
- **WHEN** background subagent Explore waits for a slot at queue position 1
- **THEN** its row SHALL show a Queued pill and `#1 in queue`, Open disabled and titled "Waiting for a slot", and no elapsed time even if a start time is known
- **AND** its control SHALL read `Stop` with the accessible name `Remove subagent Explore from queue`

#### Scenario: Not-yet-started background row without a queue position
- **WHEN** background subagent Explore has been created and reports no queue position
- **THEN** its row SHALL show `pending` and no elapsed time

#### Scenario: Asking background row
- **WHEN** background subagent audit asks "Include tests/fixtures in scope?" with question id `q-2`
- **THEN** its row SHALL show an Asking pill and an "Asks the parent · q-2" callout with the question
- **AND** the dock SHALL show the elapsed time and Stop under the callout

#### Scenario: Question text not yet known
- **WHEN** a question frame marks background subagent audit as asking before the registry snapshot carrying its text arrives
- **THEN** its row SHALL show the Asking pill and the callout header without question text, and SHALL show the text once it arrives

#### Scenario: Background id not yet linked
- **WHEN** a running background subagent has no linked `bg-` id yet
- **THEN** its row SHALL render without an id and SHALL show the id once it is linked

#### Scenario: Same agent, same row grammar in chat and dock
- **GIVEN** a wide screen and background subagent code-reviewer whose `bg-` id is linked and whose type is known
- **WHEN** code-reviewer is running and an `AgentControl` wait card in the chat lists it as running
- **THEN** the dock row and the chat card row SHALL show the same name, `bg-` id and status pill

#### Scenario: Open watches the background run
- **WHEN** the user activates Open on a running or asking background subagent row
- **THEN** the full-screen subagent view for that subagent SHALL open in the same tab, showing its live timeline

#### Scenario: Chat card rows are not dock rows
- **WHEN** a `subagents:run` card renders a finished agent
- **THEN** its row MAY show the run number, the stats line and the whole outcome, following `agent-control-rendering` and `subagent-chat-entries`

#### Scenario: Foreground rows unchanged
- **WHEN** one foreground and one background subagent are running
- **THEN** the foreground row SHALL keep its icon, `type · N steps` meta, elapsed time, Stop and Open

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

In the Processes lane, background rows in the asking state SHALL render first in the background group. On a wide screen, while the lane scrolls and the background group is in view, they SHALL stay visible at the top of the group. On a phone-width screen they SHALL NOT be pinned, so a tall asking row never hides the other rows of a height-capped lane.

#### Scenario: Asking agent among many running
- **GIVEN** 22 background agents are running and 1 is asking, on a wide screen
- **WHEN** the user scrolls the Processes lane through the background group
- **THEN** the asking row SHALL stay visible above the scrolling running rows

#### Scenario: Asking agent on a phone
- **GIVEN** a phone-width screen, 1 asking and 2 running background agents
- **WHEN** the user scrolls the Processes lane
- **THEN** the asking row SHALL scroll away with the lane and both running rows SHALL become visible

### Requirement: Background dock rows SHALL fit a phone-width screen

On a phone-width screen a background dock row SHALL omit the `bg-` id to leave room for the name. At any width a name that does not fit SHALL end in an ellipsis while Open stays reachable. On a phone the row SHALL put elapsed time and Stop on their own right-aligned line under a compact row when they do not fit beside it, never over the status pill. A clamped asking question (over 2 lines) SHALL get a "Show full question" toggle that expands it in place and then reads "Show less".

#### Scenario: Phone running row
- **GIVEN** a phone-width screen
- **WHEN** background subagent code-reviewer is running
- **THEN** its row SHALL show the full name and the Running pill, no `bg-` id
- **AND** elapsed time and Stop SHALL appear right-aligned without overlapping the pill

#### Scenario: Row with a very long name
- **GIVEN** a phone-width screen, or a narrow lane on a wide screen
- **WHEN** a running background subagent's name is wider than the line
- **THEN** the name SHALL end in an ellipsis and Open SHALL stay fully visible and activatable

#### Scenario: Phone asking row
- **GIVEN** a phone-width screen
- **WHEN** background subagent docs-writer asks a question longer than 2 lines
- **THEN** its callout SHALL show the first 2 lines of the question and a "Show full question" toggle
- **AND** activating the toggle SHALL show the whole question and relabel it "Show less"; activating it again SHALL clamp the question

#### Scenario: Phone asking row with a short or missing question
- **GIVEN** a phone-width screen
- **WHEN** an asking row's question fits in 2 lines, or has no text yet
- **THEN** no "Show full question" toggle SHALL render

#### Scenario: No toggle on a wide screen
- **GIVEN** a wide screen
- **WHEN** background subagent docs-writer asks a question longer than 2 lines
- **THEN** the whole question SHALL show and no "Show full question" toggle SHALL render
