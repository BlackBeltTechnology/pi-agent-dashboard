## ADDED Requirements

### Requirement: Project-init offers the pipeline setup for coding profiles

After the OpenSpec step, when the selected profile is `coding`, `openspec/` exists and `.pi/openspec-pipeline.json` is absent, the skill SHALL offer the `setup-openspec-pipeline` skill through one opt-in `ask_user` confirm. Declining or skipping the offer SHALL change nothing. The skill SHALL NOT write the pipeline config itself, SHALL NOT offer in gap-fill (unattended) mode or for non-coding profiles, and SHALL report a missing pipeline package as a note without failing the scaffold.

#### Scenario: Offer after OpenSpec step
- **GIVEN** profile `coding`, `openspec/` present and no `.pi/openspec-pipeline.json`
- **WHEN** the OpenSpec step has finished
- **THEN** the skill asks once whether to run `setup-openspec-pipeline`

#### Scenario: Declined offer changes nothing
- **WHEN** the user declines the offer
- **THEN** no file under `.pi/` gains a pipeline file and the scaffold result is unchanged

#### Scenario: Config already present
- **GIVEN** `.pi/openspec-pipeline.json` exists
- **WHEN** the skill runs
- **THEN** no pipeline offer is made

#### Scenario: Non-coding profile
- **WHEN** the selected profile is not `coding`
- **THEN** no pipeline offer is made

