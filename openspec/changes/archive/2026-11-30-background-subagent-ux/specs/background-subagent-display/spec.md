## MODIFIED Requirements

### Requirement: Background subagent rows SHALL keep the subagent row content

A background subagent row SHALL show the name, the task, an icon for its state, Stop (when live and stoppable) and Open, plus one latest line. While waiting, it SHALL show `pending` or its queue position and keep Open disabled, as today. Once started, it SHALL show the elapsed time of the current run, or the duration once finished. The state icon SHALL be: tray while running, a question mark when asking, a tick when finished, a stop mark when stopped, a red mark when failed. The latest line SHALL be the live tail while running, the question while asking, the first result line when finished, and the error line when failed. The row SHALL NOT show `type · N steps`, a run badge or a `bg-` id, and SHALL show no further message stream or timeline lines. Open SHALL show no new-window icon. Foreground subagent rows keep `type · N steps`.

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

## ADDED Requirements

### Requirement: An asking background row stays at the top of its group

In the Processes lane, background rows in the asking state SHALL render first in the background group. While the lane scrolls and the background group is in view, they SHALL stay visible at the top of the group.

#### Scenario: Asking agent among many running
- **GIVEN** 22 background agents are running and 1 is asking
- **WHEN** the user scrolls the Processes lane through the background group
- **THEN** the asking row SHALL stay visible above the scrolling running rows
