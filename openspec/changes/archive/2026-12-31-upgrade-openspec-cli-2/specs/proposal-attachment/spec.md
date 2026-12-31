## ADDED Requirements

### Requirement: Phase detection SHALL recognise both skill folders

A read of `openspec-<skill>/SKILL.md` SHALL yield the skill's phase whether the file is under `.pi/skills/` or `.agents/skills/`, in the project or in the user's home, and with `/` or `\` as path separator.

#### Scenario: Skill read from the shared folder

- **WHEN** `detectOpenSpecActivity` is called with tool "read" and the path `/repo/.agents/skills/openspec-apply-change/SKILL.md`
- **THEN** the detected phase SHALL be `apply`

#### Scenario: Native Windows path

- **WHEN** the path is `C:\repo\.agents\skills\openspec-apply-change\SKILL.md`
- **THEN** the detected phase SHALL be `apply`

#### Scenario: The general OpenSpec skill has no phase

- **WHEN** the path is `/repo/.agents/skills/openspec/SKILL.md`
- **THEN** no phase SHALL be detected
