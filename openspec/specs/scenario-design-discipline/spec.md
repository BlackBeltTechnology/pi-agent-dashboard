# scenario-design-discipline Specification

## Purpose
TBD - created by archiving change elevate-scenario-design-to-eng-disciplines. Update Purpose after archive.

## Requirements

### Requirement: scenario-design ships inside the published eng-disciplines package

The `scenario-design` skill SHALL live under `packages/eng-disciplines/.pi/skills/scenario-design/` and SHALL be registered in that package's `pi.skills[]` manifest so any pi session that loads `@blackbelt-technology/pi-dashboard-eng-disciplines` discovers it by natural-language trigger. The skill directory SHALL contain only its canonical files (`SKILL.md` + `references/*.md`) and SHALL NOT carry orphan per-file `*.AGENTS.md` doc sidecars — its DOX detail lives inline in `packages/eng-disciplines/AGENTS.md`, like its sibling skills.

#### Scenario: eng-disciplines session discovers scenario-design

- **WHEN** a pi session loads the eng-disciplines package
- **THEN** `scenario-design` appears in the available-skills list
- **AND** its NL triggers ("design test scenarios", "find edge cases", "is this spec testable") load the full SKILL.md body
- **AND** `scenario-design` is one entry of the package's `pi.skills[]` (the total count is not fixed; sibling skills are added over time)

#### Scenario: exactly one source of the skill exists

- **WHEN** an auditor greps the repo for `scenario-design/SKILL.md`
- **THEN** the only match is under `packages/eng-disciplines/.pi/skills/`
- **AND** no copy remains under the root `.pi/skills/`

#### Scenario: no orphan doc sidecars in the package

- **WHEN** an auditor lists `*.AGENTS.md` files under `packages/eng-disciplines/.pi/skills/scenario-design/`
- **THEN** none exist
- **AND** `packages/eng-disciplines/AGENTS.md` still carries the inline DOX rows for `scenario-design/SKILL.md` and its two `references/*.md` files, with no `→ see <sidecar>` pointer
- **AND** `npm pack --dry-run` for the package does not list any `scenario-design/*.AGENTS.md` file

### Requirement: Test-level routing is project-parameterized, not dashboard-hardcoded

The skill's routing step SHALL instruct the agent to map each scenario's nature to the *host project's* test levels, rather than hardcoding `unit / qa VM smoke / Playwright e2e`. The dashboard-specific levels MAY appear only as a clearly-marked example.

#### Scenario: generic project with different test levels

- **WHEN** the skill runs in a project whose levels are e.g. `jest unit` + `cypress e2e` (no qa VM smoke tier)
- **THEN** the routing step asks the agent to place each scenario at one of that project's actual levels
- **AND** the skill does not assert that a `qa/` smoke tier or a Playwright `:18000` harness exists

#### Scenario: dashboard behaviour preserved via example callout

- **WHEN** the skill runs inside pi-agent-dashboard
- **THEN** an "Example: pi-agent-dashboard levels" callout reproduces the prior `unit / qa VM smoke / Playwright e2e` routing table verbatim in intent, except that speed and memory checks go to the nightly budget lane
- **AND** the AGENTS.md hard rule (rendered-UI asserts are Playwright only; qa/ stays CLI/process smoke) is still honoured for this repo

### Requirement: Output target and compatibility are decoupled from OpenSpec

The skill SHALL treat the test-plan output location as a parameter ("write to your change/spec's test-plan location") rather than hardcoding `openspec/changes/<name>/test-plan.md`, and its `compatibility` metadata SHALL describe OpenSpec input as optional rather than required.

#### Scenario: non-OpenSpec project uses the skill

- **WHEN** the skill runs in a project with no `openspec/` directory
- **THEN** it still produces a scenario catalog and asks where to write it
- **AND** it does not fail or block on a missing `openspec` CLI

#### Scenario: portable core is unchanged

- **WHEN** comparing the moved skill to the original
- **THEN** the Triple (`input · trigger · observable`), the ISTQB technique cheatsheet, the "scenario ≠ smoke" rule, and the STOP-and-ask clarification gate are preserved
- **AND** the guardrails (never invent a missing value; never write app/test code; offer, don't auto-fold) are preserved

### Requirement: Expected observables are independent of the implementation

The `scenario-design` skill SHALL require every scenario's expected observable to be
a literal value, a worked example or a value stated by the spec, and SHALL forbid an
expected value computed the same way the code under test computes it.

#### Scenario: Tautological observable rejected

- **WHEN** the skill's guardrails are read
- **THEN** they state that an expected observable recomputed by the implementation's own formula is not acceptable

### Requirement: Asynchronous scenarios name the signal they wait for
For a scenario whose outcome arrives later (background work, process, timer, file or network), `scenario-design` SHALL state the observable signal that the test waits for. A scenario that expects something *not* to happen SHALL name a later event after which the absence can be checked. A fixed time SHALL NOT be used as the signal. If the spec offers no signal, the skill SHALL report a spec gap.

#### Scenario: Background job
- **WHEN** a scenario covers a job that finishes in the background
- **THEN** its test-plan row SHALL name the state or event that shows completion

#### Scenario: Something must not happen
- **WHEN** a scenario expects that no message is sent
- **THEN** its row SHALL name the later event after which the check is made

### Requirement: Speed and memory checks are not routed to a blocking test level
`scenario-design` SHALL route a scenario that measures speed or memory to a non-blocking performance lane, or flag it as new infrastructure when the project has none. Its example for this repository SHALL name the nightly budget lane, not a timed unit test.

#### Scenario: Function-level speed limit
- **WHEN** a spec sets a time limit for a function
- **THEN** the scenario SHALL be routed to the performance lane
- **AND** SHALL NOT be routed to a blocking unit test
