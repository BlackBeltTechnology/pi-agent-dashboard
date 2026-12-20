# Spec Delta

## ADDED Requirements

### Requirement: Remote-worker spawns carry the spawn token into the container
For a `remote-worker` spawn the server SHALL send the minted spawn token in `worker_spawn`, and the worker SHALL inject it into the container as `PI_DASHBOARD_SPAWN_TOKEN`, so the existing correlation (`requestId`, `spawnRequestId`, auto-select) works unchanged for delegated sessions.

#### Scenario: Delegated session auto-selected
- **WHEN** a browser spawns on a worker with `requestId` R and the container's bridge registers
- **THEN** `session_added` SHALL echo `spawnRequestId` R and the client SHALL auto-select the session

### Requirement: The register watchdog arms when the worker container starts
For a `remote-worker` spawn the spawn-register watchdog SHALL be armed when the worker reports `starting`, not when the request is accepted. Phases before `starting` SHALL be bounded by a separate worker prepare timeout that fails the spawn with `WORKER_PREPARE_TIMEOUT`.

#### Scenario: Cold transfer does not trip the watchdog
- **WHEN** a cold delegation spends 12 s transferring and preparing before `starting`
- **THEN** no `REGISTER_TIMEOUT` SHALL be reported for that period

#### Scenario: Prepare never completes
- **WHEN** the worker reports no `starting` within the prepare timeout
- **THEN** the spawn SHALL fail with `WORKER_PREPARE_TIMEOUT`, the server SHALL send `worker_stop`, and the slot SHALL be freed
