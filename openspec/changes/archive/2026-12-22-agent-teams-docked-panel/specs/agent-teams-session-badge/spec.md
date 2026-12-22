# Spec Delta

## MODIFIED Requirements

### Requirement: Session cards show a role badge

The plugin SHALL register an eager `session-card-badge` claim gated by the predicate `isTeamSession`, true exactly when the session's top-level plugin-ref projection holds a non-empty string `teamId` under key `agent-teams` (teammates, written by core's spawn) or `agent-teams-lead` (leads). When both keys are present the lead variant wins. The badge SHALL show `Lead` or the member name. Activating it SHALL open the team session's docked panel when the viewport supports it, otherwise link to `/session/<id>/team`.

#### Scenario: Teammate badge
- **WHEN** a teammate session card renders
- **THEN** it shows the member name and opens its team panel or Team view

#### Scenario: Plain session
- **WHEN** a session has neither ref, or a cleared ref with `teamId` null or an empty string
- **THEN** the predicate is false and no badge or empty status subcard appears

#### Scenario: Both refs
- **WHEN** a session holds both `agent-teams` and `agent-teams-lead` refs
- **THEN** the predicate is true and the badge reads `Lead`

#### Scenario: Mobile badge
- **WHEN** the user activates the badge on a mobile viewport
- **THEN** the shell navigates to `/session/<id>/team`
