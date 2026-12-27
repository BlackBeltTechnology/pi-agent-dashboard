# Spec Delta

## MODIFIED Requirements

### Requirement: Relay forwards only the bridge's dashboard calls
Each task SHALL get its own relay endpoint, reachable from the task container only through a sidecar on that task's network. The relay SHALL answer `POST /api/ws-ticket` for scope `bridge` itself, without contacting the server, and SHALL forward the bridge WebSocket to `/ws/worker/bridge/<taskId>` with a ticket the daemon minted. It SHALL also pass on the child task paths defined in `nested-worker-delegation`. Every other request that no other requirement allows SHALL be answered 403 `relay_path_not_allowed`.

#### Scenario: Bridge registers through the relay
- **WHEN** the containerized bridge mints a ticket and dials its relay
- **THEN** the session SHALL register on the dashboard for that task

#### Scenario: Other API refused
- **WHEN** the container calls `POST /api/session/spawn` or any `GET /api/*` through the relay
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed` and forward nothing

#### Scenario: Ticket scope limited to bridge
- **WHEN** the container asks the relay for a ticket of a scope other than `bridge`
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed`

#### Scenario: Relay isolated per task
- **WHEN** one task's container tries to reach another task's relay endpoint
- **THEN** the connection SHALL fail because the endpoint is not on its network

### Requirement: Stop cleans up the task
On `worker_stop`, or when the container exits, the daemon SHALL make a final return, remove the container, its sidecar and its network, keep the repo cache, report `stopped`, and free the slot. It SHALL delete the task repository only after the server acknowledged the return or the user discarded the task.

#### Scenario: Stop releases the slot
- **WHEN** a running task is stopped
- **THEN** the container, sidecar, task network and, once the return is acknowledged, `<workerHome>/tasks/<taskId>` SHALL no longer exist, the cache SHALL remain, and the next hello SHALL report one more free slot

#### Scenario: Server unreachable at stop
- **WHEN** the container exits while the server is unreachable, or the server refuses the final return
- **THEN** the task repository SHALL be kept and the return retried or reported, and no commit SHALL be deleted

#### Scenario: Work outside the task branch
- **WHEN** a task stops with uncommitted files, a stash, new Git LFS files or commits on another branch, except a child branch at a head the daemon delivered itself, or its repository cannot be inspected
- **THEN** the task folder SHALL be kept, the dashboard SHALL show that unreturned work remains on the worker, and only a discard by the user SHALL delete it

#### Scenario: Commit during stop
- **WHEN** the agent commits while a stop is in progress
- **THEN** the commit SHALL be returned or the task folder SHALL be kept

#### Scenario: Agent process crashes
- **WHEN** pi exits inside the container
- **THEN** the container SHALL exit and the task SHALL end `failed` with `container_exited`

#### Scenario: Container crash
- **WHEN** the task container exits unexpectedly
- **THEN** the daemon SHALL make a final return and report `failed` with code `container_exited`
