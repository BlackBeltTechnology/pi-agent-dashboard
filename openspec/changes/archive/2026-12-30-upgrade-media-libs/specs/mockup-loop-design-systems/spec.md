## MODIFIED Requirements

### Requirement: Layered validation with gate vs advisory separation

`validate_mockup` SHALL run a layered pipeline for the selected `system`: L1
static token-lint (hard gate when the system has a linter), L2 rendered
accessibility floor (axe + contrast, hard gate for every system), L3
named-system conformance auditor (advisory), and L4 vision judge using the
system's boolean rubric (advisory). It SHALL return structured results
separating gate outcomes from advisory scores and overall `pass`. Advisory
layers SHALL never hard-block; gates SHALL determine `pass`.

#### Scenario: L2 floor gates every system

- **WHEN** a mockup with insufficient contrast is validated for any system
- **THEN** L2 SHALL fail and `pass` SHALL be false, regardless of L3/L4 scores.

#### Scenario: Token-lint gates when a linter exists

- **WHEN** a `shadcn` mockup uses an off-token color
- **THEN** L1 (the built-in `token-lint`) SHALL fail and `pass` SHALL be false.

#### Scenario: Advisory layers score but do not block

- **WHEN** L1 and L2 pass but the L4 rubric score is below 100%
- **THEN** `pass` SHALL be true and the advisory score SHALL be reported to drive the fix loop.

### Requirement: Optional validators degrade gracefully

The pipeline SHALL invoke named-system validators (`hig-doctor`, `lumo`,
`material3-mcp`, MUI/Fluent eslint plugins) only if resolvable at runtime. When
an optional validator is absent, its layer SHALL be skipped and noted in the
result, and the pipeline SHALL continue on the remaining layers without error.
`@axe-core/playwright` SHALL be the only validator bundled as a hard dependency;
the token-lint and the contrast checker SHALL be built in.

#### Scenario: Missing optional auditor

- **WHEN** `validate_mockup` runs for `apple-hig` and `hig-doctor` is not installed
- **THEN** L3 SHALL be reported as "skipped (hig-doctor not found)" and the pipeline SHALL still return L2 + L4 results.

#### Scenario: Token-lint needs no external linter

- **WHEN** `validate_mockup` runs for `shadcn` and neither `eslint` nor a Tailwind eslint plugin is installed
- **THEN** L1 SHALL still run as a gate and report its tool as `token-lint`.
