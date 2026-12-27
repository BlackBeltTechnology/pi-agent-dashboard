# Spec Delta

## Purpose

Defines the per-machine `pi-dashboard-worker` daemon that pairs with a dashboard, runs delegated pi sessions in isolated containers on git worktrees, relays their dashboard traffic without exposing credentials, and returns their commits.

## ADDED Requirements

### Requirement: Worker pairs as a worker device and pins the server
`pi-dashboard-worker pair <url> --token-file <f>` SHALL take a bearer of kind `worker` issued by the dashboard operator, and SHALL record the server's Ed25519 fingerprint proven by the identity challenge. The bearer SHALL be stored in a file readable only by the owning user.

#### Scenario: Successful pairing
- **WHEN** `pair` runs with a valid worker token and the server proves its identity
- **THEN** the worker SHALL store the bearer with mode 0600 and the server fingerprint in its state

#### Scenario: Headless pairing with an issued token
- **WHEN** `pair <url> --token-file <f>` is given a token minted by `pi-dashboard token create --kind worker`
- **THEN** the worker SHALL show the server fingerprint proven by the challenge and store it only after the user confirms or passes `--fingerprint <fp>` matching it

#### Scenario: Unencrypted origin refused
- **WHEN** `pair http://dash.example.com` is run
- **THEN** it SHALL exit non-zero with `insecure_origin` and SHALL NOT send the bearer
- **AND** `http:` SHALL be accepted only for loopback and tailnet addresses

#### Scenario: Certificate checks switched off
- **WHEN** the daemon starts with `NODE_TLS_REJECT_UNAUTHORIZED=0`
- **THEN** it SHALL exit with `tls_verification_disabled` and SHALL NOT send the bearer

#### Scenario: Pinned server proof required
- **WHEN** the daemon starts and the server cannot answer the identity challenge for the pinned fingerprint
- **THEN** the daemon SHALL NOT send the bearer to that server and SHALL report `server_identity_mismatch`

### Requirement: Worker keeps one control channel with reconnect
The daemon SHALL mint a `worker` ticket, open `/ws/worker`, send `worker_hello`, send `worker_heartbeat` at the interval in `worker_hello_ack`, and on any disconnect reconnect with exponential backoff capped at 30 s plus jitter. Running tasks SHALL keep running while disconnected.

#### Scenario: Reconnect after network loss
- **WHEN** the control socket drops while a task runs
- **THEN** the container SHALL keep running and the daemon SHALL reconnect, re-sending `worker_hello` listing that task

#### Scenario: Revoked worker stops retrying credentials
- **WHEN** ticket minting answers with the code `device_revoked`
- **THEN** the daemon SHALL stop reconnecting and report `device_revoked`
- **AND** it SHALL stop its task containers and keep their task folders

#### Scenario: Server does not know the worker
- **WHEN** the server was downgraded and refuses the bearer without a worker code
- **THEN** the daemon SHALL report `server_refused`, keep its task containers running and retry at a slow interval

#### Scenario: Expired worker asks for pairing
- **WHEN** ticket minting answers 401 `device_expired`
- **THEN** the daemon SHALL stop reconnecting and `status` SHALL report `device_expired` and say to pair again

### Requirement: Requests to the server refuse redirects
The daemon and its relay SHALL NOT follow a redirect on the identity challenge or on any request that carries a credential. A 3xx response SHALL fail with `redirect_refused`, and the credential SHALL NOT be sent to the redirect target. A WebSocket upgrade answered with any status other than 101 SHALL fail.

#### Scenario: Ticket mint redirected
- **WHEN** `POST /api/worker/ticket` is answered with 307 to another origin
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
On `worker_spawn` the daemon SHALL fetch the base bundle, when there is one, into the bare cache `<workerHome>/cache/<repoKey>.git` (creating it with `git init --bare` when absent) and create a separate task repository `<workerHome>/tasks/<taskId>` that borrows the cache's objects, fetch the snapshot bundle only there, and start on new branch `pi/<taskId>` at the snapshot commit, or at a later commit in that bundle when another requirement names one.

#### Scenario: Warm task preparation
- **WHEN** the cache already holds the snapshot's parent and the bundle is a delta
- **THEN** fetch SHALL complete without re-downloading history and the worktree SHALL contain the snapshot tree

#### Scenario: Cache corrupted
- **WHEN** fetching into the cache fails a `git fsck`-class integrity error
- **THEN** the daemon SHALL report `cache_corrupt`, advertise no heads for that repo key, and use a new cache for later tasks
- **AND** running tasks that borrow the old cache SHALL still be able to return their commits

#### Scenario: Warm spawn budget
- **WHEN** a warm task is spawned for this monorepo on the reference machine
- **THEN** the time from `worker_spawn` to `running` SHALL be at most 5 s

### Requirement: Agent-writable repositories never run code on the worker machine
Containers SHALL get the repository cache read-only and only their own task repository writable. After a task container has started, the daemon SHALL NOT run git against that task repository on the worker machine; branch reads and bundle creation SHALL run in a container without more access than the task had. Cleanup SHALL NOT run git and SHALL NOT follow symlinks.

#### Scenario: Agent plants a hook
- **WHEN** an agent writes an executable `post-checkout` hook and a `core.fsmonitor` command into its task repository
- **THEN** neither SHALL run on the worker machine during return, stop, cleanup or a later task

#### Scenario: Agent writes to the cache
- **WHEN** an agent tries to change a file in the repository cache
- **THEN** the write SHALL fail

### Requirement: Tasks run in an isolated YOLO container
Each task SHALL run in its own docker or podman container as a non-root user with `--init`, no added capabilities, cpu, memory and process limits, no container-runtime socket, the task repository and the read-only cache mounted path-identically, and the agent in YOLO mode (`PI_DASHBOARD_GRANT_YOLO=unscoped`, `PI_DASHBOARD_AGENT_PATH_GATE=off`, short `ask_user` timeout).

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
A task container SHALL reach only its relay and its egress proxy. The proxy SHALL allow only exact `host:port` entries from the worker's allowlist, which defaults to the configured model provider hosts and which only the worker's operator can extend. It SHALL refuse IP literals and names that resolve to loopback, private, link-local, tailnet or other non-public addresses.

#### Scenario: No known provider host
- **WHEN** `start` finds no known provider in the secrets file, and neither `--allow-egress` nor another option that a requirement allows for this was given
- **THEN** it SHALL exit with `no_provider_host` and name the variables it did not recognise

#### Scenario: Host and local network blocked
- **WHEN** a task container connects to the worker machine, its local network or an internet host directly
- **THEN** the connection SHALL fail

#### Scenario: Agent uses the proxy without setup
- **WHEN** the agent in a task container calls its configured model provider
- **THEN** the request SHALL go through the egress proxy and SHALL succeed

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
Each task SHALL get its own relay endpoint, reachable from the task container only through a sidecar on that task's network. The relay SHALL answer `POST /api/ws-ticket` for scope `bridge` itself, without contacting the server, and SHALL forward the bridge WebSocket to `/ws/worker/bridge/<taskId>` with a ticket the daemon minted. Every other request that no other requirement allows SHALL be answered 403 `relay_path_not_allowed`.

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

### Requirement: Loopback relay ports require a per-task key
Where the daemon listens on a loopback port for a task, it SHALL close every connection that does not present that task's relay key. The task container SHALL NOT receive the key.

#### Scenario: Unrelated container finds the loopback port
- **WHEN** a container outside the task dials the daemon's loopback port through the runtime's host address
- **THEN** the daemon SHALL close the connection and neither relay nor proxy SHALL serve it

### Requirement: Worker returns task commits
The daemon SHALL watch `pi/<taskId>` and, after each new commit and on stop, upload a bundle of `<snapshot>..pi/<taskId>` via the return route, then send `worker_return_ready` with the returned head. Uploads SHALL be retried with backoff until the server acknowledges or the task is removed.

#### Scenario: Commit triggers return
- **WHEN** the agent commits on `pi/<taskId>`
- **THEN** the daemon SHALL upload a return bundle within one watch interval

#### Scenario: Nothing to return
- **WHEN** a task stops with no commit after the snapshot
- **THEN** no bundle SHALL be uploaded and the task SHALL end `stopped`

#### Scenario: Return while disconnected
- **WHEN** a commit happens while the server is unreachable
- **THEN** the return SHALL be uploaded after reconnect and no commit SHALL be lost

### Requirement: Stop cleans up the task
On `worker_stop`, or when the container exits, the daemon SHALL make a final return, remove the container, its sidecar and its network, keep the repo cache, report `stopped`, and free the slot. It SHALL delete the task repository only after the server acknowledged the return or the user discarded the task.

#### Scenario: Stop releases the slot
- **WHEN** a running task is stopped
- **THEN** the container, sidecar, task network and, once the return is acknowledged, `<workerHome>/tasks/<taskId>` SHALL no longer exist, the cache SHALL remain, and the next hello SHALL report one more free slot

#### Scenario: Server unreachable at stop
- **WHEN** the container exits while the server is unreachable, or the server refuses the final return
- **THEN** the task repository SHALL be kept and the return retried or reported, and no commit SHALL be deleted

#### Scenario: Work outside the task branch
- **WHEN** a task stops with uncommitted files, a stash, new Git LFS files or commits on another branch, or its repository cannot be inspected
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

### Requirement: Worker state survives daemon restart
The daemon SHALL persist its identity, server pin, slots and live tasks under `<workerHome>`. On restart it SHALL re-adopt task containers that still run, clean up containers of tasks it no longer tracks, and report live tasks in its hello.

#### Scenario: Restart re-adopts running task
- **WHEN** the daemon restarts while a task container is running
- **THEN** the task SHALL be reported in the next hello and its relay SHALL be re-established

#### Scenario: Relay works after a daemon restart
- **WHEN** the daemon restarts on a Linux or a loopback-port platform while a task runs
- **THEN** the task's bridge and model calls SHALL work again without a restart of the task container

#### Scenario: Orphan container removed
- **WHEN** a container labelled as this worker's task is found for a task not in local state
- **THEN** the daemon SHALL remove the container and SHALL keep the task repository until its commits are returned or discarded

### Requirement: Worker CLI
`pi-dashboard-worker` SHALL provide `pair <url> --token-file <f> [--fingerprint <fp>]`, `start [--slots N] [--runtime docker|podman] [--secrets-file <f>] [--allow-egress <host:port>] [--allow-image <ref>]` and `status`. `status` SHALL print pairing target and fingerprint, connection state, slots, tasks and cached repo keys, and SHALL work while the daemon is stopped.

#### Scenario: Status without daemon
- **WHEN** `pi-dashboard-worker status` runs and no daemon is running
- **THEN** it SHALL print the persisted pairing and state with connection `stopped` and exit 0

#### Scenario: Secrets file the agent cannot read
- **WHEN** `start --secrets-file` names a 0600 file that the container user cannot read
- **THEN** it SHALL exit non-zero with `secrets_not_readable`

#### Scenario: Default image missing
- **WHEN** `start` runs on a machine without the configured image
- **THEN** it SHALL exit with `image_missing`, print how to build or load it, and pull nothing

#### Scenario: Start without pairing
- **WHEN** `pi-dashboard-worker start` runs before any pairing
- **THEN** it SHALL exit non-zero with a message to run `pair` first

### Requirement: One container cannot exhaust the worker
The daemon SHALL limit each task's relay and proxy connections, the time and output of git calls in containers, and the size of the task folder. Below a minimum of free disk space it SHALL accept no new task.

#### Scenario: Endless git output
- **WHEN** a git call in a task container writes without end
- **THEN** the daemon SHALL end the call and other tasks SHALL continue

#### Scenario: Connection flood
- **WHEN** a container opens connections to its relay and proxy in a loop
- **THEN** connections above the limit SHALL be refused and other tasks SHALL keep theirs

#### Scenario: Task folder too large
- **WHEN** a task folder grows above its limit
- **THEN** the task SHALL be stopped with `disk_limit` and its commits returned

### Requirement: One daemon per worker home
A second daemon on the same `<workerHome>` SHALL exit with `already_running` without contacting the server.

#### Scenario: Started twice
- **WHEN** `start` runs while a daemon already uses that folder
- **THEN** it SHALL exit non-zero and the running daemon SHALL be unaffected
