## ADDED Requirements

### Requirement: Terminals of worker sessions run in the task container
When a terminal or inline terminal is opened for a worker-backed session, the server SHALL create it as an exec TTY in that task's container via the worker broker, not as a host PTY. Rendering, resize, naming, output buffering, replay, keep-alive and lifecycle SHALL behave as for a host terminal. When the worker stream drops, the terminal SHALL show a disconnected state with its transcript kept.

#### Scenario: Terminal from a worker session folder
- **WHEN** an operator opens a terminal on a worker-backed session
- **THEN** the shell SHALL run inside the task container in the session cwd, and no host PTY SHALL be spawned

#### Scenario: Worker stream lost
- **WHEN** the worker stream of an open terminal closes and is not re-attached within 30 s
- **THEN** the terminal SHALL show a disconnected state, its transcript SHALL remain readable, and the worker SHALL end the exec process
