# Spec Delta

## ADDED Requirements

### Requirement: Remote-worker spawns carry the spawn token into the container
For a `remote-worker` spawn the server SHALL send the minted spawn token in `worker_spawn`, and the worker SHALL inject it into the container as `PI_DASHBOARD_SPAWN_TOKEN`, so the existing correlation (`requestId`, `spawnRequestId`, auto-select) works unchanged for delegated sessions.

#### Scenario: Delegated session auto-selected
- **WHEN** a browser spawns on a worker with `requestId` R and the container's bridge registers
- **THEN** `session_added` SHALL echo `spawnRequestId` R and the client SHALL auto-select the session

### Requirement: The register timeout starts when the worker container starts
For a `remote-worker` spawn the register timeout SHALL be tracked per task and SHALL start when the worker reports `starting`, not when the request is accepted. The request id SHALL be kept with the task. Phases before `starting` SHALL be bounded by a prepare timeout that restarts with each reported progress and has a fixed upper limit.

#### Scenario: Cold transfer does not trip the watchdog
- **WHEN** a cold delegation spends 12 s transferring and preparing before `starting`
- **THEN** no `REGISTER_TIMEOUT` SHALL be reported for that period

#### Scenario: Register arrives first
- **WHEN** the bridge registers before the server receives `starting`
- **THEN** the session SHALL be correlated, both timeouts SHALL end and a late `starting` SHALL NOT start one

#### Scenario: Server restart during start
- **WHEN** the server restarts after `starting` and the bridge never registers
- **THEN** the task SHALL still be stopped when its register timeout elapses

#### Scenario: Slow preparation keeps auto-select
- **WHEN** preparation takes 110 s and the bridge registers 20 s after `starting`
- **THEN** `session_added` SHALL still echo the request id

#### Scenario: Slow first transfer
- **WHEN** a first transfer takes 10 min and the worker keeps reporting received bytes
- **THEN** the task SHALL NOT be stopped

#### Scenario: Prepare never completes
- **WHEN** the worker reports neither progress nor `starting` within the prepare timeout
- **THEN** the spawn SHALL fail with `WORKER_PREPARE_TIMEOUT`, the server SHALL send `worker_stop`, and the slot SHALL be freed

### Requirement: A delegated session that never registers is stopped
When a task's register timeout elapses the server SHALL report `REGISTER_TIMEOUT` and send `worker_stop`; the slot SHALL be free once the worker confirms or goes offline. Local sessions in the same folder SHALL NOT affect the timeout.

#### Scenario: Container never registers
- **WHEN** a container reports `starting` and its bridge never registers
- **THEN** the task SHALL be stopped and its slot freed

#### Scenario: Local session in the same folder
- **WHEN** a local session registers in the source folder while a delegated one is starting
- **THEN** the delegated task's register timeout SHALL keep running
