# agent-teams-member-chat Specification

## Purpose
Let the user inspect a team member's conversation from the docked panel, read-only first, with an optional live chat pane for session-backed members.

## Requirements

### Requirement: Member drill-down shows the member conversation read-only

Selecting a member row in the docked panel SHALL open that member's conversation in a read-only `MinimalChatView` (status, history entries, summary footer), following the `FlowAgentDetail` adapter pattern. Session-backed members SHALL show their session transcript; in-process members SHALL show their subagent history resolved by `childAgentId`. The drill-down SHALL have no composer and a visible Back control, and SHALL NOT depend on Escape to close.

#### Scenario: Open a session-backed member
- **WHEN** the user selects a session-backed member
- **THEN** its transcript renders read-only with no input

#### Scenario: Open an in-process member
- **WHEN** the user selects an in-process member
- **THEN** its subagent history renders read-only, with no session link and no chat input

#### Scenario: Member without history
- **WHEN** the selected member has no recorded history yet
- **THEN** an explicit empty state renders, never a blank pane

### Requirement: Session-backed members can open as a live chat pane

Phase B. For a session-backed member the drill-down SHALL offer "Open as chat" that mounts the member session as a live chat pane beside the lead chat through the split workspace, with its own composer. In-process members SHALL NOT offer it. The lead chat SHALL remain usable while the pane is open, and closing the pane SHALL restore the single-chat layout.

#### Scenario: Open live pane
- **WHEN** the user chooses "Open as chat" for a session-backed member on desktop
- **THEN** the member chat renders beside the lead chat and accepts input

#### Scenario: In-process member
- **WHEN** the selected member is in-process
- **THEN** no "Open as chat" action is offered

#### Scenario: Narrow viewport
- **WHEN** the viewport is too narrow for two panes
- **THEN** "Open as chat" navigates to the member's own session instead
