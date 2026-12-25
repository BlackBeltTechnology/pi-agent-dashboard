# Spec Delta

## ADDED Requirements

### Requirement: Spawn requests accept a run-on target
`POST /api/session/spawn` and the browser `spawn_session` message SHALL accept an optional `target`: `{kind:"local"}`, `{kind:"worker", workerId, baseRef?, branch?}` or `{kind:"any-worker", baseRef?, branch?}`. An absent target SHALL mean local and SHALL behave exactly as before. A worker target SHALL delegate the session.

#### Scenario: Absent target stays local
- **WHEN** a spawn request carries no `target`
- **THEN** the session SHALL spawn on the dashboard host with the mechanism chosen as before

#### Scenario: Worker target delegates
- **WHEN** a `control` client spawns with `target:{kind:"any-worker"}` on a git cwd
- **THEN** the server SHALL create a delegated task and the result SHALL report mechanism `remote-worker`, the chosen worker id and the task id

#### Scenario: Invalid target refused
- **WHEN** `target.kind` is not one of the three values or `workerId` is not a paired worker
- **THEN** the REST route SHALL answer 400 `invalid_target` and the browser spawn SHALL report the same error without spawning

#### Scenario: Branch that git would misread
- **WHEN** `target.branch` is `--force`, `+refs/heads/main` or not a valid branch name
- **THEN** the spawn SHALL fail with `invalid_branch` and nothing SHALL be delegated

#### Scenario: Unsupported options on a worker target
- **WHEN** a worker-targeted spawn requests resume/fork of an existing session file or an ACP `agent`
- **THEN** the spawn SHALL fail with `unsupported_for_worker` and nothing SHALL be delegated

### Requirement: Worker targets bypass the local spawn path
A spawn with a worker target SHALL NOT run the host preflight, record anything under the host cwd, or arm the local register watchdog. It SHALL resolve the model choice on the host as a local spawn does, and SHALL check that the cwd exists, that it is in a complete (not shallow) git repository, that the repository does not contain dashboard or agent state, that no cwd policy covers any part of the repository, and that a worker is available.

#### Scenario: Host without tmux or pi delegates
- **WHEN** the dashboard host lacks tmux and pi and a browser spawn targets a worker
- **THEN** the spawn SHALL NOT fail with `PREFLIGHT_FAILED` or `TMUX_MISSING`

#### Scenario: Home folder kept in git
- **WHEN** a delegation starts in a repository that contains `~/.pi/dashboard`
- **THEN** it SHALL fail with `repo_contains_dashboard_state` and no snapshot SHALL be taken

#### Scenario: Role name as model
- **WHEN** a worker-targeted spawn asks for model `@planning`
- **THEN** the worker SHALL receive the model that role names on the host

#### Scenario: Missing folder
- **WHEN** a worker-targeted spawn names a cwd that does not exist
- **THEN** it SHALL fail with `DIR_MISSING`

### Requirement: Late delegation failures reach the requester
A delegated spawn SHALL be answered once the worker was told to start it. A failure after that SHALL reach the requesting browser as a spawn error with the request id and a code, and SHALL be written to the spawn failure log.

#### Scenario: Required tool missing
- **WHEN** the worker reports `toolchain_missing` after the spawn was answered
- **THEN** the browser SHALL show a spawn error naming that code and the failure log SHALL contain it

### Requirement: Spawn intents follow the delegated task
The initial prompt, attached proposal, worktree base, model, thinking level and owning user of a worker-targeted spawn SHALL be applied to the session that registers for that task, however long preparation took. They SHALL NOT be recorded under the host cwd.

#### Scenario: Initial prompt delivered
- **WHEN** a worker-targeted spawn carries an initial prompt
- **THEN** the task's session SHALL receive it once

#### Scenario: Local session unaffected
- **WHEN** a user starts a local terminal session in the source folder after a delegation from it
- **THEN** that session SHALL NOT receive the delegated prompt or be marked as spawned by the dashboard
