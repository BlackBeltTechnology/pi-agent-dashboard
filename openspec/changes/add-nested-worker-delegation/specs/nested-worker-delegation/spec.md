# Spec Delta

## Purpose

Lets a running worker task, or a host session, delegate child worker tasks that start from its current worktree state. Children form a bounded tree with clear ownership, lifecycle and result reporting, and containers never hold a dashboard server credential.

## ADDED Requirements

### Requirement: Worker issues a per-task delegation capability
For each task container, the worker SHALL generate a capability of at least 24 random bytes, encoded base64url. It SHALL inject it as `PI_WORKER_CAP`, alongside `PI_WORKER_RELAY` (the relay base URL) and `PI_WORKER_DEPTH` (the task depth). The capability SHALL be known only to that worker, SHALL never be sent to the server, and SHALL be revoked when the task ends.

#### Scenario: Container receives delegation environment
- **WHEN** the worker starts a task container at depth 1
- **THEN** the container environment contains `PI_WORKER_CAP`, `PI_WORKER_RELAY` and `PI_WORKER_DEPTH=1`
- **AND** no frame or HTTP request the worker sends to the server contains the capability value

#### Scenario: Capability revoked at task end
- **WHEN** a task exits and its old capability is presented to the relay
- **THEN** the relay responds 403 with error `bad_capability`

### Requirement: Relay exposes delegate endpoints authenticated by capability
The worker relay SHALL serve `POST /worker/delegate`, `POST /worker/fetch-child` and `GET /worker/children` to task containers. Each request SHALL carry the capability in the `x-pi-worker-cap` header, and the relay SHALL resolve it to exactly one live task. A missing, unknown or revoked capability SHALL get 403 `bad_capability`. The relay's `/api/*` allowlist SHALL stay `POST /api/ws-ticket` only.

#### Scenario: Unknown capability rejected
- **WHEN** a container calls `POST /worker/delegate` with an unknown `x-pi-worker-cap`
- **THEN** the relay responds 403 `bad_capability` and contacts the server for nothing

#### Scenario: Server API still blocked
- **WHEN** a container calls `POST /api/session/spawn` through the relay with a valid capability
- **THEN** the relay responds 403 `relay_path_not_allowed`

### Requirement: Delegate request carries the prompt in a JSON body
`POST /worker/delegate` SHALL accept a JSON body `{prompt, target?, model?, thinking?, requestId?}`. `prompt` SHALL be required and non-empty. `target` SHALL be a worker id or `any` (the default). The relay SHALL reject a body over 64 KiB with 413 and a malformed body with 400. Query-string parameters SHALL NOT be read as the prompt.

#### Scenario: Missing prompt
- **WHEN** a container posts `{}` to `/worker/delegate`
- **THEN** the relay responds 400 and creates no snapshot

#### Scenario: Prompt in query string ignored
- **WHEN** a container posts `/worker/delegate?prompt=hi` with body `{}`
- **THEN** the relay responds 400 because the body has no `prompt`

### Requirement: Worker pre-checks depth before snapshotting
The server SHALL send the nested limits (`maxDepth`, `maxTreeTasks`, delegate rate) in `worker_hello_ack`. Before any snapshot or upload, the worker SHALL reject a delegate request with `depth_exceeded` when the parent's depth plus one is greater than `maxDepth`.

#### Scenario: Depth exceeded caught locally
- **WHEN** a task at depth 2 calls `/worker/delegate` and `maxDepth` is 2
- **THEN** the relay responds 409 `depth_exceeded`
- **AND** no snapshot commit, bundle or server upload is created

### Requirement: Child slot is reserved before upload
The worker SHALL ask the server for a child reservation over its `/ws/worker` channel before snapshotting. The server SHALL check ownership, parent state, depth, tree budget, rate limit and target availability. It SHALL then either return a reserved child task id and target worker, or reject with the specific error code. A reservation SHALL expire if no snapshot arrives within its TTL.

#### Scenario: Tree budget exhausted before upload
- **WHEN** a root tree already has `maxTreeTasks` live tasks and one of them requests a child
- **THEN** the reservation is rejected with `tree_budget_exceeded`
- **AND** the worker creates no snapshot and uploads no bundle

#### Scenario: Reservation expires
- **WHEN** a reservation is not followed by a snapshot upload within its TTL
- **THEN** the server releases the reserved budget and slot
- **AND** a later upload for that child id is rejected with `reservation_expired`

### Requirement: Parent ownership is proven by the calling connection
The server SHALL accept a worker child reservation or snapshot upload only when the parent task is assigned to the authenticated calling worker. It SHALL accept a host-session delegation only from that session's own bridge connection, or from a control-tier REST caller naming a live session that is not worker-backed. Otherwise it SHALL reject with `parent_not_owned_by_worker`.

#### Scenario: Worker spoofs another worker's parent
- **WHEN** worker `machine-2` requests a child for a task assigned to `machine-1`
- **THEN** the server rejects with 403 `parent_not_owned_by_worker`

#### Scenario: REST caller names a worker-backed session as parent
- **WHEN** `POST /api/session/spawn` names as `parentSessionId` a session that runs inside a worker task
- **THEN** the server rejects with 403 `parent_not_owned_by_worker`

### Requirement: Parent must be running to delegate
The server SHALL reject a child reservation with 409 `parent_not_running` when the parent task or parent session is exited, failed, stopping or unknown.

#### Scenario: Stopped parent
- **WHEN** a reservation names a parent task in state `exited`
- **THEN** the server rejects with 409 `parent_not_running`

### Requirement: Tree limits are enforced and configurable
The server SHALL enforce `maxDepth` (default 2, root = 0), `maxTreeTasks` (default 4 live tasks per root tree, counting reservations) and a per-parent delegate rate limit (default 6 per minute). All three SHALL be configurable. Breaches SHALL return `depth_exceeded` (409), `tree_budget_exceeded` (409) or `rate_limited` (429).

#### Scenario: Grandchild of grandchild refused
- **WHEN** a depth-2 task's worker skips its local pre-check and requests a child
- **THEN** the server rejects with `depth_exceeded`

#### Scenario: Rapid delegation throttled
- **WHEN** a parent sends a seventh delegate request within one minute
- **THEN** the request is rejected with 429 `rate_limited`

#### Scenario: Configured limits propagate
- **WHEN** an operator sets `maxDepth` to 3 and a worker reconnects
- **THEN** that worker's `worker_hello_ack` carries `maxDepth` 3

### Requirement: A child task never exceeds its parent's policy
Every task SHALL have a policy that lists its allowed egress hosts and its credential grants. A root task, and a child of a host session, SHALL get the policy of its worker. Any other child SHALL get the intersection of its parent's policy and the target worker's policy, computed by the server. A delegate request SHALL NOT be able to set or widen a policy. The worker SHALL enforce the intersection of the received policy and its own settings.

#### Scenario: Child on a more permissive worker
- **WHEN** a parent limited to `api.anthropic.com:443` delegates to a worker that also allows `registry.npmjs.org:443`
- **THEN** the child's egress proxy SHALL refuse `registry.npmjs.org:443`

#### Scenario: Child on a stricter worker
- **WHEN** the parent has a credential grant that the target worker does not offer
- **THEN** the child SHALL NOT have that grant

#### Scenario: Request tries to widen the policy
- **WHEN** a container posts a delegate body with a `policy` field
- **THEN** the field SHALL have no effect on the child's policy

#### Scenario: Server sends more than the worker allows
- **WHEN** `worker_spawn.policy` names a host outside the worker's own allowlist
- **THEN** the worker SHALL refuse connections to that host

### Requirement: Children run only on workers that can enforce their policy
The server SHALL place a child only on a worker that advertises `taskPolicy` support and shares at least one allowed egress host with the parent. Target `any` SHALL skip other workers. A named target that does not qualify SHALL be refused with 409 `policy_not_satisfiable` and a reason, before any snapshot or upload.

#### Scenario: Outdated worker named as target
- **WHEN** a child is requested on a worker without `taskPolicy` support
- **THEN** the reservation SHALL be rejected with `policy_not_satisfiable` and reason `capability_missing`
- **AND** the parent's worker SHALL create no snapshot

#### Scenario: Any target skips an outdated worker
- **WHEN** target is `any` and only one of two free workers supports `taskPolicy`
- **THEN** the child SHALL run on the supporting worker

### Requirement: Repeated delegate requests create one child
A delegate request SHALL carry a `requestId`; the relay SHALL create one when the caller sends none. For the same parent and `requestId`, the server SHALL return the same child and SHALL NOT use another slot, budget unit or rate unit. The same `requestId` with different content SHALL be refused with 409 `request_id_conflict`. This SHALL hold across a server restart once the child task exists.

#### Scenario: Reply lost after the child started
- **WHEN** the reply to a delegate request is lost and the tool repeats it with the same `requestId`
- **THEN** the same `childTaskId` SHALL be returned and one child SHALL exist

#### Scenario: Same id from another parent
- **WHEN** two parents use the same `requestId`
- **THEN** each SHALL get its own child

#### Scenario: Id reused for other work
- **WHEN** a parent repeats a `requestId` with a different prompt
- **THEN** the request SHALL be refused with `request_id_conflict` and no child SHALL be created

### Requirement: Child starts from the parent's complete worktree state
Before snapshotting, the worker SHALL return the parent's commits to the server. The child snapshot SHALL be one commit whose tree includes the parent's uncommitted and untracked non-ignored files, with the parent HEAD as its parent commit, built without modifying the parent's real index. The worker SHALL upload it as a bundle `childSnap ^parentHead`. The server SHALL verify it and fetch it into `refs/worker-snap/<childTaskId>` in the host repo.

#### Scenario: Uncommitted parent edits reach the child
- **WHEN** a parent with an uncommitted edit to `README.md` and an untracked file `NOTES.md` delegates a child
- **THEN** the child worktree on branch `pi/<childTaskId>` contains both changes
- **AND** the parent's `git status` is unchanged after delegation

#### Scenario: Lineage preserved in host repo
- **WHEN** a child returns commits
- **THEN** `refs/worker-snap/<rootTaskId>` is an ancestor of `refs/worker/<childTaskId>` in the host repo

#### Scenario: Invalid bundle rejected
- **WHEN** an uploaded child bundle fails `git bundle verify` against the host repo
- **THEN** the server rejects the upload, releases the reservation, and creates no host refs

### Requirement: Scheduler prefers the parent's worker for children
When `target` is `any`, the server SHALL place the child on the parent's worker if that worker has a free slot. Otherwise it SHALL use the normal worker selection. When no worker has a free slot, or an explicit target is unknown, offline or full, it SHALL reject with 409 `no_worker_available`.

#### Scenario: Locality preferred
- **WHEN** a task on `machine-1` with a free slot delegates with `target` `any`
- **THEN** the child is assigned to `machine-1`

#### Scenario: Explicit target full
- **WHEN** a delegate names `target` `machine-2` and `machine-2` has no free slot
- **THEN** the request is rejected with `no_worker_available`

### Requirement: Task tree fields are persisted
Each worker task SHALL record `parentId`, `rootId`, `depth`, and `parentSessionId` when its parent is a host session. These fields SHALL survive a server restart. Tasks stored without tree fields SHALL load as roots (`parentId` null, `rootId` = own id, `depth` 0).

#### Scenario: Tree survives restart
- **WHEN** the server restarts while a root and its child are live
- **THEN** the reloaded child still reports its `parentId`, `rootId` and `depth`

#### Scenario: Legacy task loads as root
- **WHEN** a persisted task has no tree fields
- **THEN** it loads with `parentId` null, `rootId` equal to its id and `depth` 0

### Requirement: Stopping a parent stops its descendants
Stopping a task or host session that has live child tasks SHALL stop all of its descendants, deepest first. Each descendant SHALL make its final commit return before its container is removed. A parent that reaches a terminal state on its own SHALL trigger the same cascade.

#### Scenario: Cascade on stop
- **WHEN** an operator stops a root that has a child, which itself has a grandchild
- **THEN** the grandchild stops first, then the child, then the root
- **AND** `refs/worker/<id>` holds each one's final commits

#### Scenario: Cascade on parent crash
- **WHEN** a parent task's container exits unexpectedly
- **THEN** its live children are stopped

### Requirement: Operator can detach a child into a root
The server SHALL provide a detach operation (`POST /api/worker-tasks/:taskId/detach`, and a browser action at tier `control`). It SHALL make the task a root: `parentId` null, `rootId` = own id, depth 0, with its descendants re-based. It SHALL count the detached subtree against its own tree budget and stop reports to the old parent. Detaching a root SHALL be a no-op.

#### Scenario: Detached child survives parent stop
- **WHEN** an operator detaches a child and then stops its former parent
- **THEN** the detached task keeps running

#### Scenario: Budget released on detach
- **WHEN** a child with one grandchild is detached from a tree of four live tasks
- **THEN** the original tree counts two live tasks and the new tree counts two

### Requirement: Parent session receives child reports
When a child task's turn ends, and when it reaches a terminal state, the server SHALL deliver a report to the parent session as a `followUp` prompt. The report SHALL contain the child task id, state, head sha, diffstat against its snapshot, and the child's last assistant message cut to 2 KiB. Detached children SHALL send no reports.

#### Scenario: Child turn completion reported
- **WHEN** a child finishes a turn after committing one file
- **THEN** the parent session receives a follow-up message naming the child id, its head sha and a diffstat with one file

#### Scenario: Busy parent receives report after its turn
- **WHEN** a child report arrives while the parent is mid-turn
- **THEN** the report is delivered after the parent's current turn ends

### Requirement: Parent can fetch a child branch into its worktree
`POST /worker/fetch-child` with `{childTaskId}` SHALL make the branch `pi/<childTaskId>` at the child's latest returned head available in the parent's worktree. It SHALL succeed only when the child's parent is the calling task, and SHALL NOT merge or change the parent's checked-out branch. A child on another worker SHALL be fetched as a bundle from the server.

#### Scenario: Fetch child from another worker
- **WHEN** a parent on `machine-1` fetches a child that ran on `machine-2`
- **THEN** `git log pi/<childTaskId>` in the parent worktree shows the child's returned head
- **AND** the parent's HEAD and index are unchanged

#### Scenario: Fetch of a non-child refused
- **WHEN** a task calls `fetch-child` with the id of a task it did not delegate
- **THEN** the relay responds 403 `parent_not_owned_by_worker`

### Requirement: Agents delegate through a delegate tool
The bridge SHALL register a pi tool `delegate` with actions `spawn` (prompt, target, model, thinking), `fetch` (childTaskId) and `list`. When `PI_WORKER_CAP` and `PI_WORKER_RELAY` are set, the tool SHALL call the relay. Otherwise it SHALL send a delegation request over the bridge connection, making the host session the depth-0 parent. Error codes SHALL be returned to the agent verbatim.

#### Scenario: Container agent delegates
- **WHEN** an agent inside a worker container calls `delegate` with action `spawn` and a prompt
- **THEN** the tool posts to `$PI_WORKER_RELAY/worker/delegate` and returns the child task id

#### Scenario: Host session delegates
- **WHEN** an agent in a local host session calls `delegate` with action `spawn`
- **THEN** a depth-1 worker task is created whose `parentSessionId` is that host session
- **AND** the child starts from a snapshot of the host session's worktree

#### Scenario: Budget error surfaced to agent
- **WHEN** a `delegate` spawn is refused with `tree_budget_exceeded`
- **THEN** the tool result contains the error code `tree_budget_exceeded`

### Requirement: Failed delegation states its outcome
Every failed `delegate` spawn SHALL state whether the child did not run (`not_run`) or may have started (`unknown`). After a lost connection the tool SHALL retry once with the same `requestId`.

#### Scenario: Unknown outcome surfaced to agent
- **WHEN** a `spawn` request was sent and neither it nor its one retry got a reply
- **THEN** the tool result SHALL have outcome `unknown` and tell the agent to run `list` before delegating again

### Requirement: REST spawn accepts a parent session
`POST /api/session/spawn` SHALL accept an optional `parentSessionId` when the request targets a worker. The resulting task SHALL be a depth-1 child of that host session, subject to the same limits, cascade and reports. Using `parentSessionId` with a local (non-worker) spawn target SHALL be rejected with 400.

#### Scenario: Scripted delegation from host session
- **WHEN** a control-tier caller posts `{cwd, target:"any", parentSessionId:"S1", initialPrompt:"..."}` and S1 is a live host session
- **THEN** a worker task is created with `parentSessionId` S1 and depth 1

#### Scenario: Parent on local spawn rejected
- **WHEN** a caller posts `parentSessionId` without a worker target
- **THEN** the server responds 400

### Requirement: Dashboard shows the task tree
The dashboard SHALL show worker tasks as a tree with each node's worker, depth and state. A Stop action SHALL state how many descendants it will stop, and a Detach action SHALL appear on non-root tasks. A session card SHALL link to its parent session and show its live child count.

#### Scenario: Tree rendered
- **WHEN** a root on `machine-1` has a child on `machine-2`
- **THEN** the tree view shows the child nested under the root, with worker `machine-2` and depth 1

#### Scenario: Parent link navigates
- **WHEN** the user activates the parent link on a child session's card
- **THEN** the parent session is selected

#### Scenario: Stop confirms cascade
- **WHEN** the user stops a task with two live descendants
- **THEN** the confirmation states that two descendant tasks will also stop
