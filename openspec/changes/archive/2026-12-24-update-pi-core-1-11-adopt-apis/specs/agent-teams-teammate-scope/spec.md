## MODIFIED Requirements

### Requirement: Skill allowlist enforced in four layers

When a team or member skill allowlist is set (absent = unrestricted, `[]` = none), the system SHALL enforce it by (1) spawn scope `noSkills` plus resolved `skills` paths, (2) an in-place filter of `systemPromptOptions.skills` in `before_agent_start`, (3) refusal of `/skill:<name>` and skill envelopes for ungranted skills with `{action:"handled"}`, and (4) blocking `read` of `SKILL.md` files outside granted skill roots. The read path SHALL be judged as pi 1.11.0 reads it and as an older pi reads it (a leading `@`, Unicode spaces and pi's other candidate spellings), resolved against the teammate's own working directory, and blocked when either real file is an ungranted `SKILL.md`, whatever name led to it. An unresolvable skill name SHALL fail the spawn with `skill_not_found`.

#### Scenario: Extension-contributed skills are removed
- **WHEN** a teammate has an allowlist and extensions contribute extra skills
- **THEN** the model prompt lists only the allowlisted skills

#### Scenario: Ungranted slash command refused
- **WHEN** input `/skill:deploy` arrives and `deploy` is not allowed
- **THEN** the input is handled without running the skill

#### Scenario: Honest advisory limit
- **WHEN** `bash` is in the effective tool set
- **THEN** documentation and tool descriptions state that the skill limit is advisory

#### Scenario: A leading @ does not bypass the read guard
- **GIVEN** an allowlist without `deploy`
- **WHEN** a teammate reads `@<deploy root>/SKILL.md`, or a file `@s/SKILL.md` that links to it
- **THEN** both reads are blocked

#### Scenario: A link with another name does not bypass the read guard
- **GIVEN** `notes.md` in the teammate's working directory links to an ungranted `SKILL.md`
- **WHEN** the teammate reads `notes.md`
- **THEN** the read is blocked
