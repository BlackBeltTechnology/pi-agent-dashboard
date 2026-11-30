# Spec Delta

## MODIFIED Requirements

### Requirement: Status-derived and selection-derived border

The card shell SHALL derive its border accent from the agent status and selection state. A caller MAY pass a question accent (a step waiting for an answer, see `flow-parent-questions`), which SHALL replace the status accent with a purple border accent. The selection accent SHALL win over both.

#### Scenario: Running status accent

- **WHEN** the status is `running`
- **THEN** the card shows a yellow border accent

#### Scenario: Error status accent

- **WHEN** the status is `error`
- **THEN** the card shows a red border accent

#### Scenario: Selected card

- **WHEN** the card is selected
- **THEN** it shows a blue border accent and a surface background

#### Scenario: Clickable card

- **WHEN** a click handler is provided
- **THEN** the card is interactive and indicates it is clickable on hover
- **AND** when no click handler is provided the card is not interactive

#### Scenario: Question accent replaces the status accent

- **GIVEN** a running card given the question accent
- **WHEN** it renders unselected
- **THEN** it shows a purple border accent instead of yellow
- **AND** when selected it shows the blue selection accent
