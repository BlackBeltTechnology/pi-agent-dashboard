## ADDED Requirements

### Requirement: Credential writes settle before server exit

The server SHALL NOT complete an exit while a credential write through its `ModelRuntime` is in flight, for any exit it controls. A credential write is any modification the runtime has started and not yet written or failed, for example a rotated OAuth single-use refresh token. The exits it controls are: the idle auto-stop, `POST /api/shutdown`, `POST /api/restart` (both the Electron-respawn branch and the spawned-orchestrator branch), and SIGTERM / SIGINT.

Before waiting, the server SHALL close an auth gate. Once the gate is closed, no new runtime auth work SHALL start: a `getAuth` or `streamSimple` call made through the server SHALL reject with `ServerStoppingError` (code `SERVER_STOPPING`) without reaching the runtime, except that a caller joining a resolution already in flight MAY receive its result (no new runtime work starts). The wait SHALL cover the dashboard's own `getAuth` calls already in flight and every modification the runtime reports pending, and SHALL repeat until a full pass finds neither, so a write that begins after a snapshot is still waited for.

The wait SHALL be bounded by a budget (`CREDENTIAL_SETTLE_BUDGET_MS`, 2000 ms) that is smaller than every caller's kill budget (restart orchestrator SIGKILL 3 s, Electron shutdown poll 5 s, CLI 5 s). When the budget elapses the server SHALL exit anyway and write one log line carrying the count of unsettled operations and no credential, provider id or token.

Concurrent exit paths (for example a restart route and the SIGTERM the restart orchestrator sends) SHALL share one settle; neither SHALL shorten the other's wait or exit before it completes. A server that has not created its `ModelRuntime` SHALL NOT create one to settle. Gate closure SHALL happen only at the point of no return of an exit path: a request that is refused or fails before it commits to exiting (for example a restart refused for an ephemeral server) SHALL leave the gate open. No wire protocol or HTTP response shape changes.

#### Scenario: A refresh in flight at SIGTERM is written before exit
- **WHEN** an OAuth refresh holds a pending runtime modification and the server receives SIGTERM
- **THEN** the process does not exit until that modification has been written or has failed
- **AND** the exit intent is still recorded as `signal` and the metadata flush still runs

#### Scenario: Auth work started after the gate closes is refused
- **WHEN** the gate is closed and `InternalAuthStorage.getApiKeyAndHeaders` or `getStreamSimpleFn` is called
- **THEN** it rejects with `ServerStoppingError` and the runtime is not called

#### Scenario: A write that begins during the wait is still waited for
- **WHEN** an in-flight `getAuth` starts a runtime modification after the first settle pass began
- **THEN** the exit still waits for that modification

#### Scenario: A stuck write cannot hold the exit past the budget
- **WHEN** a runtime modification never resolves
- **THEN** the process exits once `CREDENTIAL_SETTLE_BUDGET_MS` has elapsed
- **AND** exactly one log line states the number of unsettled operations and carries no credential data

#### Scenario: A refused or failed exit request leaves the gate open
- **WHEN** `POST /api/restart` is refused for an ephemeral server, cannot resolve the CLI path or loader, or the orchestrator spawn throws
- **THEN** the auth gate stays open and subsequent auth work runs normally

#### Scenario: Restart and its SIGTERM share one settle
- **WHEN** `POST /api/restart` is accepted and the orchestrator then sends SIGTERM during the wait
- **THEN** one settle runs and the process exits once, after it completes

#### Scenario: A restart keeps its exit code when SIGTERM arrives during the wait
- **WHEN** `POST /api/restart` is accepted on an Electron-owned server and SIGTERM arrives before the exit timer fires
- **THEN** the process exits with `ELECTRON_RESTART_EXIT_CODE`, not 0
