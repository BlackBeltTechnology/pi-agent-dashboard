## ADDED Requirements

### Requirement: Worker-backed directories are polled through the worker without the CLI
For a directory whose locality is a worker task, the server SHALL derive OpenSpec state with its local derivation path, reading files through the plugin `cwdAccess` facade. It SHALL NOT spawn the `openspec` CLI on the host or the worker. The change-detection gate SHALL use one recursive `fs.list` with mtimes of `openspec/changes` per tick. With no push watcher, worker directories SHALL be polled every 15 s while a client subscribes. Task toggles SHALL write through the broker.

#### Scenario: Worker session shows its OpenSpec changes
- **WHEN** a worker session's worktree contains `openspec/changes/foo/tasks.md`
- **THEN** the OpenSpec panel SHALL show change `foo` with its task counts derived from the worker's files

#### Scenario: Unchanged tree skips derivation
- **WHEN** a poll tick finds the same `openspec/changes` mtimes as the previous tick
- **THEN** no file under it SHALL be read again
