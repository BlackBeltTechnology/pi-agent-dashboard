## ADDED Requirements

### Requirement: Worker paths are contained on the worker against the task worktree
For a path whose locality is a worker task, the dashboard host SHALL NOT apply host containment or read the host filesystem. The worker SHALL decide containment on real paths against the task worktree root only. It SHALL NOT widen to the git common root, because that is the worker's shared repo cache. It SHALL re-check the opened handle. Refusals SHALL keep the same HTTP status the local gate uses.

#### Scenario: Git common root not widened on a worker
- **WHEN** a client reads a path of a worker session that resolves into the worker's repo cache
- **THEN** the read SHALL be refused as outside containment

#### Scenario: Same status as local refusal
- **WHEN** a worker refuses a path as outside the worktree
- **THEN** the client SHALL receive the same status the local containment refusal returns
