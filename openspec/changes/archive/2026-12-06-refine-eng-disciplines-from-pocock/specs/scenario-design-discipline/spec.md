## ADDED Requirements

### Requirement: Expected observables are independent of the implementation

The `scenario-design` skill SHALL require every scenario's expected observable to be
a literal value, a worked example or a value stated by the spec, and SHALL forbid an
expected value computed the same way the code under test computes it.

#### Scenario: Tautological observable rejected

- **WHEN** the skill's guardrails are read
- **THEN** they state that an expected observable recomputed by the implementation's own formula is not acceptable
