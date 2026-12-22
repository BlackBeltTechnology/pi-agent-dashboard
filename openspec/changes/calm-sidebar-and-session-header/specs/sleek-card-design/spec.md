# Spec Delta

## MODIFIED Requirements

### Requirement: Selected card accent

The currently selected session row SHALL be told apart by one outline and a raised surface (`session-card-selection`). Rows that are not selected SHALL have no background, border or accent of their own.

#### Scenario: Card selected

- **WHEN** a session is selected
- **THEN** its row SHALL show the outline

#### Scenario: Card not selected

- **WHEN** a session is not selected
- **THEN** its row SHALL show no outline and no background of its own

#### Scenario: Card layering within folder

- **WHEN** several rows render in one folder
- **THEN** only the selected row SHALL stand out from the sidebar surface

## REMOVED Requirements

### Requirement: Full-card background pulse for working sessions
**Reason**: Superseded by the switchable status animation.
**Migration**: See `card-visual-effects`.
