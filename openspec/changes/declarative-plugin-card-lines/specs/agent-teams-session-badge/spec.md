# Spec Delta

## MODIFIED Requirements

### Requirement: Session cards show a role badge

The plugin SHALL register an eager `session-card-badge` claim gated by the predicate `isTeamSession`, true exactly when the session's top-level plugin-ref projection holds a non-empty string `teamId` under key `agent-teams` (teammates, written by core's spawn) or `agent-teams-lead` (leads). When both keys are present the lead variant wins. The claim SHALL contribute a fact line (`plugin-fact-lines`) that says "Team lead" or names the member, and opens `/session/<id>/team`.

#### Scenario: Teammate badge
- **WHEN** a teammate session card renders
- **THEN** its line names the member and opens its Team view

#### Scenario: Plain session
- **WHEN** a session has neither ref, or a cleared ref with `teamId` null or an empty string
- **THEN** the predicate is false and no team line or empty status panel appears

#### Scenario: Both refs
- **WHEN** a session holds both `agent-teams` and `agent-teams-lead` refs
- **THEN** the predicate is true and the line reads "Team lead"
