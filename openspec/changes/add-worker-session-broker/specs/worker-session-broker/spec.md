# worker-session-broker

## Purpose

Lets dashboard features that touch a session's cwd, processes or ports work for sessions that run in a remote worker's task container. The server resolves the session locality and sends the operation to a broker in the worker daemon. Local sessions keep their existing behaviour.

## ADDED Requirements

### Requirement: Session locality is resolved before any cwd, PID or port access
Before it touches a session's files, processes or ports, the server SHALL resolve the session's locality as one of:
- `local`
- `worker`, with worker id, task id, task generation and worktree path
- `remote` (a foreign device)

A request naming a session id SHALL resolve through the session ↔ task binding. A request naming only a cwd SHALL resolve to `worker` when the cwd is inside a known task worktree path, before any host filesystem check.

#### Scenario: Local session unchanged
- **WHEN** a request targets a session with no worker task binding and no remote origin
- **THEN** the locality SHALL be `local` and the request SHALL run the existing host code path with identical results

#### Scenario: Worker cwd wins over a same-named host path
- **GIVEN** the dashboard host also runs a worker daemon, so `<workerHome>/tasks/T` exists on the host filesystem
- **WHEN** a file request names cwd `<workerHome>/tasks/T/src`
- **THEN** the locality SHALL be `worker` for task T and the host filesystem SHALL NOT be read

#### Scenario: Foreign remote device keeps its refusals
- **WHEN** a request targets a session registered from a paired device that is not a worker task
- **THEN** the locality SHALL be `remote` and the existing refusal behaviour SHALL apply unchanged

### Requirement: Worker broker operations are gated by a feature flag and a worker capability
Broker operations SHALL run only when the server setting `worker.broker.enabled` is true and the worker advertised `broker: 1` in `worker_hello`. Otherwise every broker-backed request for a worker session SHALL fail fast with code `worker_broker_disabled` or `worker_unsupported`, and local sessions SHALL be unaffected.

#### Scenario: Flag off
- **WHEN** `worker.broker.enabled` is false and the client opens a file of a worker session
- **THEN** the response SHALL carry code `worker_broker_disabled` and no frame SHALL be sent to the worker

#### Scenario: Older worker
- **WHEN** the owning worker's hello lacks the `broker` capability
- **THEN** broker-backed requests SHALL fail with `worker_unsupported` and the UI SHALL show the "Not available on worker" state

### Requirement: Broker requests and responses use additive worker-protocol frames
The control channel SHALL carry these frames:
- `worker_broker_request {reqId, taskId, generation, op, args, deadlineMs}` (server → worker)
- `worker_broker_response {reqId, ok, result?, code?, message?}` (worker → server)
- `worker_broker_progress {reqId, seq, items}` (worker → server)
- `worker_broker_cancel {reqId}` (server → worker)

Every frame SHALL carry `v`. No control frame SHALL exceed 64 KiB.

#### Scenario: Small result inline
- **WHEN** a `fs.read` result is at most 256 KiB
- **THEN** it SHALL be returned inside `worker_broker_response`

#### Scenario: Unknown op
- **WHEN** a worker receives an op it does not implement
- **THEN** it SHALL answer `ok: false` with code `worker_unsupported`

### Requirement: Bulk broker bodies travel over owner-only HTTP
- A result larger than 256 KiB SHALL be uploaded by the worker to `POST /api/worker/broker/:reqId/result`.
- A write payload SHALL be fetched by the worker from `GET /api/worker/broker/:reqId/payload`.

Both routes SHALL accept only the worker-device bearer of the worker the request was issued to, and only while the request is pending. Bodies SHALL be streamed, never buffered whole.

#### Scenario: Large file streams to the browser
- **WHEN** the client reads a 50 MiB file of a worker session
- **THEN** the worker SHALL upload it to the result route and the server SHALL pipe it to the client response without holding the whole body in memory

#### Scenario: Foreign worker refused
- **WHEN** a worker posts to the result route of a request issued to another worker
- **THEN** the server SHALL answer 404 and SHALL NOT reveal whether the request exists

### Requirement: Worker-side containment confines every file operation to the task worktree
The worker SHALL check every `fs.*` path against the real path of the task worktree root before it acts, and again on the opened handle. Symlinks resolving outside the root SHALL be refused. The repo cache, secrets file, other tasks' worktrees and the worker home SHALL never be reachable. A refusal SHALL use code `outside_worktree`.

#### Scenario: Symlink escape refused
- **GIVEN** the agent created `link -> /home/worker/.pi-worker/secrets` inside the worktree
- **WHEN** the client reads `link`
- **THEN** the worker SHALL answer `outside_worktree` and no bytes SHALL be returned

#### Scenario: Swapped path after check
- **WHEN** a path component is replaced by a symlink between the containment check and the open
- **THEN** the worker SHALL detect the mismatch on the opened handle and refuse the read

### Requirement: File operations on worker sessions mirror the local routes
For worker sessions, `fs.read`, `fs.list`, `fs.stat`, `fs.write` and `fs.grep` SHALL serve the existing routes with the same response shapes, tiers and caps as the local path:
- file routes: `/api/file*`, `/api/file/write`, `/api/file/write-binary`, `/api/session-file`
- content search: `/api/grep`

`fs.write` SHALL be atomic (temp file + rename in the same directory). Grep matches SHALL stream as progress batches.

#### Scenario: Atomic write
- **WHEN** the client writes a file of a worker session and the worker dies mid-write
- **THEN** the target file SHALL hold either the old or the new content, never a partial one

#### Scenario: Grep streams early results
- **WHEN** a content search on a worker cwd finds matches
- **THEN** the first matches SHALL reach the client before the search completes

### Requirement: Git reads for worker sessions run inside the task container
`git.exec` SHALL accept only an allowlist of read verbs: `status`, `diff`, `diff --numstat`, `log`, `show`, `rev-parse`, `branch --list`, `ls-files`, `merge-base`. It SHALL run them inside the task's container with external diff, textconv, fsmonitor and pager disabled. No git command SHALL run on the worker host against a task worktree on behalf of the broker. Git mutations from the git panel SHALL be refused with `worker_unsupported`.

#### Scenario: Status served
- **WHEN** the git panel requests status for a running worker session
- **THEN** the result SHALL come from `git status` executed in that task's container

#### Scenario: Mutation refused
- **WHEN** the client posts `/api/git/commit` for a worker session cwd
- **THEN** the server SHALL answer `worker_unsupported` and the worker SHALL not be asked

#### Scenario: Container stopped
- **WHEN** a git read is requested for a worker task whose container is not running
- **THEN** the response SHALL carry code `worker_task_not_running`

### Requirement: Terminals for worker sessions are exec TTYs in the task container
`term.open` SHALL be accepted only at tier `operate`. It SHALL create an exec TTY in the task container as the container user, in the session cwd. Its bytes SHALL flow over a dedicated stream `/ws/worker/stream/:streamId`. Resize and close SHALL be forwarded. A stream id SHALL be single-use, bound to the issuing worker, and expire 10 s after issue if unopened.

#### Scenario: Open and echo
- **WHEN** an operator opens a terminal on a worker session and types a character
- **THEN** the shell in the task container SHALL receive it and its echo SHALL reach the browser terminal

#### Scenario: Stream id replay refused
- **WHEN** a second WebSocket upgrade presents an already-used stream id
- **THEN** the server SHALL refuse the upgrade

### Requirement: Terminal output applies back-pressure end to end
The worker SHALL stop reading from the exec TTY when its stream's buffered amount exceeds 1 MiB, and SHALL resume below 256 KiB. The server SHALL apply its existing terminal output buffering and replay to worker terminals unchanged.

#### Scenario: Flood does not grow memory without bound
- **WHEN** a command in a worker terminal writes output faster than the browser consumes it
- **THEN** worker and server memory for that terminal SHALL stay bounded and output SHALL resume once the browser drains

### Requirement: Port forwarding reaches only the task container's loopback
`port.forward` SHALL connect only to `127.0.0.1` or `::1` inside the task container. It SHALL use a connector running in the container and carry raw TCP bytes over a dedicated stream per upstream connection. The preview proxy SHALL apply its existing capability, sandbox and tier rules to the forwarded upstream unchanged.

#### Scenario: Dev server in container previewed
- **WHEN** the agent in a worker container serves on `127.0.0.1:5173` and the user confirms the preview chip
- **THEN** the preview SHALL load through the existing preview proxy with the content served by the container

#### Scenario: Non-loopback refused
- **WHEN** a forward to `10.0.0.5:80` is requested for a worker session
- **THEN** it SHALL be refused and no connection SHALL be made from the worker or container

### Requirement: Worker session history survives container removal
The worker SHALL mount a per-task sessions directory `<workerHome>/sessions/<taskId>` as the container's pi sessions directory. After the task stops, it SHALL keep that directory and the `pi/<taskId>` branch until the retention time (`worker.broker.sessionRetention`, default 7 days). The server task store SHALL record the session id, session file path, generation, `resumable` and `retainUntil`.

#### Scenario: History kept after stop
- **WHEN** a worker task stops
- **THEN** `<workerHome>/sessions/<taskId>` SHALL still exist and the task SHALL be reported resumable until `retainUntil`

#### Scenario: Server restart lists ended worker sessions
- **WHEN** the server restarts after a worker session ended
- **THEN** the session SHALL be listed from the task store with its retained transcript, without scanning the host sessions directory

### Requirement: Worker sessions are force-killed on their worker
`proc.kill` SHALL first send SIGTERM to pi in the task container. If pi is still running after 2 s, it SHALL run `stop` with a 5 s timeout, then `kill`. Before it reports, it SHALL make the task's final return. It SHALL report success only after the container is confirmed gone.

#### Scenario: Ladder escalates
- **WHEN** pi ignores SIGTERM
- **THEN** the worker SHALL escalate to stop and then kill, make the final return, and report `success: true, forced: true`

#### Scenario: Worker offline
- **WHEN** a force-kill is requested while the owning worker is disconnected
- **THEN** the result SHALL be `success: false` with code `worker_offline` and the session SHALL NOT be marked ended

### Requirement: Spawns inherit worker locality from their parent
A server-side spawn without a target SHALL target the parent's worker when its parent session or cwd resolves to `worker` locality. This covers plugin `spawnSession`, the agent-teams driver, automation actions and the MCP spawn tool. Its base SHALL be the parent's latest returned head. An explicit `local` target with a worker cwd SHALL be refused with `worker_cwd_not_local`. An explicit worker target SHALL be honoured.

#### Scenario: Plugin spawn from a worker session
- **WHEN** a plugin calls `spawnSession` with the cwd of a worker session and no target
- **THEN** the new session SHALL run as a task on the same worker, based on `refs/worker/<parentTaskId>`

#### Scenario: Explicit local with worker cwd
- **WHEN** a spawn names target `local` and a worker task cwd
- **THEN** it SHALL be refused with `worker_cwd_not_local` and nothing SHALL be spawned on the host

### Requirement: Plugins access session cwds through a locality-aware facade
The plugin server context SHALL expose `cwdAccess(sessionId | cwd)`. It SHALL return:
- the locality;
- `readFile`, `list` and `stat`;
- `writeFile`, which requires the plugin's existing cwd write admission;
- an allowlisted git read.

Each call SHALL apply the same containment, tiers and audit as the matching route. `writeFile` and the git read on a worker locality SHALL go through the broker.

#### Scenario: Flow file opened on a worker session
- **WHEN** the flows plugin opens a flow file of a worker session through `cwdAccess`
- **THEN** the content SHALL come from the worker broker

#### Scenario: Unmigrated plugin
- **WHEN** a plugin reads a worker cwd with host filesystem calls instead of `cwdAccess`
- **THEN** it SHALL see no host file, and the dashboard SHALL show that plugin's panel as "Not available on worker" when the plugin declares no `cwdAccess` support

### Requirement: Broker failures produce explicit client states
A broker-backed request for a worker session SHALL fail as follows:
- worker disconnected: `worker_offline` at once, with pending requests rejected;
- deadline passed: `worker_op_timeout`, sending `worker_broker_cancel` (default deadlines: fs 10 s, grep 10 s, git 30 s, term.open 10 s);
- task generation mismatch: `stale_task`.

The client SHALL render each as a recoverable state, never as a generic error.

#### Scenario: Worker drops mid-read
- **WHEN** the control channel of the owning worker closes while a file read is pending
- **THEN** the client SHALL receive `worker_offline` without waiting for the deadline

#### Scenario: Stale handle after resume
- **WHEN** a request carries generation 1 for a task that was resumed as generation 2
- **THEN** the worker SHALL answer `stale_task` and the client SHALL refetch

### Requirement: Unsupported features show a "Not available on worker" state
For a worker session, the client SHALL show a "Not available on worker" state with a one-line reason in place of the feature. This covers the KB panel, CodeGraph panel, automation file triggers, MCP client live list, open-in-system, code-server `/editor/`, macOS-only tools, and git mutations. Requests behind these features SHALL fail with code `worker_unsupported` and SHALL NOT touch the host filesystem.

#### Scenario: Open in system on a worker file
- **WHEN** a user views a file of a worker session
- **THEN** the open-in-system action SHALL be replaced by the unavailable state and `/api/open-in-system` SHALL answer `worker_unsupported` for that path

### Requirement: Broker operations are audited and measured
The server SHALL log one structured audit line per broker operation. The line SHALL include worker id, task id, op, principal, tier, outcome, duration and bytes. It SHALL include paths only relative to the worktree, and never file contents or terminal input. The server SHALL export latency and outcome metrics per op.

#### Scenario: Audit line per op
- **WHEN** an operator reads a file and opens a terminal on a worker session
- **THEN** two audit lines SHALL be written, and neither SHALL contain file bytes or keystrokes

### Requirement: Broker latency budgets hold on a LAN
On a LAN (RTT ≤ 5 ms) with a warm worker:
- file read p50 SHALL be ≤ 150 ms for files up to 256 KiB;
- terminal keystroke echo p50 SHALL be ≤ 100 ms;
- the first grep result SHALL arrive within 500 ms.

#### Scenario: Budget gate
- **WHEN** the opt-in E2E harness runs the broker benchmark against a docker worker
- **THEN** each measured p50 SHALL be within its budget
