## MODIFIED Requirements

### Requirement: Default model step
Default model SHALL ask "Pick your default model" and offer the models of the connected providers in the model picker. It SHALL NOT offer a recommended model or a "Use <model>" action. After a choice it SHALL say "<model> will be used for new sessions." The choice SHALL be the same Default model as Settings › Models › Default model & roles.

#### Scenario: Recommended model in one click
- **GIVEN** Anthropic was tested
- **WHEN** the user picks claude-sonnet-5-5 in the model picker
- **THEN** the step SHALL say "claude-sonnet-5-5 will be used for new sessions." and **Continue** SHALL be enabled
- **AND** no "Use <model>" action SHALL render

#### Scenario: One Default model everywhere
- **GIVEN** the user picked a model in setup
- **WHEN** the user opens Settings › Models › Default model & roles
- **THEN** the same model SHALL be shown as the Default model
