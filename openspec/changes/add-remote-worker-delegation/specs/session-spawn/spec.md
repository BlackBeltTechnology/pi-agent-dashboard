# Spec Delta

## ADDED Requirements

### Requirement: Spawn requests accept a run-on target
`POST /api/session/spawn` and the browser `spawn_session` message SHALL accept an optional `target`: `{kind:"local"}`, `{kind:"worker", workerId, baseRef?}` or `{kind:"any-worker", baseRef?}`. An absent target SHALL mean local and SHALL behave exactly as before. A worker target SHALL dispatch the `remote-worker` mechanism; the other mechanisms are unchanged.

#### Scenario: Absent target stays local
- **WHEN** a spawn request carries no `target`
- **THEN** the session SHALL spawn on the dashboard host with the mechanism chosen as before

#### Scenario: Worker target delegates
- **WHEN** a `control` client spawns with `target:{kind:"any-worker"}` on a git cwd
- **THEN** the server SHALL create a delegated task and the result SHALL report mechanism `remote-worker` and the chosen worker id

#### Scenario: Invalid target refused
- **WHEN** `target.kind` is not one of the three values or `workerId` is not a paired worker
- **THEN** the REST route SHALL answer 400 `invalid_target` and the browser spawn SHALL report the same error without spawning

#### Scenario: Unsupported options on a worker target
- **WHEN** a worker-targeted spawn requests resume/fork of an existing session file or an ACP `agent`
- **THEN** the spawn SHALL fail with `unsupported_for_worker` and nothing SHALL be delegated

### Requirement: Remote-worker spawns skip host preflight
A `remote-worker` spawn SHALL NOT run the host spawn preflight (pi binary, tmux, cwd policy floor). It SHALL check only that the cwd is in a git repository and that the scheduler found a worker; the worker performs its own preflight and reports failures as task status.

#### Scenario: Host without tmux delegates
- **WHEN** the dashboard host lacks tmux and a spawn targets a worker
- **THEN** the spawn SHALL NOT fail with `TMUX_MISSING`
