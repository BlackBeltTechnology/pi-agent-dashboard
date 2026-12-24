# Proposal

## Why

`add-remote-worker-delegation` lets the dashboard hand a git worktree to a containerised pi on a remote `pi-dashboard-worker`. The agents doing that work cannot split it any further: a session on a worker cannot hand a sub-task to another worker, and a host session cannot hand one to a worker and get the result back. Spike S5 (`docs/research/remote-worker-delegation.md`) showed nested delegation works through the worker relay, with lineage kept in the host repo and the container holding no server credential. It also found the gaps this change closes: limits checked only after the upload, no preference for the worker that already has the repo, no stop cascade, no report from child to parent, the prompt sent in the query string, and no tool the agent can call.

## What Changes

- **Per-task capability**: the worker gives every container `PI_WORKER_CAP` (24 random bytes, base64url, known only to the worker and meaningless to the server), `PI_WORKER_RELAY` (the relay base URL) and `PI_WORKER_DEPTH`. The relay maps cap → taskId. A bad or revoked cap gets 403 `bad_capability`.
- **Relay delegate endpoints** (worker-local, for containers only): `POST /worker/delegate` (JSON body `{prompt, target?, model?, thinking?}`, prompt in the body and never the query string), `POST /worker/fetch-child` (`{childTaskId}`), and `GET /worker/children`. The relay's `/api/*` allowlist stays as it is: only `POST /api/ws-ticket`.
- **Delegate pipeline on the worker**: check depth against limits from `worker_hello_ack`, reserve over `/ws/worker`, force-return the parent's commits, snapshot the parent worktree through a temporary index (uncommitted and untracked files included, real index untouched), bundle `childSnap ^parentHead`, then upload over HTTP. The container never calls the server API.
- **Server**: checks that the parent belongs to the calling worker; enforces `maxDepth` (default 2, root = 0), `maxTreeTasks` (default 4 live tasks per root) and a delegate rate limit per parent, all configurable; verifies the child snapshot and fetches it into the host repo at `refs/worker-snap/<childTaskId>`; prefers the parent's worker when it has a free slot; persists `parentId`, `rootId`, `depth` and `parentSessionId` on each task.
- **Lifecycle**: stopping a parent stops its descendants (deepest first, each one returning its commits before it stops). Operators can `detach` a child, which makes it a root (cloudroom precedent). When a child turn ends or the child reaches a terminal state, a short report is delivered to the parent session as a follow-up prompt. The parent can bring the child branch `pi/<childTaskId>` into its own worktree with `fetch-child`.
- **Agent UX**: the bridge registers one pi tool, `delegate` (actions `spawn`, `fetch`, `list`), which the worker image ships. In a container it calls the relay. In a host session it sends a bridge message, and the server takes the parent from the bridge connection; the host session is then the tree's depth-0 parent. `POST /api/session/spawn` also accepts `parentSessionId` for scripted orchestration through the pi-dashboard skill.
- **Dashboard UI**: a task tree view (parent/child, worker, depth, state, with Stop showing how many descendants it will stop, and Detach). The session card links to its parent session and shows how many children it has.
- **Errors**: `depth_exceeded`, `tree_budget_exceeded`, `parent_not_owned_by_worker`, `parent_not_running`, `no_worker_available`, `rate_limited`, `bad_capability`, `reservation_expired`.

## Capabilities

### New Capabilities
- `nested-worker-delegation`: lets a running worker task or host session delegate child worker tasks. Covers the capability credential, relay delegate/fetch-child endpoints, reserve-then-upload protocol, tree limits, locality scheduling, stop cascade and detach, child-to-parent reports, the `delegate` agent tool and the task tree UI.

### Modified Capabilities
<!-- None: the worker channel, relay, task store, remote-worker spawn mechanism and spawn dialog target are introduced by add-remote-worker-delegation (capabilities remote-worker-delegation, worker-daemon), not yet in openspec/specs/. This change adds requirements in its own capability rather than modifying in-flight ones. -->

## Non-Goals

- Moving a session between host and worker (cloudroom teleport), sleep/wake of idle containers, and the fsynced prompt queue are deferred, as in the research dossier.
- VM isolation backend: deferred (docker/podman only, inherited from the core change).
- Transferring LFS objects: deferred (`GIT_LFS_SKIP_SMUDGE=1` pointers only).
- Merging a child into its parent automatically: the parent agent merges `pi/<childTaskId>` itself.
- Letting a parent agent detach or re-parent its children: detach is an operator action only.

## Discipline Skills

- **`security-hardening`**: covers the per-task capability credential, the relay as a boundary for untrusted containers (allowlist unchanged), untrusted prompt bodies, bundles uploaded by workers (verify before fetch, ownership checks), and the parent identity being proven by the connection and never by a claim in the body.
- **`performance-optimization`**: transfer budgets. The reserve step before the snapshot avoids wasted uploads, scheduling favours the parent's worker (zero transfer), and child bundles are deltas against `parentHead`.
- **`observability-instrumentation`**: covers the new relay endpoints, `/ws/worker` frames, HTTP child routes, the bridge `delegate_request` message, and delegate outcome counts per error code.
- **`doubt-driven-review`**: the irreversible public surface. New `/ws/worker` frames, a new pi-gateway message, the persisted task-tree schema, and the cascade-by-default policy.

## Impact

- Code (implementation phase): `packages/worker` (relay endpoints, capability table, delegate pipeline), `packages/server/src/worker/` (tree store fields, scheduler locality, child routes, cascade, detach, reports), `packages/shared/src/worker-protocol.ts` (new frames, limits in `worker_hello_ack`), `packages/shared/src/route-tiers.ts` (child routes), pi-gateway protocol + `packages/extension` bridge (`delegate` tool, `delegate_request`/`delegate_result`), `packages/server/src/session/session-api.ts` (`parentSessionId`), `packages/client` (task tree view, parent link on the session card).
- APIs: relay `POST /worker/delegate`, `POST /worker/fetch-child`, `GET /worker/children`; server `POST /api/worker/tasks/:parentTaskId/children/:childTaskId/snapshot`, `GET /api/worker/tasks/:parentTaskId/children/:childTaskId/bundle`, `POST /api/worker-tasks/:taskId/detach`.
- Persisted state: task JSON under `~/.pi/dashboard/workers/` gains optional tree fields (additive).
- Depends on `add-remote-worker-delegation`.
- Docs: packages/docs-site/src/content/docs/flows-subagents/nested-worker-delegation.mdx (NEW, registered in packages/docs-site/src/docs-registry.ts)
- Docs: packages/docs-site/src/content/docs/sessions/session-list.mdx
- Docs: screens
- Docs: catalog
