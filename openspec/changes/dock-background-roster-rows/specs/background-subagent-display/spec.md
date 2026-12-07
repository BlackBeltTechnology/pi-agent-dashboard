## MODIFIED Requirements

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

## ADDED Requirements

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
