# Design

## Context

See proposal.md (Why). Builds on `add-remote-worker-delegation` (core), which provides:

- the `pi-dashboard-worker` daemon (`packages/worker`), with one daemon per machine and N slots
- the ticketed core WS scope `worker` at `/ws/worker`, with frames in `packages/shared/src/worker-protocol.ts`
- the bulk HTTP routes `GET /api/worker/tasks/:taskId/bundle` and `POST /api/worker/tasks/:taskId/return`
- the persisted task store `packages/server/src/worker/worker-task-store.ts` (JSON under `~/.pi/dashboard/workers/`)
- the scheduler `worker-scheduler.ts`
- the `remote-worker` spawn mechanism, correlated by `PI_DASHBOARD_SPAWN_TOKEN`
- the per-task relay (core D6): per-task network `pi-task-<taskId>` with the relay on its gateway IP on Linux, loopback TCP on Docker Desktop. The relay forwards bridge WS and allows only `POST /api/ws-ticket` under `/api/*`.
- host refs `refs/worker-snap/<taskId>` and `refs/worker/<taskId>`, worker branch `pi/<taskId>`, and a worker cache per repoKey `<workerHome>/cache/<repoKey>.git`, whose worktrees all share that one cache.

What spike S5 proved and what it left open: `docs/research/remote-worker-delegation.md` § Spike S5. Spike code is a reference only: `pi-agent-dashboard-s4/packages/worker-spike-plugin/`.

Existing seams this change reuses:

- `POST /api/session/spawn` (`packages/server/src/session/session-api.ts`)
- `POST /api/session/:id/prompt`, whose `delivery: "followUp"` path uses `piGateway.sendToSession(id, {type:"send_prompt", delivery})`. Child reports use the same server-internal call.
- the bridge extension's tool registration, and the pi-gateway message protocol in `packages/shared`.

## Goals / Non-Goals

**Goals:**
- A failed delegation costs no snapshot and no upload when the failure is predictable (depth, budget, ownership, rate, capacity).
- A child on the same worker transfers zero bytes. A child on another worker receives a delta bundle against `parentHead` plus that worker's advertised heads.
- One tree model covers both kinds of root: a worker task (depth 0) and a host session (virtual depth-0 node, children at depth 1).

**Non-Goals:**
- No server-minted per-session credential for containers (the capability stays worker-local).
- No automatic merge from child into parent, and no conflict resolution by the server.
- No parent-initiated detach or re-parenting.

## Decisions

### D1 Capability is worker-local; the server never sees it (durable)

Context: a container needs to authenticate to "its" worker for delegation without holding any server power. In S4 the relay swapped in the worker's operate-tier bearer for every `/api/*` call, which gave containers full operator power.

Choice: the worker mints `PI_WORKER_CAP` (24 random bytes, base64url) per task and keeps a `cap → taskId` map in memory. It compares caps in constant time (`timingSafeEqual` over equal-length buffers) and drops the entry when the task ends. Caps are never logged and never persisted: on worker restart, tasks are re-adopted with fresh caps injected only if the container is recreated. Otherwise the adopted task cannot delegate, and the relay answers `bad_capability`. Toward the server, the worker always identifies itself with its own device bearer and ticketed WS. The server trusts the worker to name the correct parent task among the tasks assigned to that worker. That trust is the same as the worker's existing authority over its own tasks.

Rejected:
- Server-minted, tree-scoped tokens: these need a new credential type, a new revocation path, and container egress to the server, and S5 showed they are unnecessary.
- Passing the worker bearer into containers: this is the S4 vulnerability.

### D2 Reserve over WS, then upload over HTTP (durable)

Context: S5 checked limits only after the snapshot and upload. Bundles must not ride WS frames (contract).

Choice: new frames in `worker-protocol.ts`:

- `worker_delegate_reserve {requestId, parentTaskId, prompt, target, model?, thinking?}` (worker → server)
- `worker_delegate_reserved {requestId, childTaskId, targetWorkerId, parentHead?, expiresAt}` (server → worker)
- `worker_delegate_rejected {requestId, code, message}` (server → worker)

The reserve frame also carries the prompt (≤ 64 KiB), which avoids a multipart upload. The worker then sends the bundle alone, as an octet-stream body, to `POST /api/worker/tasks/:parentTaskId/children/:childTaskId/snapshot`. Child reports need no worker frame: they go to the parent session through its bridge (D8).

The reservation holds one tree-budget unit and one slot on the target. Its TTL is 60 s (configurable `worker.nested.reservationTtlMs`). On expiry the server releases both, and a late upload gets 410 `reservation_expired`. The worker pre-check (D5) duplicates only the depth check, which needs no server state.

Rejected:
- Upload first, then check (S5): wastes the bundle.
- Bundle bytes inside a WS frame: violates the contract and causes head-of-line blocking of control frames.

Route tier: both child routes are worker-device-only, tier `operate`, added to `packages/shared/src/route-tiers.ts`. `childTaskId` is a server-generated id; the parent's ownership is re-checked on upload.

### D3 Parent identity comes from the connection, never from the body (durable)

Context: the host-session root needs a parent id, and a malicious container must not name a foreign parent.

Choice:
- Worker roads: the parent is a task assigned to the authenticated worker, because the worker resolved it from the cap.
- Bridge road: a new pi-gateway message `delegate_request {requestId, prompt, target, model?, thinking?}` (pi → server) and `delegate_result {requestId, ok, childTaskId?, code?, message?}` (server → pi). The server takes the parent from the bridge connection's registered session id. It refuses with `parent_not_owned_by_worker` if that session is worker-backed. A container bridge must use the relay so that the snapshot is taken by the worker that owns the worktree.
- REST road: `parentSessionId` is a body claim. It is accepted only at tier `control` and only for a live session that is not worker-backed. Control tier can already prompt and stop that session, so naming it as a parent grants nothing new.

Rejected: a `parentSessionId` field on the bridge message. That would be redundant with the connection and could be spoofed.

### D4 Stop cascades by default; detach is explicit (durable)

Context: S5 left children running after their parent stopped. In cloudroom, children are torn down with their parent unless they are detached (`POST /v1/sessions/{id}/detach`).

Choice: stopping, or a terminal transition of a task or host session, stops its descendants in post-order (deepest first). Each descendant goes through the core stop path, which makes a final return before `docker rm`, so no committed work is lost. Policy key `worker.nested.onParentExit: "stop" | "detach"`, default `"stop"`; `"detach"` promotes children to roots instead. Detach is operator-only (REST `POST /api/worker/tasks/:taskId/detach`, plus a browser message `worker_task_detach` at tier `control`). Detach re-bases the subtree: the detached node gets depth 0 and `rootId` = its own id, and each descendant gets `depth -= oldDepth` and `rootId` = the detached node. Budgets are recomputed from live tasks, never stored as counters.

Rejected:
- Orphaning children (S5 behaviour): leaks slots and budget with nobody listening.
- Agent-initiated detach: an agent could escape its tree budget.

### D5 Worker-side delegate pipeline

For `POST /worker/delegate`:

1. Resolve the cap; parse the body (≤ 64 KiB).
2. Pre-check depth.
3. Send the reserve frame.
4. Force-return the parent via the core return path and wait for the ack of `refs/worker/<parentTaskId>` = `parentHead`.
5. Build the snapshot: `cp $(git rev-parse --git-path index) tmp`, then `GIT_INDEX_FILE=tmp git add -A`, `write-tree`, `commit-tree -p HEAD`, run in the parent worktree with `core.hooksPath=/dev/null`.
6. `update-ref refs/child-snap/<childTaskId>`.
7. `git bundle create - refs/child-snap/<childTaskId> ^<parentHead>`, then upload.
8. Respond `{childTaskId, targetWorkerId}`.

Temporary refs and the index copy are cleaned up in `finally`. Requests for the same parent are serialized so that force-returns do not interleave.

### D6 Locality-first scheduling (one line)

When the target is `any`, `worker-scheduler` first tries the parent's worker. It falls back to the core ranking (warm repo cache, then least-loaded ratio). If the child lands on the same worker, that worker gets `childSnap` straight from its local `refs/child-snap/<childTaskId>`, and the server sends no bundle in `worker_spawn` (flag `snapshotLocal: true`).

### D7 fetch-child (one line)

If `pi/<childTaskId>` exists in the shared cache and equals the server's `refs/worker/<childTaskId>`, nothing is transferred. Otherwise the worker calls `GET /api/worker/tasks/:parentTaskId/children/:childTaskId/bundle`. The server builds `refs/worker/<child> ^refs/worker/<parent> ^<advertised heads>`, and the worker fetches it into the cache as `refs/heads/pi/<childTaskId>`. The response is `{branch, head, diffstat}`. The agent merges.

### D8 Child reports (one line)

On a child's turn end (session `agent_end` / idle), and when it reaches a terminal state, the server builds a ≤ 4 KiB markdown report (`[child <id> <state>] head <sha>`, diffstat vs `refs/worker-snap/<child>`, last assistant message cut to 2 KiB, a hint `delegate fetch <id>`). It sends the report to the parent session with `sendToSession(parentSessionId, {type:"send_prompt", delivery:"followUp"})`. An undeliverable report (parent has no bridge) is logged and dropped. The child's refs stay available.

### D9 delegate tool lives in the bridge (one line)

The worker image already ships `/app/packages/extension/src/bridge.ts`, so the tool travels with the bridge. Host sessions get it too. The tool branches on `PI_WORKER_CAP`/`PI_WORKER_RELAY`.

### D10 Observability (one line)

- Each delegate outcome is logged once as `{event:"worker.delegate", parentTaskId|parentSessionId, childTaskId?, code, ms, bundleBytes}` on both worker and server.
- Counters per code are exposed in the existing worker state snapshot.
- Cascade and detach log the affected task ids.
- Caps and prompts are never logged; only prompt byte length is.

```mermaid
sequenceDiagram
    participant C as Parent container (delegate tool)
    participant W as Parent worker relay
    participant S as Server
    participant T as Target worker
    participant P as Parent session (bridge)
    C->>W: POST /worker/delegate (x-pi-worker-cap, JSON prompt)
    W->>W: cap to taskId, depth pre-check
    W->>S: worker_delegate_reserve (WS)
    S->>S: ownership, parent running, depth, tree budget, rate, pick target (locality)
    S-->>W: worker_delegate_reserved (childTaskId, target)
    W->>S: force return parent (POST .../return)
    W->>W: temp-index snapshot, bundle childSnap ^parentHead
    W->>S: POST .../children/:child/snapshot (octet-stream)
    S->>S: bundle verify, fetch refs/worker-snap/child
    S->>T: worker_spawn (child, delta or snapshotLocal)
    T->>T: worktree add pi/child, docker run
    T->>S: returns refs/worker/child per turn
    S->>P: followUp report (child id, head, diffstat)
    C->>W: POST /worker/fetch-child
    W->>W: pi/child into shared cache (bundle if remote)
```

## Seams under test

- Worker relay HTTP (`/worker/delegate`, `/worker/fetch-child`, `/worker/children`) against a fake server channel. Catches: cap auth, body validation, pre-check, reserve-before-snapshot ordering, cleanup. Misses: real docker networking.
- `/ws/worker` reserve frames handled in `worker-ws-handler`. Catches: ownership, limits, rate, reservation TTL, error codes. Misses: the HTTP upload path.
- Child HTTP routes (`POST .../children/:child/snapshot`, `GET .../children/:child/bundle`) with temp git repos. Catches: route tier, ownership, bundle verify, ref names, lineage ancestry. Misses: cross-machine latency.
- Task tree store, a pure module (new, `packages/server/src/worker/worker-task-tree.ts`, so limits, cascade order and re-basing can be unit tested without IO). Catches: depth/budget math, post-order cascade, detach re-basing, legacy load. Misses: stopping real processes.
- pi-gateway `delegate_request`/`delegate_result` against the server handler. Catches: parent-from-connection, refusal for worker-backed sessions. Misses: LLM tool-call behaviour.
- `POST /api/session/spawn` with `parentSessionId`. Catches: 400/403 combinations. Misses: none.
- Child report delivery through `sendToSession` (spy). Catches: report shape, followUp delivery, detached children silent. Misses: how the parent LLM reacts.
- Client task tree and session card parent link (vitest + Testing Library). Catches: nesting, cascade count in confirm, parent navigation. Misses: visual layout (covered by docs-site capture).
- Docker E2E (opt-in, `tests/e2e/` harness with 2 workers on loopback). Catches: the S5 matrix end to end (child, grandchild, depth refusal, budget refusal, cascade). Misses: real remote network.

## Risks / Trade-offs

- [Parent's uncommitted changes appear in the child as a snapshot commit, and merging the child brings that commit back] → the report and fetch response name `childSnap`. Identical content merges cleanly. Documented in the user page.
- [Report storms: a chatty child sends a follow-up after every turn] → one report per child turn end. The per-parent rate limit bounds the number of children. A config key `worker.nested.reports: "turn" | "final" | "off"` (default `"turn"`).
- [Cascade stops work the operator wanted kept] → final return before stop preserves commits in `refs/worker/*`. The Stop confirmation shows the descendant count. Detach is available beforehand.
- [Worker restart loses caps] → re-adopted tasks cannot delegate until recreated. This is visible as `bad_capability` in the tool result. Accepted: caps are never persisted (D1).
- [Reservation leak if a worker disconnects mid-pipeline] → TTL expiry releases the slot and budget. A disconnect also releases all of that worker's pending reservations.
- [Host-session root snapshot reads the host worktree while the agent edits it] → same temp-index technique as the core root snapshot; the snapshot is atomic per `write-tree`.

## Migration Plan

- **State migration**: task JSON gains optional `parentId`, `rootId`, `depth`, `parentSessionId`. The loader defaults missing fields to the root shape. No rewrite at startup: fields are written on the next save.
- **Compatibility**:
  - New `/ws/worker` frames are additive. A server that receives an unknown frame from a newer worker ignores it, and the worker times out the reserve and maps it to `no_worker_available`.
  - A worker without nested support never sends reserve frames.
  - `worker_hello_ack.limits` is optional. A worker missing it skips the pre-check and relies on the server.
  - The pi-gateway `delegate_request` is additive. An older server ignores it, so the bridge tool times out after 30 s with `delegation_unsupported`.
  - REST `parentSessionId` is optional.
- **Rollback**: deploy the previous server. Tree fields remain in JSON but are ignored, so children behave as roots (no cascade, no reports). Host refs remain valid git refs. Turning nesting off without a rollback: `worker.nested.maxDepth = 0` makes every delegate return `depth_exceeded`.

## Open Questions

- Whether `GET /worker/children` should include the last report text or only state and head. This can be decided during implementation without changing the specs, since the spec only requires that `list` exists.
