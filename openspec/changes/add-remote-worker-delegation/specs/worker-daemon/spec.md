# Spec Delta

## Purpose

Defines the per-machine `pi-dashboard-worker` daemon that pairs with a dashboard, runs delegated pi sessions in isolated containers on git worktrees, relays their dashboard traffic without exposing credentials, and returns their commits.

## ADDED Requirements

### Requirement: Worker pairs as a worker device and pins the server
`pi-dashboard-worker pair <url>` SHALL obtain a paired-device bearer of kind `worker` and tier `operate` through the dashboard's pairing approval, and SHALL record the server's Ed25519 fingerprint proven by the identity challenge. The bearer SHALL be stored in a file readable only by the owning user.

#### Scenario: Successful pairing
- **WHEN** the operator approves the worker's pairing request
- **THEN** the worker SHALL store the bearer with mode 0600 and the server fingerprint in its state

#### Scenario: Headless pairing with an issued token
- **WHEN** `pair <url> --token-file <f>` is given a token minted by `pi-dashboard token create --kind worker`
- **THEN** the worker SHALL show the server fingerprint proven by the challenge and store it only after the user confirms or passes `--fingerprint <fp>` matching it

#### Scenario: Pinned server proof required
- **WHEN** the daemon starts and the server cannot answer the identity challenge for the pinned fingerprint
- **THEN** the daemon SHALL NOT send the bearer to that server and SHALL report `server_identity_mismatch`

### Requirement: Worker keeps one control channel with reconnect
The daemon SHALL mint a `worker` ticket, open `/ws/worker`, send `worker_hello`, send `worker_heartbeat` at the interval in `worker_hello_ack`, and on any disconnect reconnect with exponential backoff capped at 30 s plus jitter. Running tasks SHALL keep running while disconnected.

#### Scenario: Reconnect after network loss
- **WHEN** the control socket drops while a task runs
- **THEN** the container SHALL keep running and the daemon SHALL reconnect, re-sending `worker_hello` listing that task

#### Scenario: Revoked worker stops retrying credentials
- **WHEN** ticket minting answers 401 or 403 because the device was revoked
- **THEN** the daemon SHALL stop reconnecting and report `device_revoked`

#### Scenario: Expired worker asks for pairing
- **WHEN** ticket minting answers 401 `device_expired`
- **THEN** the daemon SHALL stop reconnecting and `status` SHALL report `device_expired` and say to pair again

### Requirement: Credential-carrying requests refuse redirects
The daemon and its relay SHALL NOT follow a redirect on any request that carries a credential. A 3xx response SHALL fail with `redirect_refused`, and the credential SHALL NOT be sent to the redirect target. A WebSocket upgrade answered with any status other than 101 SHALL fail.

#### Scenario: Ticket mint redirected
- **WHEN** `POST /api/ws-ticket` is answered with 307 to another origin
- **THEN** the daemon SHALL report `redirect_refused` and the other origin SHALL receive no request

#### Scenario: Bundle transfer redirected
- **WHEN** a bundle download or return upload is answered with a 3xx
- **THEN** the daemon SHALL fail that transfer and SHALL NOT send the bearer or the bundle to the target

### Requirement: Worker advertises capacity, runtimes and cache heads
`worker_hello` SHALL report configured slots, available runtimes detected at start (`docker`, `podman`), OS/arch, live task ids, and per repo cache at most 64 heads ordered by most recent committer date.

#### Scenario: Runtime detection
- **WHEN** only `podman` is installed on the worker machine
- **THEN** the hello SHALL advertise runtimes `["podman"]`

#### Scenario: No runtime available
- **WHEN** neither docker nor podman is usable
- **THEN** the daemon SHALL advertise zero slots and `status` SHALL say why

### Requirement: Worker prepares a task worktree from its repo cache
On `worker_spawn` the daemon SHALL fetch the task bundle into the bare cache `<workerHome>/cache/<repoKey>.git` (creating it with `git init --bare` when absent) and add a worktree `<workerHome>/tasks/<taskId>` on new branch `pi/<taskId>` at the snapshot commit.

#### Scenario: Warm task preparation
- **WHEN** the cache already holds the snapshot's parent and the bundle is a delta
- **THEN** fetch SHALL complete without re-downloading history and the worktree SHALL contain the snapshot tree

#### Scenario: Cache corrupted
- **WHEN** fetching into the cache fails a `git fsck`-class integrity error
- **THEN** the daemon SHALL quarantine that cache, report `cache_corrupt`, and advertise no heads for that repo key on the next hello

#### Scenario: Warm spawn budget
- **WHEN** a warm task is spawned for this monorepo on the reference machine
- **THEN** the time from `worker_spawn` to `running` SHALL be at most 5 s

### Requirement: Tasks run in an isolated YOLO container
Each task SHALL run in its own docker or podman container as a non-root user with `--init`, cpu and memory limits, no container-runtime socket, the worktree and cache mounted path-identically, and the agent in YOLO mode (`PI_DASHBOARD_GRANT_YOLO=unscoped`, `PI_DASHBOARD_AGENT_PATH_GATE=off`, short `ask_user` timeout).

#### Scenario: Container hardening
- **WHEN** a task container is inspected
- **THEN** it SHALL run as non-root, have `--init`, have cpu and memory limits, and mount no docker or podman socket

#### Scenario: Git hooks and identity
- **WHEN** the agent commits inside the container
- **THEN** no repository hook SHALL run and the commit SHALL carry the injected author `pi-agent (<taskId>)` and committer `pi-worker <workerId>`

#### Scenario: LFS pointers are not smudged
- **WHEN** the repository uses git LFS
- **THEN** worktree creation SHALL succeed with pointer files (`GIT_LFS_SKIP_SMUDGE=1`)

### Requirement: Containers hold no dashboard credential
The container SHALL receive `PI_DASHBOARD_TOKEN=relay-placeholder` and dashboard URLs pointing at its worker relay only. Model-provider secrets SHALL be delivered as 0600 file mounts, never as environment variables or command-line arguments.

#### Scenario: Inspect shows no secret
- **WHEN** `docker inspect` (or `podman inspect`) is run on a task container
- **THEN** no environment variable or argument SHALL contain the worker bearer or a provider key

### Requirement: Task containers have default-deny egress
A task container SHALL reach only its relay and its egress proxy. The proxy SHALL allow only exact `host:port` entries from the worker's allowlist, which defaults to the configured model provider hosts and which only the worker's operator can extend. It SHALL refuse IP literals and names that resolve to loopback, private or link-local addresses.

#### Scenario: Host and local network blocked
- **WHEN** a task container connects to the worker machine, its local network or an internet host directly
- **THEN** the connection SHALL fail

#### Scenario: Only listed hosts through the proxy
- **WHEN** a task container asks the proxy for a host that is not listed
- **THEN** the proxy SHALL answer 403 and the daemon SHALL log the host

#### Scenario: Isolation not proven
- **WHEN** the start-up probe container can reach the worker machine
- **THEN** the daemon SHALL advertise zero slots with reason `egress_not_isolated`

### Requirement: Worker checks the project image before the agent starts
The worker SHALL run only its default image or an image its operator allowed. Before reporting `running` it SHALL check that the image provides `pi`, the bridge and every required tool of the task.

#### Scenario: Image not allowed
- **WHEN** a spawn names an image the worker's operator did not allow
- **THEN** the task SHALL fail with `image_not_allowed` and nothing SHALL be pulled

#### Scenario: Missing tool
- **WHEN** a task requires `python3` and the image has none
- **THEN** the task SHALL fail with `toolchain_missing` naming `python3`, before any prompt is sent

### Requirement: Worker home is writable by the agent user
On `start` the daemon SHALL verify that the container user can write under `<workerHome>`, and SHALL exit with `worker_home_not_writable` when it cannot.

#### Scenario: Work folder not reachable
- **WHEN** `<workerHome>` lies below a directory the container user cannot enter
- **THEN** `start` SHALL exit non-zero with `worker_home_not_writable`

### Requirement: Relay forwards only the bridge's dashboard calls
Each task SHALL get its own relay endpoint (on Linux reachable only from that task's container network, elsewhere a loopback TCP port). The relay SHALL forward `POST /api/ws-ticket` with the worker bearer substituted and forward the bridge WebSocket to the dashboard's `/ws/bridge`. Every other request SHALL be answered 403 `relay_path_not_allowed`.

#### Scenario: Bridge registers through the relay
- **WHEN** the containerized bridge mints a ticket and dials its relay
- **THEN** the session SHALL register on the dashboard with the task's spawn token

#### Scenario: Other API refused
- **WHEN** the container calls `POST /api/session/spawn` or any `GET /api/*` through the relay
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed` and forward nothing

#### Scenario: Ticket scope limited to bridge
- **WHEN** the container asks the relay for a ticket of a scope other than `bridge`
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed`

#### Scenario: Relay isolated per task on Linux
- **WHEN** on a Linux worker one task's container tries to reach another task's relay endpoint
- **THEN** the connection SHALL fail because the endpoint is not on its network

### Requirement: Worker returns task commits
The daemon SHALL watch `pi/<taskId>` and, after each new commit and on stop, upload a bundle of `<snapshot>..pi/<taskId>` via the return route, then send `worker_return_ready` with the returned head. Uploads SHALL be retried with backoff until the server acknowledges or the task is removed.

#### Scenario: Commit triggers return
- **WHEN** the agent commits on `pi/<taskId>`
- **THEN** the daemon SHALL upload a return bundle within one watch interval

#### Scenario: Return while disconnected
- **WHEN** a commit happens while the server is unreachable
- **THEN** the return SHALL be uploaded after reconnect and no commit SHALL be lost

### Requirement: Stop cleans up the task
On `worker_stop`, or when the container exits, the daemon SHALL make a final return, remove the container, remove the worktree, keep the repo cache, report `stopped`, and free the slot.

#### Scenario: Stop releases the slot
- **WHEN** a running task is stopped
- **THEN** the container and `<workerHome>/tasks/<taskId>` SHALL no longer exist, the cache SHALL remain, and the next hello SHALL report one more free slot

#### Scenario: Container crash
- **WHEN** the task container exits unexpectedly
- **THEN** the daemon SHALL make a final return and report `failed` with code `container_exited`

### Requirement: Worker state survives daemon restart
The daemon SHALL persist its identity, server pin, slots and live tasks under `<workerHome>`. On restart it SHALL re-adopt task containers that still run, clean up containers and worktrees of tasks it no longer tracks, and report live tasks in its hello.

#### Scenario: Restart re-adopts running task
- **WHEN** the daemon restarts while a task container is running
- **THEN** the task SHALL be reported in the next hello and its relay SHALL be re-established

#### Scenario: Orphan container removed
- **WHEN** a container labelled as this worker's task is found for a task not in local state
- **THEN** the daemon SHALL remove it and its worktree

### Requirement: Worker CLI
`pi-dashboard-worker` SHALL provide `pair <url>`, `start [--slots N] [--runtime docker|podman] [--allow-egress <host:port>] [--allow-image <ref>]` and `status`. `status` SHALL print pairing target and fingerprint, connection state, slots, tasks and cached repo keys, and SHALL work while the daemon is stopped.

#### Scenario: Status without daemon
- **WHEN** `pi-dashboard-worker status` runs and no daemon is running
- **THEN** it SHALL print the persisted pairing and state with connection `stopped` and exit 0

#### Scenario: Start without pairing
- **WHEN** `pi-dashboard-worker start` runs before any pairing
- **THEN** it SHALL exit non-zero with a message to run `pair` first
