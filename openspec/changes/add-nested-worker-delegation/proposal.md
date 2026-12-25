# Proposal

## Why

`add-remote-worker-delegation` lets the dashboard hand a git worktree to a containerised pi on a remote `pi-dashboard-worker`. The agents doing that work cannot split it any further: a session on a worker cannot hand a sub-task to another worker, and a host session cannot hand one to a worker and get the result back. Spike S5 (`docs/research/remote-worker-delegation.md`) showed nested delegation works through the worker relay, with lineage kept in the host repo and the container holding no server credential. It also found the gaps this change closes: limits checked only after the upload, no preference for the worker that already has the repository, children left running after their parent, no report from child to parent, and no tool the agent can call.

## What Changes

- **A `delegate` tool** for agents, with `spawn`, `status`, `fetch` and `stop`. Sessions in a worker container use their relay, sessions on the dashboard host use their bridge connection.
- **Reserve, then upload**: owner, depth (2), live tasks per tree (4), rate, folder policy, model and target are checked before a snapshot is made.
- **Complete state**: the child starts from the parent's commits, edits and untracked files. The snapshot is made inside the parent's container, never by the worker daemon.
- **Approval**: a session on the dashboard host asks the operator once before it sends anything to a worker.
- **Limits that only narrow**: a child gets the network hosts and credential grants that both its parent and its worker allow, gets only the provider keys it can use, and runs only where its model can be reached.
- **Lifecycle**: stopping a parent stops its whole tree. A finished child stops after 5 idle minutes. An operator can detach a child. Commits are always returned first.
- **Reports**: the parent gets the facts of a finished child as a follow-up. The child's own text is read only on request.
- **Publishing**: a child's branch never contains the uncommitted files of the person who delegated the root.
- **Safe retries**: a repeated request creates one child, and every failure says whether something may have started.
- **Dashboard**: child tasks below their parent in Settings › Workers, a stop dialog that names the count, and parent and child links on session cards.
- Mockup: openspec/changes/add-nested-worker-delegation/mockups/2026-12-25-nested-tasks (in this change; layout A was chosen)

## Capabilities

### New Capabilities
- `nested-worker-delegation`: agents delegate child tasks from a worker task or a host session. Covers the relay paths, reservation, snapshot, approval, limits and policy, retries, tree stop, idle stop and detach, reports, fetch, publishing, the `delegate` tool and the task tree UI.

### Modified Capabilities
- `worker-daemon`: the relay also serves the child task paths, and a fetched child branch does not count as unreturned work.

## Non-Goals

- Moving a session between host and worker, or pausing idle containers.
- Merging a child into its parent automatically.
- Prompts from a parent to a running child, or messages between children.
- Detaching or moving children by an agent.
- Transferring Git LFS objects.

## Discipline Skills

- **`security-hardening`**: relay paths for untrusted containers, uploads from agents, the approval, report text delivered to a session with host access.
- **`observability-instrumentation`**: outcomes, approvals, tree stops.
- **`performance-optimization`**: checks before the upload, delta bundles.
- **`doubt-driven-review`**: stored tree fields, publishing rule, approval rule.

## Impact

- Code: `packages/worker` (relay paths, policy, leftover check), `packages/server/src/worker/` (tree, child routes, reservations, reports, stops), `packages/server` bridge and browser gateways (delegate messages, approval), `packages/shared/src/` (`worker-protocol.ts`, `protocol.ts`, `browser-protocol.ts`, `ws-message-tiers.ts`, `route-tiers.ts`), `packages/extension/src/` (tool), `packages/client` (tree, dialog, card links, approval).
- APIs: relay `/worker/children…`; server `/api/worker/tasks/:parentTaskId/children…` (worker bearer) and `POST /api/worker-tasks/:taskId/detach`. One new `/ws/worker` frame, `worker_return_now`. No new field on `POST /api/session/spawn`.
- State: optional fields on the worker task record.
- Depends on `add-remote-worker-delegation`, which stores `publishFrom` and `publishOnto` from its first release.
- Docs: packages/docs-site/src/content/docs/flows-subagents/nested-worker-delegation.mdx (NEW, registered in packages/docs-site/src/docs-registry.ts)
- Docs: packages/docs-site/src/content/docs/sessions/session-list.mdx
- Docs: screens
- Docs: catalog
