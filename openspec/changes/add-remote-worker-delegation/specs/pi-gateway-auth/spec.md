# Spec Delta

## ADDED Requirements

### Requirement: Worker task bridges connect on their own path
The server SHALL accept a delegated task's bridge at `/ws/worker/bridge/:taskId` on the dashboard HTTP listener, only with a single-use ticket of scope `worker` from an active `worker` device to which that task is assigned, and only while the task is not `stopped` or `failed`. No other credential, address or network SHALL admit the upgrade. `/ws/bridge` SHALL behave as before.

#### Scenario: Task bridge connects through a tunnel
- **WHEN** worker `w1` opens the path for its own live task through a proxy that forwards plain HTTP
- **THEN** the bridge SHALL be admitted and its session linked to that task and worker

#### Scenario: Foreign task refused
- **WHEN** `w1` opens the path for a task assigned to `w2`, or for an unknown task
- **THEN** the upgrade SHALL be refused without revealing whether the task exists

#### Scenario: Local caller without a ticket refused
- **WHEN** a loopback caller with a valid login cookie opens the path without a `worker` ticket
- **THEN** the upgrade SHALL be refused

#### Scenario: Ended task refused
- **WHEN** the task is `stopped` or `failed`
- **THEN** the upgrade SHALL be refused

### Requirement: A task bridge keeps its task across reconnects
A register on a task bridge SHALL be accepted without a spawn token, and SHALL set the task's session to the registered id. A register that names a session belonging to another device or to another task of the same worker SHALL be refused and the socket closed. Until a register is accepted, every other frame, including a provisional register and a move commit, SHALL be refused without creating a session.

#### Scenario: Server restart
- **WHEN** the server restarts and the running container's bridge reconnects and registers without a spawn token
- **THEN** the session SHALL be accepted on the same task

#### Scenario: New session in the same container
- **WHEN** the agent's process starts a new session with `/new` and registers it
- **THEN** the new session SHALL belong to the same task

#### Scenario: Frame before register
- **WHEN** a task bridge's first frame is an event that names a session id
- **THEN** no session SHALL be created, the frame SHALL be dropped and a following register SHALL be accepted

#### Scenario: Archived session named
- **WHEN** a task bridge registers with the id of an archived host session
- **THEN** the register SHALL be refused and the archived session SHALL stay archived

#### Scenario: Another task's session named
- **WHEN** a task bridge registers with the session id of a different task
- **THEN** the register SHALL be refused and that session SHALL be unchanged

### Requirement: Paths reported by a task bridge are never used on the host
The server SHALL NOT read, write or list any host path taken from a task bridge's frames, and SHALL NOT add a reported cwd to its known folders. The session's transcript and metadata SHALL be kept in the server's own store.

#### Scenario: Register names a host folder
- **WHEN** a task bridge registers with `cwd` set to a pinned host folder
- **THEN** the session SHALL carry a value that names the worker and task and is not a path, and the host folder's sessions, pending spawns and polling SHALL be unchanged

#### Scenario: Register names a host process
- **WHEN** a task bridge registers with a `pid` that exists on the host and the user force-kills the session
- **THEN** no host process SHALL be signalled

#### Scenario: Register names a host file
- **WHEN** a task bridge registers with `sessionFile` set to a path in the operator's home folder
- **THEN** no file or folder SHALL be created or changed at or beside that path

### Requirement: A task bridge cannot act on the dashboard host
The server SHALL handle only an explicit allowlist of frame types from a task bridge. Frames that spawn sessions, move sessions, list other sessions, request vault values, sudo credentials or path grants, name host paths or host ports, or address server plugins SHALL be dropped and logged. The vault SHALL refuse a task bridge whatever the bridge declares.

#### Scenario: Container asks for a host spawn
- **WHEN** a task bridge sends `spawn_new_session` with a host path
- **THEN** no process SHALL start on the host and the refusal SHALL be logged

#### Scenario: Container claims a trusted transport
- **WHEN** a task bridge on a native TLS connection declares certificate checks as enforced and requests a vault sync
- **THEN** no value SHALL be delivered

#### Scenario: Unclassified frame type
- **WHEN** a task bridge sends a frame type that is not on the allowlist
- **THEN** the server SHALL drop it
