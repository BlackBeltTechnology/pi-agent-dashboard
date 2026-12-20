# Spec Delta

## MODIFIED Requirements

### Requirement: Team view is a session-keyed content route

The plugin SHALL register one lazy `shell-overlay-route` claim with `presentation: "content"`, path `/session/:sessionId/team`, `sessionParam: "sessionId"`, `depth: 2` and `parentPath: "/session/:sessionId"`. It SHALL provide a visible Back control and SHALL NOT depend on Escape to leave. The route SHALL remain the full-screen view for narrow viewports and deep links, and the docked panel SHALL link to it ("Open full view").

#### Scenario: Sidebar stays usable
- **WHEN** the user opens the Team view on desktop
- **THEN** it renders beside the sidebar and teammate session cards remain clickable

#### Scenario: Mobile back
- **WHEN** the user presses Back on mobile
- **THEN** the shell returns to the session at `/session/:sessionId`

#### Scenario: Open full view from the panel
- **WHEN** the user activates "Open full view" in the docked panel
- **THEN** the shell navigates to `/session/:sessionId/team`
