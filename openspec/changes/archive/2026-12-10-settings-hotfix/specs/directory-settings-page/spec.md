## MODIFIED Requirements

### Requirement: Skill Atlas is on Settings › Extend › Library › Skills only

Skill Atlas, leaving the folder-cog menu, SHALL be reached from the one compact row ("Every skill pi loads, as a relation graph") of the "Skill atlas" section on Settings › Extend › Library › Skills (global, `skill-atlas`), through its single "Open atlas" action. Folder settings SHALL NOT offer it.

#### Scenario: Skill Atlas from Library

- **WHEN** the user opens Settings › Extend › Library on the Skills tab
- **THEN** exactly one "Open atlas" action SHALL be offered, in the row of the "Skill atlas" section
- **AND** Folder settings › Library SHALL show no Skill Atlas button

### Requirement: Agent instructions SHALL show an empty state

When the page has no instruction file of its own (Settings: no Global file; Folder settings: no file in the folder), the page SHALL look like any other empty Settings page: its page header and one short muted line ("No global instructions yet" or "No AGENTS.md in <folder> yet"), with no empty file list box and no empty editor box. It SHALL NOT offer to create a file. In Folder settings the Global files under "Also applies" SHALL stay listed.

#### Scenario: Empty folder

- **GIVEN** Folder settings for a folder with no instruction files
- **WHEN** the Agent instructions page renders
- **THEN** the page SHALL show the one line "No AGENTS.md in <folder> yet" and no empty file list or editor box
- **AND** no create action SHALL be offered
