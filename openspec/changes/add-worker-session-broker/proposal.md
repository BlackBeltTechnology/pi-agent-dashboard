# Proposal

## Why

`add-remote-worker-delegation` runs a session in a container on a worker machine, but most dashboard features behind the chat still assume the session's cwd, PIDs and ports are on the dashboard host. For a worker session the file viewer, search, terminal, git panel, session-diff git enrichment, live preview, resume/fork and force-kill either fail or are refused. This change adds a server-side **session locality** seam: each route that touches a cwd, PID or port resolves where the session runs and, for a worker task, sends the operation to a broker in the worker daemon. The local path stays unchanged.

## What Changes

- **Session locality seam** (server): `resolveLocality(sessionId | cwd)` returns one of three values:
  - `local`: unchanged behaviour.
  - `worker`: `{workerId, taskId, generation, worktreePath}`.
  - `remote`: a foreign paired device, with its existing refusals.

  Every route that touches a cwd, PID or port calls it first. Worker localities go to a `WorkerBroker` client. Feature flag `worker.broker.enabled` (default `false` until the E2E gate passes).
- **Worker broker** (in `pi-dashboard-worker`): it runs the operations below. Each one is confined to the task worktree, with path containment and symlink-escape checks re-done on the worker.
  - Files: `fs.read`, `fs.list`, `fs.stat`, `fs.write` (atomic, size-capped) and `fs.grep` (ripgrep, or a bounded scan).
  - Git: `git.exec`, limited to an allowlist of read verbs and run inside the task container.
  - Terminal: `term.open`, `term.resize`, `term.input`, `term.close`. Each is an exec TTY in the task container.
  - Preview: `port.forward`, which reaches a loopback port inside the container.
  - Session: `session.resume` / `session.fork`.
  - Kill: `proc.kill`, a container kill ladder (SIGTERM pi → `docker stop` → `docker kill`). The usual final return still runs, so no committed work is lost.
- **Protocol** (additive in `packages/shared/src/worker-protocol.ts`, same `v` rules as change 1 D1):
  - Frames: `worker_broker_request`, `worker_broker_response`, `worker_broker_progress`, `worker_broker_cancel`.
  - Hello capability `broker: 1`.
  - Duplex streams for terminals and port-forward connections: `/ws/worker/stream/:streamId`, scope `worker`.
  - Bulk bodies over HTTP: `GET /api/worker/broker/:reqId/payload` and `POST /api/worker/broker/:reqId/result`, which only the owning worker may call.
- **Session persistence on workers:**
  - A per-task sessions volume `<workerHome>/sessions/<taskId>` keeps the pi `.jsonl` after the container is removed.
  - Ended worker sessions stay resumable until `worker.broker.sessionRetention` (default 7 d).
  - The task store records the session ↔ task binding, so ended worker sessions are listed after a server restart without scanning the host.
- **Resume / fork / rewind for worker sessions:**
  - Resume restarts the same task on the same worker from `pi/<taskId>` and the retained `.jsonl`, at the same cwd path.
  - Fork, or resume when the worker is gone, becomes a new task based on `refs/worker/<taskId>`. Its `.jsonl` is copied from the worker, or seeded from the server-retained transcript.
- **In-session spawns inherit locality:**
  - A server-side spawn without a target inherits the caller's worker when its parent session or cwd is worker-backed. This covers plugin `spawnSession`, the agent-teams driver, automation actions and the MCP spawn tool.
  - An explicit `local` target with a worker cwd is refused (`worker_cwd_not_local`).
- **Plugin `cwdAccess` facade** in the plugin runtime: `readFile` / `list` / `stat` / `writeFile` / allowlisted `git`, resolved by locality. The following move onto it:
  - the OpenSpec panel, polling and task toggle, using the existing local-derivation path with no CLI on the worker;
  - opening flow files;
  - session-diff git enrichment.
- **Vault over relay:** values are delivered to a worker-relayed session only when all of these hold:
  - the hub proves TLS on the worker→server hop itself;
  - the session is bound to a live task of that worker;
  - the operator opted that worker in (`vaultDelivery`).

  Otherwise the session is refused with a named cause.
- **UI:** worker sessions get the same panels. A feature the worker cannot serve shows a "Not available on worker" state with a reason instead of an error. This covers the KB panel, CodeGraph panel, automation file triggers, MCP client live list, open-in-system, code-server `/editor/`, and macOS-only tools.

Non-goals (deferred or refused; documented in the UI and docs):
- macOS-only tools on workers (apple-tools, desktop control, Electron embedded browser).
- An interactive pi TUI inside the container (rpc mode only). The terminal broker gives a shell instead.
- First-spawn latency (owned by change 1 budgets).
- Memory continuity (hermes memory / context-mode export/import). Containers start without memory, as change 3 D6 sets.
- A worker-side runner for dashboard server plugins. The KB and CodeGraph panels and automation file watchers are marked unavailable; the agent-side kb works in the container through change 3 D7.
- Git mutations from the git panel on a worker worktree (commit/checkout/stash). Review stays on `refs/worker/*` (change 1 D11).
- code-server `/editor/` for worker sessions.
- Moving a live session between worker and host (teleport).
- Push filesystem watching on worker cwds. OpenSpec uses a periodic poll instead.

## Capabilities

### New Capabilities
- `worker-session-broker`: session locality resolution and its persistence. Also the worker-side broker operations (fs, grep, git, terminal, port-forward, resume/fork, kill), their transport, containment, tiers, timeouts, audit, the plugin `cwdAccess` facade, spawn locality inheritance, the feature flag and the "not available on worker" contract.

### Modified Capabilities
- `force-kill-handler`: a worker-backed session is no longer refused as "not on this host". It is killed through the worker's container ladder.
- `session-diff-extraction`: git enrichment for a worker session comes from the worker's task container.
- `editor-file-search`: content search for a worker cwd runs on the worker.
- `live-server-preview`: a loopback port target of a worker session is reached inside its container through the worker, never as host loopback.
- `terminal-emulator`: terminals for a worker session run as an exec TTY in the task container.
- `session-resume`: worker sessions can be resumed and forked.
- `file-read-containment`: worker paths are contained on the worker, against the task worktree only.
- `server-openspec-polling`: worker-backed directories are polled through the worker without the CLI.
- `credential-delivery`: delivery to worker-relayed sessions under task binding and a per-worker opt-in.
- `session-spawn`: spawns with no target inherit the parent's worker locality.

## Impact

- Code:
  - Server: new `packages/server/src/worker/session-locality.ts`, `worker-broker-client.ts` and `worker-stream-hub.ts`.
  - Locality branches in:
    - `routes/file-routes.ts`, `routes/file-write-binary-routes.ts`, `routes/grep-routes.ts`, `routes/git-routes.ts`
    - `session/session-diff.ts` (`enrichWithGitDiff`), `session/session-diff-source.ts`
    - `terminal/terminal-manager.ts`, `terminal/terminal-gateway.ts`
    - `live-server/live-server-manager.ts`
    - `browser-handlers/session-action-handler.ts` (resume/fork and `forceKillSession`), `session/session-origin.ts` (`decideResume`)
    - `spawn-process/process-manager.ts` (`spawnPiSession` inheritance)
    - `attachments/original-store.ts`, `vault/vault-delivery-hub.ts`
    - `openspec/openspec-poll-worker-pool.ts`, `routes/openspec-routes.ts`
  - Shared: `packages/shared/src/worker-protocol.ts`, `route-tiers.ts`.
  - Plugin runtime: `packages/dashboard-plugin-runtime/src/server/server-context.ts` (`cwdAccess`).
  - Flows plugin: `packages/flows-plugin/src/server/flow-files.ts`.
  - Worker: `packages/worker/src/broker/*`.
  - Client: panels gain the "Not available on worker" state.
- APIs: everything is additive. New frames and hello capability, the WS path `/ws/worker/stream/:streamId` (scope `worker`, worker devices only), and the routes `/api/worker/broker/:reqId/{payload,result}`. Existing REST/WS shapes are unchanged. Responses for worker sessions may carry a new `code` (`worker_offline`, `worker_op_timeout`, `worker_unsupported`, `stale_task`, `worker_broker_disabled`).
- State: the task store gains optional fields (`sessionId`, `sessionFile`, `generation`, `resumable`, `retainUntil`). The worker gains `<workerHome>/sessions/<taskId>`. Paired-device rows for workers gain an optional `vaultDelivery`.
- Dependencies: none new in the server. On the worker: `rg` (optional; falls back to a bounded scan) and the runtime's Engine API socket for TTY exec (docker, or podman's compatible API service).
- Docs: `packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx` (feature parity table, unavailable features)
- Docs: `packages/docs-site/src/content/docs/sessions/start-stop-sessions.mdx` (resume/fork/kill on workers)
- Docs: `docs/architecture.md` (session locality seam), through DocScribe

## Discipline Skills

- **`security-hardening`** — the broker runs operator-requested file, git, terminal and port operations against an untrusted YOLO container. Required: containment and symlink-escape re-checks on the worker; git only inside the container, so agent-controlled git config never runs on the worker host; a terminal at tier `operate` only; a new worker-scoped stream path; vault delivery over a relay.
- **`performance-optimization`** — budgets: file read p50 ≤ 150 ms (LAN), terminal keystroke echo ≤ 100 ms (LAN), first grep result ≤ 500 ms; also PTY back-pressure and streaming of large file bodies.
- **`observability-instrumentation`** — new WS stream path, broker routes and frames: a per-op audit log and latency/outcome metrics.
- **`doubt-driven-review`** — irreversible public surface: `worker_broker_*` frames, `/ws/worker/stream/:streamId`, `/api/worker/broker/*`, the `cwdAccess` plugin API, and the task-store schema for resumable tasks.
