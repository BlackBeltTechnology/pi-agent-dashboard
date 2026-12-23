# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
