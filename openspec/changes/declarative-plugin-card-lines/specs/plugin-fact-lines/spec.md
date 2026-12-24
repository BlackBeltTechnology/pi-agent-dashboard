# Spec Delta

## Purpose

Defines how a plugin contributes one line of information (icon, words, state, actions) to a folder or a session in the sidebar, and how the dashboard places, groups and colours those lines so that every plugin looks the same.

## ADDED Requirements

### Requirement: A plugin contributes a line as data

A plugin SHALL be able to contribute a fact line with: an id, an icon, its name, its text, and optionally a state (`loading`, `warning`, `error`), a short summary, what activation opens, up to two actions, and one follow-up text with its own action. The contribution SHALL NOT accept markup or colours. The dashboard SHALL record which plugin contributed the line; a plugin SHALL NOT be able to name another.

#### Scenario: Valid contribution

- **WHEN** a plugin contributes a line with the name "Knowledge base" and the text "37 stale"
- **THEN** the dashboard SHALL show its icon, name and text in the standard line shape

#### Scenario: Missing required part

- **WHEN** a contribution has no icon, name or text
- **THEN** that line SHALL NOT render and other lines SHALL be unaffected

#### Scenario: Unknown state

- **WHEN** a contribution names a state the dashboard does not know
- **THEN** the line SHALL render neutral

### Requirement: A line belongs to the surface it is contributed on

A line SHALL appear only on the surface whose plugin slot produced it: one folder, one worktree, one session row, or the composer. The same plugin on two surfaces SHALL give two independent lines. A line SHALL disappear when its plugin stops contributing it.

#### Scenario: Row and composer show the same plugin

- **WHEN** a session with a goal is open and also listed in the sidebar
- **THEN** the row and the composer SHALL each show the goal once

#### Scenario: Plugin is hidden for a folder

- **GIVEN** the user hid a plugin's entry for a folder
- **WHEN** the folder renders
- **THEN** that plugin's line SHALL NOT render there

### Requirement: Folder and worktree tools share one Tools line

Lines from folder and worktree slots SHALL be grouped behind one Tools line. Closed, it SHALL show the summaries of lines in the `warning` or `error` state, errors first, each opening its tool. "More" SHALL list every tool with name, text and actions. When no tool contributes, the Tools line SHALL NOT render.

#### Scenario: Two tools need attention

- **GIVEN** a stale knowledge base, one MCP server off, and four healthy tools
- **WHEN** the folder renders
- **THEN** the closed line SHALL name the first two, and More SHALL list all six

#### Scenario: Everything is healthy

- **WHEN** no tool is in a warning or error state
- **THEN** the closed line SHALL say how many tools are available and offer More

#### Scenario: Too little room

- **WHEN** the summaries do not fit at 280 px
- **THEN** the ones that do not fit SHALL be counted ("+1") and SHALL be listed under More

### Requirement: Session lines follow the row

Lines from session slots SHALL show on every row as one quiet line each: icon and text, plus the follow-up text when there is one. On the selected row they SHALL use the detail line shape with their actions. Activating the text SHALL open what the plugin defined without selecting another session.

#### Scenario: Flow waits for an answer on an unselected row

- **WHEN** an unselected session runs a flow with one open question
- **THEN** its row SHALL show the flow line and "1 question waiting"

#### Scenario: Selected row

- **WHEN** that session is selected
- **THEN** the flow line SHALL offer Abort and the question SHALL offer Ask session

### Requirement: Plugin icons stay neutral

Plugin icons SHALL use the secondary text colour. Only the text of a `warning` or `error` line, and a follow-up that waits for the user, SHALL use the warning or error text colour. State SHALL always be readable in the text itself.

#### Scenario: Error without colour

- **WHEN** a line is in the error state
- **THEN** its text SHALL say what is wrong

### Requirement: Markup keeps working

A plugin that renders markup into these slots SHALL keep rendering, below the lines of the same surface. A plugin built for this API SHALL be able to tell whether the dashboard places its line, so that it can fall back to its own markup elsewhere.

#### Scenario: External plugin with a tile

- **WHEN** an external plugin renders a `SlotPill` into the folder slot
- **THEN** the tile SHALL render under the Tools line and stay usable

#### Scenario: One plugin fails

- **WHEN** a plugin throws while contributing its line
- **THEN** only that plugin's line SHALL be missing

### Requirement: Lines are usable by keyboard and touch

Every line, action and the More control SHALL be reachable by keyboard with an accessible name that contains the plugin's name and state, and SHALL be at least 44 by 44 CSS pixels on a phone.

#### Scenario: Screen reader

- **WHEN** a screen reader reaches the knowledge base line
- **THEN** it SHALL announce "Knowledge base" and "37 stale"
