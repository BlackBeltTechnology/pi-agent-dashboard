# Spec Delta

## MODIFIED Requirements

### Requirement: Saving applies the policy to running sessions

Because pi reads its settings once, at session construction, a settings write alone SHALL NOT be
treated as applied. On a successful save the dashboard SHALL request a reload for every connected session: idle sessions are reloaded at once, and busy sessions (see `headless-reload`) once they are idle, so a running turn, flow or background subagent is never interrupted.

#### Scenario: Connected sessions are reloaded on save

- **GIVEN** three sessions are connected to the dashboard
- **WHEN** the user saves a new retry policy
- **THEN** the dashboard SHALL request a reload for each of the three sessions

#### Scenario: A busy session gets the policy once idle
- **GIVEN** one of the connected sessions is in a retry backoff
- **WHEN** the user saves a new retry policy
- **THEN** that session SHALL NOT be reloaded during the backoff
- **AND** SHALL be reloaded once its run has settled

#### Scenario: A failed write does not reload anything

- **GIVEN** the settings file cannot be written (permissions, invalid JSON on disk)
- **WHEN** the user saves
- **THEN** no session SHALL be reloaded
- **AND** the surface SHALL report the failure

#### Scenario: Global scope is disclosed

- **WHEN** the retry settings surface is rendered
- **THEN** the Retry section help SHALL state that the policy is global, also affects pi sessions
  started outside the dashboard, and that saving reloads connected sessions
- **AND** the section body SHALL show no separate scope note (no `data-testid="retry-scope-note"`)
