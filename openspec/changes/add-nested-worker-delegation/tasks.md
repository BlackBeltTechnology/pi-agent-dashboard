# Tasks

## 1. Task tree model and persistence

Blocked by: none

- [ ] 1.1 Write failing unit tests (seam: task tree store) in `packages/server/src/worker/__tests__/worker-task-tree.test.ts`. Cover: depth = parent depth + 1, host-session parent counts as depth 0, live-task budget per root including reservations, post-order (deepest-first) cascade list, detach re-basing (`rootId`/`depth` of subtree), detach of a root is a no-op. Verify they fail.
- [ ] 1.2 Implement the pure module `packages/server/src/worker/worker-task-tree.ts` (budgets computed from live tasks, never stored counters) and verify 1.1 passes.
- [ ] 1.3 Extend `worker-task-store.ts` task records with optional `parentId`, `rootId`, `depth`, `parentSessionId`. The legacy loader defaults them to the root shape. Add a test that loads a fixture JSON with no tree fields and round-trips a child across a simulated restart. Verify it passes.
- [ ] 1.4 Add `worker.nested` config keys (`maxDepth`=2, `maxTreeTasks`=4, `delegatePerMinute`=6, `reservationTtlMs`=60000, `onParentExit`="stop", `reports`="turn") with defaults and validation. Verify with a config-loader unit test.

## 2. Reserve protocol and server admission

Blocked by: 1

- [ ] 2.1 Add to `packages/shared/src/worker-protocol.ts`: optional `limits {maxDepth, maxTreeTasks, delegatePerMinute}` on `worker_hello_ack`, plus frames `worker_delegate_reserve`, `worker_delegate_reserved`, `worker_delegate_rejected` and error-code union `depth_exceeded | tree_budget_exceeded | parent_not_owned_by_worker | parent_not_running | no_worker_available | rate_limited | reservation_expired`. Verify with a type-level test and a frame-guard unit test.
- [ ] 2.2 Write failing tests (seam: `/ws/worker` reserve frames) covering: parent owned by another worker → `parent_not_owned_by_worker`; exited parent → `parent_not_running`; depth/budget/rate breaches; explicit full target → `no_worker_available`; `any` prefers the parent's worker; TTL expiry releases slot and budget; worker disconnect releases its reservations. Verify they fail.
- [ ] 2.3 Implement reserve handling in `worker-ws-handler.ts` + `worker-scheduler.ts` (locality-first for `any`, token-bucket rate per parent, reservation table with TTL) and send `limits` in `worker_hello_ack`. Verify 2.2 passes.
- [ ] 2.4 Emit `worker.delegate` structured log lines and per-code counters in the worker state snapshot (prompt byte length only, never prompt or cap). Verify with a log-capture test.

- [ ] 2.5 Task policy, server side (design D11): tests first on the task-store, scheduler and reserve seams. Cover: root and host-session child get the worker policy; deeper child gets parent ∩ target; a parent without a stored policy; `any` skips a worker without `taskPolicy: 1`; named target → `policy_not_satisfiable` with `capability_missing` or `no_common_egress`. Then add `policy` and `taskPolicy` to `worker_hello`, `policy` to `worker_spawn` and the task record, and the new error codes to the 2.1 union. Verify they pass.
- [ ] 2.6 Retry key, server side (design D12): tests first on the reserve seam. Cover: a repeat returns the same child and uses no slot, budget or rate; the same id from two parents gives two children; changed content → `request_id_conflict`; an expired reservation → `reservation_expired`; dedupe after a simulated restart. Then store `requestId` and `requestHash` on the reservation and child record. Verify they pass.

## 3. Child snapshot upload and child spawn

Blocked by: 2

- [ ] 3.1 Write failing tests (seam: child HTTP routes, temp git repos) for `POST /api/worker/tasks/:parentTaskId/children/:childTaskId/snapshot`. Cover: non-worker bearer → 403; worker not owning parent → `parent_not_owned_by_worker`; unknown/expired reservation → 410 `reservation_expired`; bundle failing `git bundle verify` → rejected, reservation released, no refs; valid bundle → `refs/worker-snap/<childTaskId>` exists and `refs/worker/<parentTaskId>` is its parent. Verify they fail.
- [ ] 3.2 Implement the route in `packages/server/src/worker/` and register it worker-device-only at tier `operate` in `packages/shared/src/route-tiers.ts`. On success, persist the child task (tree fields from 1.2) and dispatch `worker_spawn` to the target, with `snapshotLocal: true` when the target is the parent's worker. Verify 3.1 passes and route-tier tests pass.
- [ ] 3.3 Worker: honour `snapshotLocal` by creating `pi/<childTaskId>` from local `refs/child-snap/<childTaskId>` with no bundle download. Verify with a worker unit test using a temp cache repo.

- [ ] 3.4 Make a repeated snapshot upload for an existing child return the first result without a second `worker_spawn`. Verify with a route test.

## 4. Worker capability and `/worker/delegate`

Blocked by: 3

- [ ] 4.1 Write failing tests (seam: worker relay HTTP, fake server channel). Cover:
  - container env contains `PI_WORKER_CAP` (≥24 bytes base64url), `PI_WORKER_RELAY` and `PI_WORKER_DEPTH`, and the cap is absent from every outbound frame and request
  - missing/unknown/revoked cap → 403 `bad_capability`
  - body over 64 KiB → 413; missing prompt → 400; query `prompt` ignored
  - depth pre-check rejects before any git command
  - reserve rejection creates no snapshot
  - `/api/session/spawn` through the relay still → 403 `relay_path_not_allowed`

  Verify they fail.
- [ ] 4.2 Implement the cap table in `packages/worker` (constant-time compare, revoke on task end, never logged or persisted) and inject the env into task containers. Verify the 4.1 env and cap cases pass.
- [ ] 4.3 Implement the `POST /worker/delegate` pipeline (design D5): pre-check → reserve → force-return parent and await ack → temp-index snapshot with `core.hooksPath=/dev/null` → `refs/child-snap/<childTaskId>` → bundle `^parentHead` → upload → `{childTaskId, targetWorkerId}`, serialized per parent, with temp refs and index cleaned up in `finally`. Verify 4.1 passes, plus a temp-repo test that the parent's `git status` and index are unchanged after delegation while the child snapshot holds the uncommitted and untracked files.

- [ ] 4.4 Enforce the task policy on the worker (design D11): egress proxy and credential-adding relay routes use `worker_spawn.policy` ∩ own settings. Verify with proxy and relay tests: a host only on the worker's list is refused, a host only in the frame is refused, an unknown grant is ignored, a `policy` body field has no effect.
- [ ] 4.5 Relay retry handling (design D12): create a missing `requestId`, join a repeat to the running pipeline. Verify with a relay test that two concurrent posts with one id build one snapshot and get the same reply.
- [ ] 4.6 Run `security-hardening` over groups 2–4 (policy intersection, retry key scope, cap handling) and resolve the findings.

## 5. fetch-child and children list

Blocked by: 4

- [ ] 5.1 Write failing tests (seam: child HTTP routes + worker relay HTTP) for `GET /api/worker/tasks/:parentTaskId/children/:childTaskId/bundle`. Cover: ownership check; bundle excludes `refs/worker/<parent>` and advertised heads. Also cover `POST /worker/fetch-child`: a non-child id gets 403 `parent_not_owned_by_worker`; a same-worker child transfers zero bytes; a remote child yields `pi/<childTaskId>` at the returned head; parent HEAD and index unchanged. Verify they fail.
- [ ] 5.2 Implement the server bundle route (tier entry in `route-tiers.ts`) and the worker `fetch-child` (response `{branch, head, diffstat}`). Verify 5.1 passes.
- [ ] 5.3 Implement `GET /worker/children` (child id, worker, depth, state, head) backed by a server lookup over the worker channel. Verify with a relay test.

## 6. Stop cascade and detach

Blocked by: 3

- [ ] 6.1 Write failing tests (seam: task tree store + `/ws/worker` stop frames). Cover: stopping a root stops its grandchild, then child, then root, each one's final return arriving before its `worker_stop`; a parent's unexpected terminal transition cascades; `onParentExit: "detach"` promotes children instead. Verify they fail.
- [ ] 6.2 Implement the cascade in `packages/server/src/worker/` using the core stop path, logging affected task ids. Verify 6.1 passes.
- [ ] 6.3 Write failing tests for `POST /api/worker-tasks/:taskId/detach` and browser message `worker_task_detach` (tier `control` in `ws-message-tiers.ts`). Cover: detached child survives its parent's stop; budgets split per spec; detaching a root is a no-op; observe tier refused. Verify they fail. Then implement and verify they pass.

## 7. Child reports to the parent session

Blocked by: 3

- [ ] 7.1 Write failing tests (seam: report delivery via `sendToSession` spy). Cover: on child turn end and on terminal state, the parent session gets `send_prompt` with `delivery: "followUp"` and a report containing child id, state, head sha, diffstat vs `refs/worker-snap/<child>`, and the last assistant message cut to 2 KiB (report ≤ 4 KiB); detached children and `reports: "off"` are silent; `reports: "final"` sends terminal only; a parent with no bridge gets the report logged and dropped. Verify they fail.
- [ ] 7.2 Implement the report builder and delivery in `packages/server/src/worker/`, wired to child session turn-end and task terminal events. Verify 7.1 passes.

## 8. Host sessions as tree roots

Blocked by: 3

- [ ] 8.1 Add pi-gateway messages `delegate_request {requestId, prompt, target, model?, thinking?}` and `delegate_result {requestId, ok, childTaskId?, code?, message?}` to the shared protocol. Write failing tests (seam: pi-gateway delegate handler). Cover: the parent is taken from the bridge connection's session; a worker-backed session is refused with `parent_not_owned_by_worker`; a depth-1 task is created with `parentSessionId` from a snapshot of the host cwd; limits apply. Verify they fail.
- [ ] 8.2 Implement the handler, reusing the core root-snapshot path and the reserve/admission logic from group 2. Verify 8.1 passes.
- [ ] 8.3 Write failing tests (seam: `POST /api/session/spawn`). Cover: `parentSessionId` with a worker target creates a depth-1 child; without a worker target → 400; a worker-backed or dead session → 403/409 with spec codes. Implement it in `packages/server/src/session/session-api.ts` and verify the tests pass.

## 9. `delegate` agent tool

Blocked by: 4, 5, 8

- [ ] 9.1 Write failing tests (seam: bridge tool with mocked fetch and gateway). Cover: with `PI_WORKER_CAP`/`PI_WORKER_RELAY`, actions `spawn`/`fetch`/`list` call the relay with the cap header and JSON body; without them, `spawn` sends `delegate_request`; error codes are returned verbatim; no reply within 30 s → `delegation_unsupported`. Verify they fail.
- [ ] 9.2 Implement the `delegate` tool in `packages/extension/src/` and confirm it loads from `/app/packages/extension/src/bridge.ts` in the worker image (docker image smoke: `pi --mode rpc` lists the tool). Verify 9.1 passes.
- [ ] 9.3 Update `packages/extension/.pi/skills/pi-dashboard/SKILL.md` (delegate tool, `parentSessionId` on spawn, error codes) and its directory `AGENTS.md` row. Verify the documented spawn command runs against a dev server.
- [ ] 9.4 Tool retry (design D12): one `requestId` per `spawn`, one retry with the same id after a lost connection, `outcome` `not_run` or `unknown` on every failure. Verify with mocked fetch and gateway tests, including no reply within 30 s → `delegation_unsupported` with `unknown`.

## 10. Dashboard task tree and parent link

Blocked by: 6

- [ ] 10.1 Extend the worker state broadcast to browsers with `parentId`, `rootId`, `depth`, `parentSessionId` and live child counts. Verify with a server broadcast test.
- [ ] 10.2 Write failing client tests (seam: task tree component + session card). Cover: a child is nested under its root with worker and depth shown; the Stop confirmation names the descendant count; Detach appears only on non-root tasks; the session card parent link selects the parent session; the child-count badge is shown. Verify they fail.
- [ ] 10.3 Implement the task tree view and session-card parent link in `packages/client` (keyboard-reachable actions, accessible tree semantics). Verify 10.2 passes and `npm run build` succeeds.

## 11. User documentation

Blocked by: 9, 10

- [ ] 11.1 Create `packages/docs-site/src/content/docs/flows-subagents/nested-worker-delegation.mdx` (delegate tool, limits, cascade vs detach, child reports, fetch-child + merge, snapshot-commit caveat) and register it in `packages/docs-site/src/docs-registry.ts`. Add capture targets with `covers` ids for the task tree view and re-record frames via `capture`/`capture:try`. Verify `pnpm --filter ./packages/docs-site build` passes.
- [ ] 11.2 Update `packages/docs-site/src/content/docs/sessions/session-list.mdx` for the session-card parent link and child badge. Update or add its capture target and re-record. Verify `check-frames` passes.
- [ ] 11.3 Delegate a `docs/user-features.md` bullet for nested worker delegation to DocScribe. Map it in `packages/docs-site/src/user-features-map.json`, and list the new tree view either as a capture target or in `packages/docs-site/src/inventory-exclusions.json`. Verify `check-inventory` passes.

## 12. Architecture docs and DOX rows

Blocked by: 9

- [ ] 12.1 Delegate to DocScribe the promotion of the durable decisions into `docs/architecture.md` or a `docs/remote-workers.md` section: D1 worker-local capability, D2 reserve-then-upload, D3 parent identity from the connection, D4 cascade-by-default with detach, D11 child policy ⊆ parent policy, D12 retry key. Verify each decision appears with its rejected alternatives.
- [ ] 12.2 Add or update directory `AGENTS.md` rows for every new or changed file under `packages/server/src/worker/`, `packages/worker/`, `packages/shared/src/`, `packages/extension/src/` and `packages/client/` (`See change: add-nested-worker-delegation`). Verify with `kb dox lint` on the touched directories.

## 13. Integration: S5 matrix end to end

Blocked by: 6, 7, 9

- [ ] 13.1 Add an opt-in Playwright/docker E2E in `tests/e2e/` (seam: docker E2E, 2 workers × 2 slots on loopback) reproducing the S5 matrix:
  - root → child on the other worker carrying the parent's uncommitted + untracked files
  - child → grandchild on the same worker with zero-byte transfer
  - grandchild delegate → `depth_exceeded` with no upload
  - root 3rd child → `tree_budget_exceeded` with no upload
  - lineage ancestry in the host repo
  - parent stop cascades
  - detached child survives

  Verify with `npm run test:e2e`.
- [ ] 13.2 Run `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and `npm run quality:changed`. Verify there are no failures.

## Workflow follow-up

- Run `review-code` before commit; consider the CodeRabbit ship gate given the security surface.
- Ship and archive via `ship-change` after `add-remote-worker-delegation` has shipped.
