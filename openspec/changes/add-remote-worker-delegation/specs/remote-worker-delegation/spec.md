# Spec Delta

## Purpose

Lets the dashboard server delegate a session on a git project to a paired worker machine, ship the project state to it efficiently, receive the agent's commits back into the host repository, and keep that delegation consistent across disconnects and restarts.

## ADDED Requirements

### Requirement: Workers connect over a ticketed worker channel
A paired `worker` device SHALL open its control channel at `/ws/worker` on the dashboard HTTP listener using a single-use ticket of scope `worker`. The server SHALL refuse the upgrade without a valid `worker` ticket and SHALL bind the socket to the ticket's device id.

#### Scenario: Worker connects with a worker ticket
- **WHEN** a `worker` device mints a `worker`-scope ticket and opens `/ws/worker?ticket=<t>`
- **THEN** the upgrade SHALL complete and the socket SHALL be attributed to that device id

#### Scenario: Wrong-scope ticket refused
- **WHEN** a `browser`- or `bridge`-scope ticket is presented on `/ws/worker`
- **THEN** the upgrade SHALL be refused

#### Scenario: Second connection supersedes the first
- **WHEN** a worker device that already has an open `/ws/worker` socket connects again
- **THEN** the server SHALL close the older socket and keep the newer one

### Requirement: Worker hello registers capacity and cache heads
The first frame on a worker socket SHALL be `worker_hello` carrying worker id, protocol version, total slots, runtimes, OS/arch, live task ids and, per cached repo key, at most 64 known heads. The server SHALL answer `worker_hello_ack` carrying the server's limits and SHALL treat the worker as online only after the ack.

#### Scenario: Hello registers the worker
- **WHEN** a worker sends a valid `worker_hello` with 2 slots and runtime `docker`
- **THEN** the server SHALL list the worker as online with 2 slots and SHALL reply `worker_hello_ack` with its limits

#### Scenario: Non-hello first frame
- **WHEN** the first frame on a worker socket is not `worker_hello`
- **THEN** the server SHALL close the socket with a protocol error

#### Scenario: Unsupported protocol version
- **WHEN** `worker_hello` carries a protocol version the server does not support
- **THEN** the server SHALL reply with an error naming the supported versions and close the socket

#### Scenario: Head list is capped
- **WHEN** a hello advertises more than 64 heads for one repo key
- **THEN** the server SHALL keep at most 64 of them

### Requirement: Worker liveness is tracked by heartbeat
The server SHALL mark a worker offline when no frame, including `worker_heartbeat`, arrives within the heartbeat timeout announced in `worker_hello_ack`. An offline worker SHALL NOT be scheduled.

#### Scenario: Silent worker goes offline
- **WHEN** a worker sends no frame for longer than the heartbeat timeout
- **THEN** the server SHALL mark it offline, close its socket and exclude it from scheduling

### Requirement: Scheduler picks a worker by free slots and warm cache
For a spawn targeting "any worker", the server SHALL choose among online workers with a free slot and a runtime, preferring a worker whose advertised heads already contain the snapshot's base commit, then the lowest used-slot ratio. With no eligible worker the spawn SHALL fail with `no_worker_available`.

#### Scenario: Warm cache wins
- **WHEN** two workers have free slots and only worker B advertises the base commit
- **THEN** the task SHALL be placed on worker B

#### Scenario: Load spread without locality
- **WHEN** neither worker holds the base commit and A uses 1 of 2 slots while B uses 0 of 2
- **THEN** the task SHALL be placed on worker B

#### Scenario: Capacity exhausted
- **WHEN** every online worker has all slots in use
- **THEN** the spawn SHALL fail with `no_worker_available` and no bundle SHALL be built

#### Scenario: Named worker unavailable
- **WHEN** a spawn targets worker `w1` and `w1` is offline or full
- **THEN** the spawn SHALL fail with `worker_unavailable` and SHALL NOT fall back to another worker

### Requirement: Host snapshot captures the working tree without touching the index
Before delegation the server SHALL record the source cwd's state as a commit `refs/worker-snap/<taskId>` whose parent is `HEAD` and whose tree includes uncommitted and untracked non-ignored files. The real index, working tree and branches of the host repo SHALL remain unchanged.

#### Scenario: Dirty and untracked files are shipped
- **WHEN** the source cwd has a modified tracked file and a new untracked file
- **THEN** both SHALL be present in the snapshot commit's tree

#### Scenario: Ignored files are not shipped
- **WHEN** the source cwd contains `node_modules/` ignored by `.gitignore`
- **THEN** the snapshot tree SHALL NOT contain it

#### Scenario: Host index untouched
- **WHEN** a snapshot is taken
- **THEN** `git status --porcelain` and the index file content of the host repo SHALL be identical before and after

#### Scenario: Clean tree snapshots HEAD's tree
- **WHEN** the source cwd has no changes
- **THEN** the snapshot SHALL be a commit whose tree equals `HEAD`'s tree

#### Scenario: Explicit base ref ships that commit only
- **WHEN** the spawn target carries `baseRef: "main"`
- **THEN** the snapshot commit's tree SHALL equal `main`'s tree and SHALL NOT include working-tree changes

#### Scenario: Not a git repository
- **WHEN** a remote spawn targets a cwd that is not inside a git repository
- **THEN** the spawn SHALL fail with `not_a_git_repo`

### Requirement: Spawn bundles carry only what the worker lacks
The server SHALL build the task bundle for `refs/worker-snap/<taskId>` excluding every head the chosen worker advertised for that repo key that exists in the host repo; heads unknown to the host SHALL be ignored. The repo key SHALL be the smallest root commit sha.

#### Scenario: Warm worker gets a delta
- **WHEN** the worker advertised the host's `HEAD` and the snapshot adds 22 dirty files
- **THEN** the bundle SHALL contain only the snapshot delta and SHALL be well under 1 MB on this monorepo

#### Scenario: Cold worker gets a full bundle
- **WHEN** the worker advertised no heads for the repo key
- **THEN** the bundle SHALL contain the full history reachable from the snapshot

#### Scenario: Unknown advertised head
- **WHEN** a worker advertises a sha absent from the host repo
- **THEN** bundle creation SHALL succeed and SHALL NOT reference that sha

### Requirement: Bulk transfer uses authenticated HTTP, not the control channel
Task bundles SHALL be served at `GET /api/worker/tasks/:taskId/bundle` and return bundles accepted at `POST /api/worker/tasks/:taskId/return` (octet-stream). Both SHALL require the worker device bearer and SHALL refuse a task not assigned to the calling worker with 404. Control frames SHALL NOT carry bundle bytes.

#### Scenario: Owning worker downloads its bundle
- **WHEN** worker `w1` requests the bundle of a task assigned to `w1`
- **THEN** the server SHALL stream the bundle

#### Scenario: Foreign task refused
- **WHEN** worker `w2` requests the bundle or posts a return for a task assigned to `w1`
- **THEN** the server SHALL answer 404 and SHALL NOT reveal the task

#### Scenario: Non-worker bearer refused
- **WHEN** a browser or MCP device bearer calls either route
- **THEN** the server SHALL answer 403

#### Scenario: Oversized return refused
- **WHEN** a return body exceeds the configured maximum return size
- **THEN** the server SHALL answer 413 without writing any ref

### Requirement: Returns are verified and land in the worker ref namespace
On a return the server SHALL run `git bundle verify` against the host repo and fetch only the task branch into `refs/worker/<taskId>`. The host working tree, index and branches SHALL be unchanged. A return whose head is not a descendant of `refs/worker-snap/<taskId>` SHALL be rejected.

#### Scenario: Valid return lands
- **WHEN** a worker posts a bundle of `pi/<taskId>` with one new file, one binary and one deletion
- **THEN** `refs/worker/<taskId>` SHALL point at the bundle head and `git diff --stat refs/worker-snap/<taskId> refs/worker/<taskId>` SHALL list all three changes

#### Scenario: Corrupt bundle rejected
- **WHEN** `git bundle verify` fails
- **THEN** the server SHALL answer 422 `bundle_verify_failed`, keep the previous `refs/worker/<taskId>` and report the failure on the task

#### Scenario: Unrelated history rejected
- **WHEN** the returned head does not descend from `refs/worker-snap/<taskId>`
- **THEN** the server SHALL answer 422 `return_not_descendant` and keep the previous ref

#### Scenario: Ingest budget
- **WHEN** a return bundle of about 2 MB is ingested on this monorepo
- **THEN** verify plus fetch SHALL complete within 200 ms on the reference machine

### Requirement: Delegated tasks persist and reconcile
The server SHALL persist every task (id, worker, source repo and cwd, snapshot sha, last returned sha, spawn token, session id, state) under `~/.pi/dashboard/workers/` and reload it on start. When a worker reconnects, the server SHALL reconcile its stored tasks with the task ids the worker reports.

#### Scenario: Server restart keeps tasks
- **WHEN** the server restarts while worker tasks are running
- **THEN** the tasks SHALL be listed again after restart with their worker and last returned sha

#### Scenario: Worker reports a task the server lost
- **WHEN** a reconnecting worker reports a task id unknown to the server
- **THEN** the server SHALL send `worker_stop` for that task

#### Scenario: Server task missing on the worker
- **WHEN** a stored running task is absent from the reconnecting worker's report
- **THEN** the server SHALL mark it `lost` and free its slot

#### Scenario: Worker offline keeps tasks pending
- **WHEN** a worker disconnects with running tasks
- **THEN** the tasks SHALL be shown as `disconnected` and SHALL NOT be marked failed until the reconnect grace window elapses

### Requirement: Task status is reported to the dashboard
Workers SHALL report each task transition with `worker_task_status` (`preparing`, `fetching`, `starting`, `running`, `returning`, `stopped`, `failed` with a code). The server SHALL broadcast the worker list and per-task status to authorized browsers and SHALL record phase timings.

#### Scenario: Status reaches the browser
- **WHEN** a worker reports `running` for a task
- **THEN** connected browsers with at least `observe` tier SHALL receive the updated task state

#### Scenario: Failure carries a code
- **WHEN** a task fails while fetching the bundle
- **THEN** the task SHALL show state `failed` with the reported code and the slot SHALL be freed

### Requirement: Delegated tasks can be stopped
A stop request for a delegated task SHALL send `worker_stop`; the task SHALL end `stopped` after the worker's final return and cleanup, or `lost` if the worker does not confirm within the stop timeout.

#### Scenario: Stop with final return
- **WHEN** the user stops a running delegated task with a new commit on `pi/<taskId>`
- **THEN** `refs/worker/<taskId>` SHALL contain that commit and the task SHALL end `stopped` with its slot freed

#### Scenario: Stop while worker offline
- **WHEN** a stop is requested for a task whose worker is offline
- **THEN** the stop SHALL be queued and delivered on reconnect

### Requirement: Returned work is reviewable on the host
For a task with `refs/worker/<taskId>`, the server SHALL offer diff-stat, merge into the source branch, push and PR creation operating on the host repo against that ref, with the same tiers as the corresponding worktree routes. These routes SHALL be served under `/api/worker-tasks/` and SHALL refuse worker devices. The pushed branch name SHALL default to `pi/<taskId>`.

#### Scenario: Diff-stat of a returned task
- **WHEN** a client requests the diff-stat of a returned task
- **THEN** the result SHALL equal `git diff --stat refs/worker-snap/<taskId> refs/worker/<taskId>` on the host repo

#### Scenario: Push publishes the task branch
- **WHEN** a `control` client pushes a returned task
- **THEN** the server SHALL push `refs/worker/<taskId>` to the remote as `pi/<taskId>` without checking it out

#### Scenario: No return yet
- **WHEN** a review operation targets a task with no return
- **THEN** the server SHALL answer 409 `no_return`

### Requirement: Operator sets a project's image and required tools
An operator with tier `operate` SHALL be able to set a container image and a list of required tools per repository. The server SHALL send them with each spawn for that repository. Values in the repository SHALL NOT select an image.

#### Scenario: Project image sent with the spawn
- **WHEN** a repository has an image and required tools set and a task is delegated
- **THEN** `worker_spawn` SHALL carry both

#### Scenario: Unset project
- **WHEN** a repository has no setting
- **THEN** the worker SHALL use its default image

### Requirement: Bundle store is bounded
Spawn bundles SHALL be deleted once the worker confirms its fetch or the task ends, and an unconfirmed bundle SHALL be deleted after its TTL. Snapshot and return refs of a task SHALL be deleted when the task is removed by the user.

#### Scenario: Bundle collected after fetch
- **WHEN** the worker reports `starting` for a task
- **THEN** that task's spawn bundle file SHALL no longer exist

#### Scenario: Task removal deletes refs
- **WHEN** the user removes a finished task
- **THEN** `refs/worker-snap/<taskId>` and `refs/worker/<taskId>` SHALL no longer exist in the host repo

### Requirement: The dashboard shows workers and delegated sessions
Settings SHALL list paired workers with online state, used/total slots, runtimes and running tasks. A delegated session's card SHALL show a badge naming its worker and SHALL appear under the source folder (the host cwd), and its stop action SHALL stop the delegated task.

#### Scenario: Worker list
- **WHEN** a user opens Settings › Workers with two paired workers, one online with 1 of 2 slots used
- **THEN** both SHALL be listed, the online one showing `1/2` and its task

#### Scenario: Delegated session card
- **WHEN** a delegated session registers
- **THEN** its card SHALL appear in the source folder with a `worker <id>` badge

#### Scenario: Stop from the card
- **WHEN** the user stops a delegated session from its card
- **THEN** the server SHALL stop the delegated task as specified for task stop

### Requirement: Worker operations are observable
The server SHALL log worker connect, disconnect, hello, spawn, return and stop events with worker id, task id, sizes and durations, and SHALL never log bearers, tickets or bundle contents.

#### Scenario: Spawn timing logged
- **WHEN** a delegated spawn completes
- **THEN** a log line SHALL record task id, worker id, bundle bytes and snapshot, bundle and worker-prepare durations

#### Scenario: No secrets in logs
- **WHEN** a worker connects with a ticket
- **THEN** no log line SHALL contain the ticket or the device bearer
