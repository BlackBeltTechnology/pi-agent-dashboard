## ADDED Requirements

### Requirement: Spawns without a target inherit the parent's worker locality
When a spawn request carries no run-on target and its parent session or cwd resolves to a worker task, the spawn SHALL run on that worker, based on the parent's latest returned head. A spawn with an explicit `local` target and a worker cwd SHALL be refused with `worker_cwd_not_local`. Spawns whose cwd is local SHALL keep their existing behaviour.

#### Scenario: Agent-team member of a worker session
- **WHEN** the agent-teams driver spawns a member with the cwd of a worker session and no target
- **THEN** the member SHALL run as a new task on the same worker

#### Scenario: Local spawn unchanged
- **WHEN** a spawn with no target names a host cwd
- **THEN** it SHALL run on the host exactly as before
