# Design

## Context

See proposal.md (Why). Builds on `add-remote-worker-delegation` (core), written before any of it is implemented. Facts this change relies on:

- Core D3: a container reaches the dashboard only through its own relay; the server gets its bridge on `/ws/worker/bridge/:taskId`. Bridge frames from a task socket pass a default-deny allowlist.
- Core D4: a task has `refs/worker-base/<id>` (committed history) and `refs/worker-snap/<id>` (the delegated state, possibly with uncommitted files). Returns land in `refs/worker/<id>` after a check in a scratch repository. The worker's shared cache holds base commits only.
- Core D5: every route under `/api/worker/` takes only an active worker bearer and checks that the task belongs to that worker.
- Core D6: each task has its own relay connection, proven by a per-task key that the container never sees. The daemon therefore knows which task a relay request comes from.
- Core D8: `delegateToWorker()` runs all checks, reserves the slot and sends `worker_spawn`.
- Core D10: `lost` is recoverable; a stop is stored and sent at the next hello.
- Core D11: merge, push and PR publish a replay of the agent's commits without the delegated uncommitted files.
- Core D18: the daemon never runs git on a repository an agent can write.

Spike S5 (`docs/research/remote-worker-delegation.md`) proved child and grandchild delegation. Its code used a shared writable cache and is not a template.

Host facts: a session record has `originDeviceId` only when its bridge is remote. `packages/server/src/git-worktree/worktree-init-confirm.ts` shows the pattern for approvals an agent cannot give itself: accepted only from an open operator WebSocket. Reports use `piGateway.sendToSession(id, {type:"send_prompt", delivery:"followUp"})`.

## Goals / Non-Goals

**Goals:**
- A refused delegation costs no snapshot and no upload.
- A child runs through the same server and worker path as any delegated task.
- Uncommitted files of the person who delegated are never published by way of a child.
- Finished children free their slots without anyone acting.

**Non-Goals:**
- No automatic merge from child into parent.
- No detach or re-parenting by an agent.
- No prompts from parent to child after the start, and no messages between siblings.
- No zero-byte path for a child on the parent's worker: it uses the normal bundles, which are small deltas.

## Decisions

### D1 The relay connection identifies the parent; no capability token (durable)
- Context: S5 gave each container a random capability because one relay served all tasks. Core gives each task its own relay.
- Choice: the daemon takes the parent task from the relay connection. Requests carry no task id and no secret. The relay adds six fixed paths, each mapped to one server route for that task, called with the worker bearer through the core no-redirect helper:

| Relay (container) | Server (`/api/worker/tasks/:parentTaskId`) |
|---|---|
| `POST /worker/children` | `POST …/children` (reserve) |
| `PUT /worker/children/:id/snapshot` | `PUT …/children/:id/snapshot` |
| `GET /worker/children` | `GET …/children` |
| `GET /worker/children/:id` | `GET …/children/:id` |
| `GET /worker/children/:id/bundle` | `GET …/children/:id/bundle` |
| `POST /worker/children/:id/stop` | `POST …/children/:id/stop` |

- The relay checks the id format, copies no request header except content type and length, and returns only status, body and content type. Any other path stays 403 `relay_path_not_allowed`. JSON bodies are limited to 64 KiB, a snapshot to 256 MiB, one snapshot and one bundle at a time per task, 60 s without bytes or 10 min in total ends a transfer.
- Server routes are listed in `route-tiers.ts`, `http-road-classification.ts` and the MCP tool denylist, as every route is.
- Consequence: a task re-adopted after a daemon restart can still delegate.
- Rejected: a capability per container (a second secret for a fact the relay knows); a server token in the container.

### D2 Reserve first, then upload; both over HTTP (durable)
- Context: S5 checked limits after the upload.
- Choice: the reserve request carries `{requestId, prompt, target?, model?, thinking?}`. The server runs, in this order: parent belongs to the worker, has not ended and has no stop requested (`running`, `returning` and `disconnected` all count) → retry key (D9) → depth → tree budget → rate → the core checks of `delegateToWorker()` for the source repository, including the folder policy → model and target choice (D6, D8). The repository checks are asynchronous. After them the server repeats parent state, retry key, depth, budget, rate and target choice in one tick and holds one slot and one budget unit in that same tick, so parallel requests cannot pass the limits. A request with an id that is being checked waits for that result. It answers `{childTaskId, targetWorkerId, baseSha, parentSnapSha}`.
- A reservation ends after 60 s (`worker.nested.reservationTtlMs`) without a snapshot upload. A running upload keeps it, as core D9 does for transfers. A later upload gets 410 `reservation_expired`. Reservations are kept in memory; a server restart drops them.
- A stop of the parent, or the loss or revocation of the target worker, cancels the reservation and aborts its upload. The bundles for the child are built first. Then, in the one tick that stores the task and sends `worker_spawn`, the server checks again that the parent may delegate, that both devices are active and that the target is online. The reservation is held until then; a refusal deletes the refs and bundles and frees the slot.
- Rejected: new frames on `/ws/worker` (the reserve is a plain request and answer); upload before the check.

### D3 The snapshot is made inside the parent's container (durable)
- Context: the parent's repository is writable by the agent, so the daemon must not run git there (core D18).
- Choice: the `delegate` tool, running in the container as the agent user, makes the snapshot:
  1. Temporary index, `git add -A`, `write-tree`, `commit-tree -p HEAD`, as in core D4. The real index and the work tree stay unchanged.
  2. `refs/worker-child-snap/<childTaskId>` points to that commit, so later fetches have their starting point.
  3. `git bundle create` with that ref, without what `baseSha` contains, sent to the relay as a stream.
- The bundle contains the parent's own unreturned commits, so no forced return is needed.
- The server treats the upload like a return (core D4): scratch repository, verify, one ref, no tags, `fsckObjects`, size cap. The commit must descend from the parent's `refs/worker-snap/<parent>`, else 422 `snapshot_not_descendant`. Then it sets `refs/worker-snap/<child>` and `refs/worker-base/<child>` (the parent's base), builds the normal bundles, and stores and starts the task (D2).
- Consequence: an agent can send any content as its "snapshot". It could equally commit that content; the child gains nothing.
- Core's check for leftover work ignores `refs/worker-child-snap/*` (a copy of state that is still in the work tree or was committed) and `pi/<childTaskId>` branches whose head the daemon delivered itself. It stores that head when it passes the bundle on.
- `spawn` calls run one after another inside the tool.
- Rejected: `docker exec` git from the daemon (same trust, more moving parts); a shared cache ref (exposes uncommitted files to other tasks).

### D4 A child is published from the root's starting point (durable)
- Context: core replays commits that follow a task's own snapshot onto that snapshot's parent. The parent of a child's snapshot is the parent agent's head, which descends from the root's snapshot with the user's uncommitted files. Pushing a child that way would publish them.
- Choice: every task stores `publishFrom` and `publishOnto`. For a root and for a child of a host session these are its own snapshot and base. Any other child inherits both from its parent, also after a detach. Core D11 replays `publishFrom..refs/worker/<id>` onto `publishOnto`.
- Consequence: publishing a child includes the parent's commits up to the delegation, and the parent's uncommitted work as one commit, which the tool names `Work in progress of <parentTaskId>`. The replay leaves out commits that change nothing. In a tree that started from `baseRef` both fields are the same commit; nothing of the user's is in it, so core publishes the history as it is. The list and digest of uncommitted files always come from `publishOnto..publishFrom`, so they are the root's. The list and digest of uncommitted files are those of the root.
- The diff-stat of a child stays `refs/worker-snap/<child>..refs/worker/<child>`: only its own work.
- Core stores both fields from its first release, so an older server that loads a child after a rollback publishes it correctly too.
- Rejected: refusing to publish children (a detached child would be stuck).

### D5 A session on the dashboard host needs approval once (durable)
- Context: the `delegate` tool in a host session copies a repository, with uncommitted files, to another machine. Before this change only a person could start that.
- Choice (user decision): the first delegation of a session asks the operator. Yes covers later delegations of that session until it ends or the server restarts. Should the session's folder resolve to another repository, it asks again.
  - The server asks, not the agent's process. It sends `delegation_approval_request` to operator sockets that may act on the session: repository name, worker or "a free worker", number of uncommitted files, and the first 200 characters of the prompt. All of it is shown as plain text, never as Markdown, because the agent wrote part of it. Open questions are sent again to an operator socket that connects, and `delegation_approval_dismiss` removes them everywhere on an answer, timeout or withdrawal.
  - `delegation_approval_answer` counts only from an open socket with live prompt capability and operate tier that may act on the session, checked at receipt. No bridge message can answer. The question is not part of the pending question stack: that stack can be answered over HTTP, renders Markdown and sends texts to a model for a summary. The session card shows that the session waits for an answer.
  - The checks of D2 run before the question and again after the answer. No slot is held while it waits.
  - One open question per session. The same `requestId` joins it again after a reconnect; another one gets 409 `approval_pending`. No answer within 10 min → `approval_timeout`. After a No, requests of that session are refused with `approval_denied` for 10 min without asking.
  - Aborting the tool sends `delegate_cancel {requestId}`, which withdraws the question.
- Agents already on a worker are not asked: their code is already there.
- Allowed parents: a live session with no `originDeviceId` and no `workerTaskId`. Others get 403 `parent_not_local`, because their folder is not on this host.
- Limit: a caller that holds a `control` credential for the HTTP API can still start a worker session through core's `POST /api/session/spawn`. The approval guards the tool, not that API.
- Rejected: `parentSessionId` on `POST /api/session/spawn` (a second way in without the question); a confirm made by the extension (runs in the agent's process).

### D6 Scheduling prefers the parent's worker
One line: for `any` the parent's worker is tried first when it has a free slot and qualifies (D8), then the core ranking; a named target never falls back; no qualifying worker → 409 `no_worker_available` for `any` and core's `worker_unavailable` for a named one, or `policy_not_satisfiable` for either when a worker was free and only D8 excluded it.

### D7 A child stops five minutes after its turn (durable)
- Context: a pi process stays alive after its turn. A parent cannot prompt its child again, so each finished child would hold a slot and a budget unit for good.
- Choice (user decision): a child that is idle, not detached and has no live children or reservations gets a stop time (default 5 min, `worker.nested.childIdleStopMs`, 0 = never). A new turn clears it. When it is reached the server uses the normal stop: commits are returned first.
- The rule is computed from the current state, not from the end-of-turn event, which can be lost in a reconnect. It runs after every status change, register, detach, end of a child and server start. A child that never starts a turn is covered too. `lost` children do not hold their parent here, because they may never come back.
- The time is stored on the task.
- Uncommitted files: core keeps the folder and marks "unreturned work on worker"; the final report to the parent says so.

### D8 A child never gets more than its parent (durable)
- Context: workers are configured separately. A child on another worker could reach hosts or get credentials that its parent could not.
- Choice:
  - Each task stores `policy {egress: string[], grants: string[]}`. `egress` has exact `host:port` entries. `grants` names credential deliveries that later changes add; it is empty here.
  - `worker_hello` reports the operator's policy, `taskPolicy: 1`, and `providers`: for each model provider with a key on that worker, the hosts it needs.
  - A root and a child of a host session get their worker's policy. Any other child gets stored parent policy ∩ target worker policy, computed by the server and sent in `worker_spawn.policy`. No request has a policy field.
  - The worker enforces the received policy ∩ its own current settings in the egress proxy and in each relay route that adds a credential. It stores the policy with its task state; a child it finds again after a restart without one gets no egress. A `worker_spawn` without a policy comes from a server without this change and starts a root with the worker's own policy; so does a task from before the update.
  - Core gives a container the worker's whole secrets file. `worker_spawn` has `restricted: true` for a child of a task; the daemon stores it with the task state and as a container label, and uses it for this rule and the one above. Such a child always gets its own file with only the keys of providers whose hosts are all in its policy, also when both policies are equal. Variables without a known host are left out.
  - A worker qualifies when it has `taskPolicy: 1`, has the provider of the child's model, and every host of that provider is in the intersection. A child without a model gets the one its parent's session reports as current; when none is known, the request is refused with reason `model_unknown`.
  - A named worker that does not qualify → 409 `policy_not_satisfiable` with reason `capability_missing`, `no_model_provider` or `no_model_host`. A parent without a stored policy → reason `parent_policy_unknown`, also on its own worker.
- Rejected: a policy in the request (chosen by an untrusted agent); enforcement on the server only (egress does not pass it); starting a child that cannot reach its model.

### D9 Delegation is safe to retry (durable)
- Context: a lost answer leaves the agent unsure whether a child exists.
- Choice:
  - The tool creates one `requestId` (UUID) per `spawn`. The server keeps it with a hash of prompt, target, model and thinking, per parent task or parent session.
  - A repeat returns the same reservation or child and uses no further slot, budget, rate or question. Other content under the same id → 409 `request_id_conflict`.
  - The key is on the task record once the child exists, so it survives a restart. If the server restarted before that, the reservation is gone and nothing ran; the same id then starts a new attempt.
  - A second upload while one runs → 409 `upload_in_progress`. An upload for a child that exists returns that child.
  - The task record stores whether `worker_spawn` was sent. If the server restarts before that, the child ends as `failed` with `not_started`, and the same `requestId` starts a new attempt. An upload for it, like one after a lost reservation, gets 410 `reservation_expired`; the tool then begins once more with the reserve and the same id.
  - After a lost connection the tool repeats the step once. Every failure has `outcome: "not_run"` or `"unknown"`. `unknown` is used when a step that can start a child was sent and stayed unanswered twice: the upload in a container, the whole request in a host session. The text tells the agent to use `status` first.
  - When the repeated upload gets `upload_in_progress`, the tool asks for the child's state for up to 60 s and reports `unknown` if it is still open.
- Rejected: matching on prompt text (two equal prompts can be intended).

### D10 Stopping a parent stops the whole tree at once (durable)
- Choice: the server marks the task and all its descendants as stopping in one step, so none can delegate any more, and sends every stop at once. Each task returns its own commits to the server, so no order is needed, and an offline worker does not hold up the others.
- What counts as the end of a parent: a task that becomes `stopped` or `failed`; a host session that ended 120 s ago, or that had no connection for 10 min (a crash sends no end), and did not register again. The end is stored on the children as `parentEndedAt`; after a server start the 10 min begin anew. A shorter connection loss and a `lost` task are not an end.
- `/new`, `/fork` and `/resume`: a task keeps its children, because the task is the parent. For a host session the children stay with the session that started them.
- `DELETE` of a task is refused with 409 `has_live_children` while a descendant is live or `lost`. Ended children of a removed task become roots.
- The tree id of children of a host session is `session:<id>`.
- Detach is an operator action: `POST /api/worker-tasks/:taskId/detach`, same tier and owner rule as stop. The task becomes a root with depth 0, its descendants move with it, and the budget is counted anew from live tasks. Policy, owner and publish fields stay.
- An agent can stop its own direct children.
- Rejected: deepest first (one offline worker blocks the rest); a setting that detaches children when a parent ends (leaves work nobody listens to).

### D11 Reports state facts; the child's text is read on request (durable)
- Context: a report is delivered as a prompt. A child runs without limits on repository content, and its parent may be a session with full access to the dashboard host. Text written by the child must not arrive there as an instruction.
- Choice: when a child's turn ends and when it ends, the parent gets a follow-up with a fixed text: child id, state or error code, short head, number of commits, files and lines changed, whether unreturned work remains, and how to read more. It contains no text, file name or branch name from the child.
- `delegate status <id>` returns the child's last message (2 KiB) and changed file names (50) as a tool result, marked as output of another agent.
- The report must not run ahead of the commits: the worker looks for new commits only every few seconds. At the end of a turn the server sends the new `/ws/worker` frame `worker_return_now {taskId}`; the frame has a `seq`, which the worker repeats in the `worker_return_ready` it sends after it has looked at the branch again, also when there is nothing new. A return that was already on its way has no `seq` and does not count as the answer. The report follows that, or after 30 s says that commits may still arrive. Whether unreturned work remains is known only at the end, so only the final report has it.
- A child that becomes `lost` is reported once as well, so its parent does not wait for it.
- A waiting report is stored on the child task and replaced by a newer one. It is sent only while the parent is connected and idle, all waiting ones in one message, so a busy parent does not collect old reports.

### D12 Child results
- The result of every fetch says to commit local work before merging: git refuses a merge that would overwrite uncommitted files, and a parent often still has the files it delegated.
- In a container, `delegate fetch <id>` downloads `refs/worker/<child>` without `refs/worker-snap/<child>` and runs `git fetch` in the container into `pi/<childTaskId>`, with `fsckObjects`. The fetch replaces the branch when the child rewrote its history, and refuses when that branch is checked out. No new commits → 204 and `no_commits`. The parent's branch, index and files do not change. The agent merges.
- In a host session nothing is transferred, the refs are already there. The server replays the commits (D4) into `refs/worker-fetch/<id>`, replaces that ref on each fetch and returns its name. It does not touch the publishing state of core D11, so a fetch never affects a later push. When the child built on uncommitted files it returns `depends_on_uncommitted` with the file list and the refs `refs/worker-snap/<id>` and `refs/worker/<id>`, whose difference can be applied to the working tree. The server changes no branch.
- A child's commit can add a file to a tracked hooks folder, and a plain `git merge` on the host would run it. The host result and the tool description therefore give the merge and apply commands with `-c core.hooksPath=/dev/null`. This instructs the agent and does not force it; the merge action of the dashboard (core D11) always runs without hooks.

### D13 The `delegate` tool lives in the bridge
- Actions: `spawn`, `status`, `fetch`, `stop`; only for direct children.
- In a container it is registered when the daemon set `PI_WORKER_DELEGATE=1`, which it does when `worker_spawn` has `canDelegate: true`. The server sends that only below the maximum depth. It then uses the relay.
- In a host session it is registered when the server sends `delegate_availability {available: true}`, after register and when it changes: at least one worker is paired, `maxDepth` is above 0 and the session is allowed (D5). It uses `delegate_request {requestId, action, …}`, `delegate_result` and `delegate_cancel`. An older server never sends the message, so the tool does not appear.
- The parent is always the session of that bridge connection. Core's allowlist refuses both messages from task sockets.

### D14 Limits
One line: `maxDepth` 2 (root 0, a host session counts as depth 0), `maxTreeTasks` 4 live tasks and reservations per root or host session, `delegatePerMinute` 6 per parent; `lost` tasks count until they end or are removed; `maxDepth: 0` turns nesting off and hides the tool.

### D15 Observability
One line: one log line per outcome on worker and server with parent, child, code, duration and bundle bytes, one per approval question and answer, and the affected ids for a tree stop and a detach; never the prompt, only its length.

```mermaid
sequenceDiagram
    participant C as delegate tool (parent container)
    participant R as Parent's relay (daemon)
    participant S as Server
    participant T as Target worker
    C->>R: POST /worker/children {requestId, prompt}
    R->>S: POST /api/worker/tasks/P/children
    S->>S: owner, retry key, limits, policy, slot
    S-->>C: childTaskId, baseSha
    C->>C: snapshot commit and bundle
    C->>R: PUT snapshot (stream)
    R->>S: PUT …/children/K/snapshot
    S->>S: check in scratch repository, set refs, store task
    S->>T: worker_spawn (normal bundles, policy)
    S-->>C: started
    T->>S: returns commits
    S->>C: follow-up report (facts only)
    C->>R: GET /worker/children/K/bundle
    C->>C: git fetch into pi/K
```

## Seams under test

- Relay HTTP against a fake server — catches path mapping, id checks, limits, header stripping; misses docker networking.
- Child routes under `/api/worker/tasks/:id/children` with temp repositories — catches owner, limits, reservation, retry, ingest, bundle content.
- Task tree module `packages/server/src/worker/worker-task-tree.ts` (new, pure) — catches depth, budget, tree stop, detach, idle stop times.
- Review operations on temp repositories (core seam) — catches D4.
- Bridge message handler for `delegate_request` with a fake gateway — catches parent rules, approval, availability.
- Approval over the real browser gateway, as in `worktree-init-confirm.test.ts` — catches who may answer.
- `delegate` tool with a fake relay, fake bridge connection and temp repositories — catches snapshot, unchanged index, fetch, retry, outcomes.
- Report delivery with a fake `sendToSession` — catches text, replacement, delivery after reconnect.
- Client components (vitest) and the rendered dashboard with the scripted fake worker (core Playwright helper).
- Real container script `qa/tests/30-worker-container.sh` (core), extended with a two-worker tree.

## Risks / Trade-offs

- [A parent with uncommitted work cannot merge its child until it commits] → the fetch result and the tool description say so; the same content then merges cleanly (tried with git 2.50). The parent's delegated work appears as one commit in the history.
- [Reports start turns in the parent and cost tokens] → one per child turn, one waiting per child, children bounded by D14.
- [A child is stopped while a person wants to continue it] → 5 min, shown on the task; a prompt resets it; detach removes it.
- [A host agent merges with a plain command and runs a child's hook] → only in repositories with a tracked hooks folder; the result gives the safe command, and the docs page explains it.
- [The agent answers its own approval] → only operator sockets can answer. An agent that controls a logged-in browser on the host could still do it; that is true for every approval in the dashboard.
- [Several children finish and nobody merges] → refs stay until the task is removed.
- [Snapshot of a large untracked folder] → size cap, `payload_too_large` as the tool error with outcome `not_run`.

## Migration Plan

- Order: after core. Core gets its part now, before it is built: `publishFrom` and `publishOnto` on the task, and rules that use these fields for the replay, the list of uncommitted files and the snapshot bundle (D4).
- State: task records get optional `parentId`, `rootId`, `depth`, `parentSessionId`, `policy`, `requestId`, `requestHash`, `spawnSent`, `idleStopAt`, `parentEndedAt`, `pendingReport`. A task without tree fields is a root.
- Compatibility: a worker without `taskPolicy: 1` runs root tasks and gets no children. An older server sends neither `canDelegate` nor `delegate_availability`, so no tool appears. An older bridge ignores `delegate_availability`, an older worker `worker_return_now` (the report then waits 30 s).
- Rollback: set `maxDepth: 0`, or deploy the previous server. It treats children as roots: no tree stop, no idle stop, no reports; publishing stays correct. `refs/worker-child-snap/*` exist only in task repositories and go with them. `refs/worker-fetch/*` on the host is deleted with its task; after a rollback delete it with `git update-ref -d`.

## Open Questions

- Whether children of a host session that runs with restricted permissions should get a narrower policy than the worker's. Not in this change: the container is the boundary, as for "Run on", and the operator approves.
