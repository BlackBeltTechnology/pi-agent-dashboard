# Spec Delta

## Purpose

Lets a running worker task, or a session on the dashboard host, delegate child tasks that start from its current state. Children form a bounded tree with clear ownership, limits, lifecycle and results.

## ADDED Requirements

### Requirement: The relay identifies the parent task
The worker SHALL take the parent task from the relay connection a request arrives on. In addition to the paths a task's bridge needs, the relay SHALL serve `POST` and `GET /worker/children`, and for one child `GET`, `PUT …/snapshot`, `GET …/bundle` and `POST …/stop`. Every other path SHALL stay refused with 403 `relay_path_not_allowed`. No server credential and no delegation secret SHALL be in the container.

#### Scenario: Request names another task
- **WHEN** a container of task T1 sends a delegate request whose body names task T2 as parent
- **THEN** the server SHALL receive the request for T1

#### Scenario: Server API still blocked
- **WHEN** a container requests `POST /api/session/spawn` or `GET /worker/children/../../api/sessions` through its relay
- **THEN** the relay SHALL answer 403 `relay_path_not_allowed` and SHALL send nothing to the server

#### Scenario: Delegation after a daemon restart
- **WHEN** the worker daemon restarts while a task runs and the agent then delegates
- **THEN** the child SHALL be created

### Requirement: A child is reserved before anything is uploaded
The server SHALL check owner, parent state, limits, folder policy, model and target before a snapshot is made. It SHALL then hold a slot and a budget unit, or refuse with one code. A reservation SHALL end after 60 seconds without an upload, and with the parent's stop. A later upload SHALL get 410 `reservation_expired`.

#### Scenario: Refused without cost
- **WHEN** a delegate request exceeds a limit
- **THEN** no snapshot commit SHALL exist in the parent's repository and no upload SHALL be sent

#### Scenario: Reservation runs out
- **WHEN** no upload starts within 60 seconds
- **THEN** the slot and the budget unit SHALL be free again

#### Scenario: Parent of another worker
- **WHEN** a worker sends a reserve request for a task of another worker
- **THEN** the server SHALL refuse it as for any task that is not its own

#### Scenario: Parent stopped during the upload
- **WHEN** the parent is stopped while its child's snapshot is uploading
- **THEN** no child SHALL start and its slot SHALL be free

#### Scenario: Parent stopped after the upload
- **WHEN** the parent is stopped while the server builds the child's bundles
- **THEN** no `worker_spawn` SHALL be sent and no ref of the child SHALL remain

#### Scenario: Upload that never finishes
- **WHEN** a container sends one byte every 50 seconds
- **THEN** the upload SHALL end after 10 minutes and the slot SHALL be free

#### Scenario: Delegating right after a commit
- **WHEN** the parent's commit is being returned at that moment
- **THEN** the request SHALL be accepted

#### Scenario: Parent is stopping
- **WHEN** the parent task is stopping or ended
- **THEN** the request SHALL be refused with 409 `parent_not_running`

### Requirement: Tree limits are enforced and configurable
The server SHALL enforce a maximum depth (default 2), a number of live tasks and reservations per tree (default 4) and requests per parent and minute (default 6). Breaches SHALL give `depth_exceeded`, `tree_budget_exceeded` or `rate_limited`. A host session SHALL count as depth 0. A maximum depth of 0 SHALL turn delegation by agents off.

#### Scenario: Depth reached
- **WHEN** a task at depth 2 delegates with the default limits
- **THEN** the request SHALL be refused with `depth_exceeded`

#### Scenario: Parallel requests
- **WHEN** a container sends 10 delegate requests at the same moment with an empty tree and the default limits
- **THEN** at most 3 children SHALL be reserved beside the live parent

#### Scenario: Ended children free the budget
- **WHEN** a tree has 4 live tasks and one of them ends
- **THEN** one more child SHALL be accepted

#### Scenario: Delegation turned off
- **WHEN** the operator sets the maximum depth to 0
- **THEN** new sessions SHALL NOT have the `delegate` tool

#### Scenario: Task at the maximum depth
- **WHEN** a child starts at the maximum depth
- **THEN** its session SHALL NOT have the `delegate` tool

### Requirement: A child starts from the parent's complete state
The child snapshot SHALL be one commit on the parent's head with the parent's uncommitted and untracked files, without ignored files. It SHALL be made inside the parent's container and SHALL NOT change the parent's index or files. The server SHALL check it like a return and SHALL refuse one that does not descend from the parent's own snapshot with 422 `snapshot_not_descendant`.

#### Scenario: Uncommitted parent work reaches the child
- **WHEN** a parent with an unreturned commit, an edit and an untracked file delegates
- **THEN** the child's folder SHALL contain all three
- **AND** the parent's `git status` SHALL be unchanged

#### Scenario: Snapshot is not visible to other tasks
- **WHEN** a child snapshot with an untracked file has been delivered to a worker
- **THEN** that file's content SHALL NOT be in the worker's shared cache

#### Scenario: Unrelated history
- **WHEN** an uploaded snapshot does not descend from the parent's snapshot
- **THEN** it SHALL be refused, the reservation SHALL end and no ref or object SHALL remain in the host repository

### Requirement: Publishing a child leaves the user's uncommitted files out
Merge, push and pull request of a child SHALL publish only commits made after the root task's snapshot, replayed on the root's base. This SHALL also hold for a detached child.

#### Scenario: Untracked secret of the root
- **WHEN** a root was delegated with an untracked `.env`, its child returns a commit and the child is pushed
- **THEN** no commit on the pushed branch SHALL contain `.env`

#### Scenario: Child depends on an uncommitted file
- **WHEN** a grandchild changes a file that the user had not committed and it is pushed
- **THEN** the refusal SHALL list every uncommitted file of the root, `.env` included

#### Scenario: Parent work is included
- **WHEN** a parent with one commit delegates and the child, which adds one commit, is pushed
- **THEN** the pushed branch SHALL contain both commits

### Requirement: A session on the host asks before it delegates
The first delegation of a host session SHALL need approval by an operator. The question SHALL name the repository, the worker and the number of uncommitted files, as plain text. Yes SHALL cover later delegations of that session until it ends or the server restarts. Only an operator's open WebSocket that may act on the session SHALL be able to answer.

#### Scenario: First and second delegation
- **WHEN** a host session delegates twice and the operator answers Yes to the first
- **THEN** exactly one question SHALL be shown and two children SHALL start

#### Scenario: Page reload
- **WHEN** the operator reloads the dashboard while a question is open
- **THEN** the question SHALL be shown again

#### Scenario: Tool aborted
- **WHEN** the user aborts the agent's turn while a question is open
- **THEN** the question SHALL disappear in every open dashboard and a later Yes SHALL start nothing

#### Scenario: Prompt with formatting
- **WHEN** the prompt contains a Markdown link
- **THEN** the question SHALL show its characters and no link

#### Scenario: Answer from an agent
- **WHEN** an approval answer arrives over a bridge connection, over HTTP or from a socket with observe tier
- **THEN** nothing SHALL be sent to a worker

#### Scenario: Declined
- **WHEN** the operator answers No and the agent delegates again within 10 minutes
- **THEN** both requests SHALL fail with `approval_denied` and one question SHALL have been shown

#### Scenario: No answer
- **WHEN** nobody answers for 10 minutes
- **THEN** the request SHALL fail with `approval_timeout` and the question SHALL disappear

### Requirement: Only sessions on the dashboard host can be host parents
The server SHALL accept a bridge delegation only for the session of that connection, and only when it runs on the dashboard host outside a worker task. Otherwise it SHALL answer 403 `parent_not_local`.

#### Scenario: Session on another machine
- **WHEN** a session whose bridge connects from a paired machine sends a delegate request
- **THEN** it SHALL be refused with `parent_not_local`

#### Scenario: Bridge inside a worker task
- **WHEN** a task's bridge sends `delegate_request`
- **THEN** the message SHALL be dropped and logged

### Requirement: The scheduler prefers the parent's worker
For the target `any` the server SHALL use the parent's worker when it has a free slot and qualifies, else the normal choice. A named worker SHALL never be replaced. Without a free worker the answer SHALL be 409 `no_worker_available`, and for a named one `worker_unavailable`.

#### Scenario: Same worker
- **WHEN** a parent's worker has a free slot and the target is `any`
- **THEN** the child SHALL run there

#### Scenario: Named worker is full
- **WHEN** the named worker has no free slot
- **THEN** the request SHALL fail with `worker_unavailable`

### Requirement: A child never exceeds its parent's policy
Every task SHALL have a policy with its allowed hosts and credential grants. A root and a child of a host session SHALL get their worker's policy. Any other child SHALL get what both its parent and the target worker allow. A request SHALL NOT be able to change this. The worker SHALL enforce the received policy limited by its own settings, also after a restart, and SHALL give a child of a task only the provider keys that its policy can use.

#### Scenario: More permissive worker
- **WHEN** a parent limited to `api.anthropic.com:443` delegates to a worker that also allows `registry.npmjs.org:443`
- **THEN** the child's connection to `registry.npmjs.org:443` SHALL be refused

#### Scenario: Key of a provider the parent cannot reach
- **WHEN** a parent limited to Anthropic delegates to a worker that also has an OpenAI key
- **THEN** the child's container SHALL NOT contain the OpenAI key

#### Scenario: Equal policies
- **WHEN** parent and target worker allow the same hosts and the target's secrets file also has `NPM_TOKEN`
- **THEN** the child's container SHALL NOT contain `NPM_TOKEN`

#### Scenario: Older server
- **WHEN** `worker_spawn` has no policy
- **THEN** the task SHALL run with the worker's own policy

#### Scenario: Worker restarts
- **WHEN** the daemon restarts while a child with a narrower policy runs
- **THEN** hosts outside that policy SHALL stay refused

#### Scenario: Request with a policy
- **WHEN** a delegate request has a `policy` field
- **THEN** the child's policy SHALL be the same as without it

#### Scenario: Server sends more than the worker allows
- **WHEN** `worker_spawn.policy` has a host that is not on the worker's own list
- **THEN** the worker SHALL refuse connections to it

### Requirement: A child runs only where its policy and model work
A worker SHALL qualify for a child only when it enforces task policies, has the provider of the child's model, and the child's policy allows that provider's hosts. The target `any` SHALL skip others. When only this rule leaves no worker, the request SHALL be refused with 409 `policy_not_satisfiable` and a reason before a snapshot is made. A child without a model SHALL get its parent's.

#### Scenario: Worker without policy support
- **WHEN** a worker that does not report `taskPolicy` is named
- **THEN** the reason SHALL be `capability_missing`

#### Scenario: Model not reachable
- **WHEN** the named worker has the model's provider but the parent's policy does not allow its host
- **THEN** the reason SHALL be `no_model_host`

#### Scenario: Model unknown
- **WHEN** neither the request nor the parent's session names a model
- **THEN** the reason SHALL be `model_unknown`

#### Scenario: Parent from before this feature
- **WHEN** a running task without a stored policy delegates to any worker
- **THEN** the request SHALL be refused with reason `parent_policy_unknown`

### Requirement: Repeated requests create one child
For the same parent and `requestId` the server SHALL return the same reservation or child and SHALL NOT use more slots, budget, rate or approvals. Other content under the same id SHALL be refused with 409 `request_id_conflict`. This SHALL hold after a server restart once the child exists.

#### Scenario: Answer lost
- **WHEN** the answer to an upload is lost and the tool repeats it
- **THEN** one child SHALL exist and its id SHALL be returned

#### Scenario: Two parents, one id
- **WHEN** two parents use the same `requestId`
- **THEN** each SHALL get its own child

#### Scenario: Restart before the start
- **WHEN** the server restarts after it stored the child and before it sent `worker_spawn`
- **THEN** that child SHALL end as `failed`, and a repeat with the same id SHALL start one child

#### Scenario: Restart before the upload
- **WHEN** the server restarts after the reservation and the tool repeats the request with the same id
- **THEN** one child SHALL be created

### Requirement: Failed delegations state their outcome
Every failed `spawn` SHALL say `not_run` or `unknown`. After a lost connection the tool SHALL repeat the step once with the same id. `unknown` SHALL tell the agent to check `status` before it delegates again.

#### Scenario: Refused
- **WHEN** a request is refused with `tree_budget_exceeded`
- **THEN** the result SHALL contain that code and `not_run`

#### Scenario: Two lost answers
- **WHEN** an upload was sent and neither it nor its repeat is answered
- **THEN** the result SHALL be `unknown`

#### Scenario: Host session gets no answer
- **WHEN** a host session's request and its repeat stay unanswered
- **THEN** the result SHALL be `unknown`

### Requirement: The task tree is stored
Each child SHALL store its parent, root, depth and, for a host parent, the parent session. These SHALL survive a server restart. A task without them SHALL load as a root. A child SHALL belong to the user its parent belongs to.

#### Scenario: Restart
- **WHEN** the server restarts with a root and a child running
- **THEN** the child SHALL still be shown under its root

#### Scenario: Other user
- **WHEN** user login is enforced and a user opens the task list
- **THEN** children of another user's tasks SHALL NOT be listed

### Requirement: Stopping a parent stops its tree
When a task is stopped or fails, the server SHALL stop all its live descendants at once and refuse new children in that tree. Each SHALL return its commits first. The end of a host session SHALL stop its children after 120 seconds, and a host session without a connection after 10 minutes, unless it comes back. A task whose worker is offline SHALL keep its children. A task with live descendants SHALL NOT be removable (409 `has_live_children`).

#### Scenario: Offline worker in the tree
- **WHEN** a root with children on two workers is stopped and one worker is offline
- **THEN** the child on the other worker SHALL stop without waiting
- **AND** the offline child SHALL stop when its worker connects

#### Scenario: Delegation during a stop
- **WHEN** a child sends a delegate request while its root is stopping
- **THEN** it SHALL be refused with `parent_not_running`

#### Scenario: Parent worker offline
- **WHEN** a parent task becomes `lost`
- **THEN** its children SHALL keep running

#### Scenario: Host session crashes
- **WHEN** a host session's process is killed and no session registers for 10 minutes
- **THEN** its children SHALL be stopped

#### Scenario: Host session reloads
- **WHEN** a host session ends and registers again within 120 seconds
- **THEN** its children SHALL keep running

### Requirement: Finished children stop by themselves
A child that is idle SHALL be stopped after 5 minutes (configurable, 0 = never), with its commits returned first. A new turn SHALL cancel this. It SHALL NOT happen while the child has live children, or to a detached child. The time SHALL survive a server restart.

#### Scenario: Idle child
- **WHEN** a child has been idle for 5 minutes
- **THEN** it SHALL be stopped and its slot SHALL be free

#### Scenario: End of the turn was not seen
- **WHEN** a child's turn ends while its connection is down and it reconnects idle
- **THEN** it SHALL be stopped 5 minutes after it reconnected

#### Scenario: Last grandchild is detached
- **WHEN** an idle child's only live child is detached
- **THEN** the idle child SHALL be stopped after 5 minutes

#### Scenario: Person continues the child
- **WHEN** a user sends a prompt to an idle child after 4 minutes
- **THEN** it SHALL not be stopped before 5 minutes after that turn

#### Scenario: Waiting for a grandchild
- **WHEN** an idle child has a running child
- **THEN** it SHALL NOT be stopped for being idle

### Requirement: An operator can detach a child
`POST /api/worker-tasks/:taskId/detach` SHALL make a child a root and move its descendants with it. It SHALL then survive its former parent, count in its own budget and send no more reports. Its policy, owner and publishing rule SHALL stay. Detaching a root SHALL change nothing. Agents SHALL have no way to detach.

#### Scenario: Parent stopped after detach
- **WHEN** a child is detached and its former parent is stopped
- **THEN** the child SHALL keep running

#### Scenario: Budget after detach
- **WHEN** a child with one grandchild leaves a tree of four live tasks
- **THEN** both trees SHALL count two live tasks

### Requirement: Reports contain only facts
When a child's turn ends and when the child ends, its parent SHALL get a follow-up with the child id, state, head and counts of commits, files and lines. It SHALL be sent after the commits of that turn have arrived, and only while the parent is connected and idle. It SHALL contain no text written by the child. At most one report per child SHALL wait. A child that becomes `lost` SHALL be reported once.

#### Scenario: Child writes instructions
- **WHEN** a child's last message, a file name or a branch name contains an instruction
- **THEN** the report SHALL NOT contain it

#### Scenario: Commit right before the end of the turn
- **WHEN** a child commits and ends its turn at once
- **THEN** the report SHALL count that commit

#### Scenario: Parent reconnects
- **WHEN** a child finishes two turns while its parent's connection is down
- **THEN** the parent SHALL get one report, about the second turn, after it reconnects

#### Scenario: Reading the child's answer
- **WHEN** the parent calls `delegate` with `status` and the child id
- **THEN** the result SHALL contain the child's last message, marked as output of another agent

### Requirement: A parent can fetch a child's commits
In a container `fetch` SHALL create the branch `pi/<childTaskId>` at the child's returned head without changing the parent's branch, index or files. The result SHALL say that local work must be committed before a merge. On the host it SHALL return a ref without the user's uncommitted files, or `depends_on_uncommitted` with the file list and the two refs, and commands that run no hooks. Only a parent's direct children SHALL be accessible.

#### Scenario: Child on another worker
- **WHEN** a parent fetches a child that ran on another worker
- **THEN** `pi/<childTaskId>` SHALL be at the child's returned head

#### Scenario: Child rewrote its history
- **WHEN** a parent fetches a child again after the child amended a returned commit
- **THEN** `pi/<childTaskId>` SHALL be at the new head

#### Scenario: Child adds a hook
- **WHEN** a repository keeps its hooks in a tracked folder, a child commits a `post-merge` hook, and the merge command from the host result is run
- **THEN** the hook SHALL NOT run

#### Scenario: Fetch, then push
- **WHEN** a host session fetches a child twice, the child amended a commit in between, and the user then pushes it for the first time
- **THEN** both fetches and the push SHALL succeed

#### Scenario: Not a direct child
- **WHEN** a task calls `fetch`, `status` or `stop` with the id of a grandchild or of another task
- **THEN** the answer SHALL be 404 `unknown_child`

#### Scenario: Fetched work is not leftover
- **WHEN** a parent fetched a child, has no other unreturned work and stops
- **THEN** its folder SHALL be deleted

### Requirement: Agents use one delegate tool
The bridge SHALL offer a tool `delegate` with the actions `spawn`, `status`, `fetch` and `stop`. In a container it SHALL use the relay, in a host session the bridge connection. It SHALL be present only where delegation can work.

#### Scenario: No worker paired
- **WHEN** a host session starts and no worker is paired
- **THEN** it SHALL NOT have the `delegate` tool

#### Scenario: Older server
- **WHEN** the bridge connects to a server without this feature
- **THEN** the session SHALL NOT have the `delegate` tool

### Requirement: The dashboard shows the task tree
Settings › Workers SHALL list every child below its parent, always open, with state, worker and, for an idle child, when it stops. Children of a host session SHALL be listed below that session's name. Stop SHALL name the number of child tasks that also stop. Detach SHALL be offered on live children only. A session card SHALL link to its parent session and show its number of live children.

#### Scenario: Stop dialog
- **WHEN** the user stops a task with three live descendants
- **THEN** the dialog SHALL say that three child tasks will also stop and that commits are returned first

#### Scenario: Parent link
- **WHEN** the user activates the parent link on a child's card
- **THEN** the parent session SHALL open

#### Scenario: Long parent name
- **WHEN** the parent's name is wider than the card
- **THEN** the link SHALL be cut inside the card and its full text SHALL be available as a title
