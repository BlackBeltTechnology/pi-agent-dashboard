## ADDED Requirements

### Requirement: Seeded Go gate reflects the module cache

The `worktreeInit` gate seeded for a Go module SHALL report init as needed if and only if `go mod download` cannot complete offline. It SHALL NOT infer the state from the presence of `go.sum`, and it SHALL NOT create or change any project file.

#### Scenario: Module without dependencies
- **GIVEN** a Go module with no dependencies and no `go.sum`
- **WHEN** the gate runs
- **THEN** it SHALL report that no init is needed

#### Scenario: Committed go.sum with an empty module cache
- **GIVEN** a Go module with dependencies, a committed `go.sum`, and none of its modules downloaded
- **WHEN** the gate runs
- **THEN** it SHALL report that init is needed
