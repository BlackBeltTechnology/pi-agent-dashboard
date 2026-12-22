# agent-teams-docked-panel Specification

## Purpose
Show team status inside the chat column of a team session, like the flows panel, so the user can watch the team without leaving the conversation.

## Requirements

### Requirement: Team panel is docked above the chat

The plugin SHALL register a lazy `content-header-sticky` claim rendering a compact team panel for every lead and teammate session (gated by `isTeamSession`). The panel SHALL show team name, lifecycle pill, member counts and one row per member with status and current task, and SHALL offer Shut down team under the same gating as the Team view header. State SHALL come from the lead session's `agent-teams:changed` frames through `TeamsFeeder`. The panel SHALL render nothing when the plugin is absent or the session is not a team session.

#### Scenario: Lead session shows the panel
- **WHEN** a lead session with an active team is open on desktop
- **THEN** the panel renders above the chat and the chat stays scrollable and usable

#### Scenario: Teammate session shows the same team
- **WHEN** a teammate session is open
- **THEN** the panel shows the team resolved from the lead's frames

#### Scenario: Plain session
- **WHEN** the session has no team ref
- **THEN** no panel and no empty placeholder render

### Requirement: Panel can be collapsed and the state persists

The panel SHALL have a visible collapse/expand control. Collapsed state SHALL persist per session across refreshes. Collapsed, the panel SHALL reduce to a single header line.

#### Scenario: Collapse survives refresh
- **WHEN** the user collapses the panel and reloads the page
- **THEN** the panel is still collapsed for that session

### Requirement: Composer chip toggles the panel

The plugin SHALL register a `composer-context-group` claim showing a team chip (for example `Team · 2 working`) for team sessions. Activating the chip SHALL expand a collapsed panel or collapse an expanded one. The chip SHALL be keyboard operable and expose its state through `aria-expanded`.

#### Scenario: Chip expands a collapsed panel
- **WHEN** the panel is collapsed and the user activates the chip
- **THEN** the panel expands and the chip reports `aria-expanded="true"`

### Requirement: Panel coexists with other sticky headers

The panel SHALL cap its own height so the chat keeps a usable minimum, scrolling its member list internally. When another plugin also claims `content-header-sticky` (for example the flows panel), both SHALL remain reachable without clipping the composer.

#### Scenario: Flows panel and team panel together
- **WHEN** a session has an active flow and an active team
- **THEN** both panels render, the chat area keeps its minimum height, and the composer is not clipped

### Requirement: Narrow viewports fall back to the route

On viewports too narrow for the docked panel, the panel SHALL not render and the chip and badge SHALL navigate to `/session/:sessionId/team`.

#### Scenario: Mobile
- **WHEN** the viewport is mobile width and the user activates the team chip
- **THEN** the shell navigates to the Team view route
