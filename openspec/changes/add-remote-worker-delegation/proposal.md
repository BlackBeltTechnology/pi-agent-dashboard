# Proposal

## Why

Every pi session the dashboard spawns runs on the dashboard host, on the host's checkout, with the host's permissions. Users want to hand a git project (or a fresh worktree of it) to one or more other machines — cloudroom-style — and keep driving it from the same dashboard, including from a remote Electron client over a tunnel. Spikes S1–S4 and S6 (`docs/research/remote-worker-delegation.md`) proved the full round trip works with git bundles, a per-machine worker daemon, a container per task and a credential-free relay, including one real model turn on a second machine, so the core can now be built for real.

## What Changes

- New package `packages/worker` (npm `@blackbelt-technology/pi-dashboard-worker`, bin `pi-dashboard-worker`): one daemon per physical machine, many daemons per dashboard, N task slots each.
  - `pi-dashboard-worker pair <url> --token-file <f>` pairs over HTTPS (or loopback/tailnet) with a worker token the operator issues on the dashboard, and pins the server's Ed25519 fingerprint; `start` runs the daemon; `status` prints slots, tasks and cache heads.
  - Dials OUT to the dashboard over a ticketed core WebSocket `/ws/worker` (reconnect with backoff, heartbeat), advertising capacity, runtimes (`docker`, `podman`) and repo-cache heads.
  - Keeps a bare repo cache per repo (`<workerHome>/cache/<repoKey>.git`) that containers can only read, and a separate git repository per task (`<workerHome>/tasks/<taskId>`, branch `pi/<taskId>`). Git never runs on an agent-writable repository outside a container.
  - Runs each task in a docker/podman container with a YOLO profile (container is the isolation boundary): non-root, `--init`, no docker socket, cpu/mem limits, hooks off, injected git identity, `GIT_LFS_SKIP_SMUDGE=1`, secrets only as 0600 file mounts.
  - Relays the container's dashboard traffic: the container holds only `PI_DASHBOARD_TOKEN=relay-placeholder`; relay HTTP allowlist is `POST /api/ws-ticket` (answered by the relay), everything else 403 `relay_path_not_allowed`; bridge WS forwarded to the task's own path `/ws/worker/bridge/:taskId`, which works behind an HTTP tunnel and accepts only session frames.
  - Watches `pi/<taskId>` and uploads return bundles; stop = final return, container removal, slot freed. The task folder is deleted only once nothing in it would be lost. Persistent local state survives daemon restart.
- New server module `packages/server/src/worker/`: worker registry, scheduler (free slots + warm-cache locality), host snapshot (temp index — includes uncommitted and untracked non-ignored files, never touches the real index), delta bundles against advertised heads, bundle store with GC, return ingest (`git bundle verify` + fetch into `refs/worker/<taskId>`), persisted task store under `~/.pi/dashboard/workers/` reconciled with workers on reconnect.
- New core WS ticket scope `worker` (minted at `POST /api/worker/ticket` with a worker bearer); new bulk HTTP routes `GET /api/worker/tasks/:taskId/bundle/{base,snapshot}` and `POST /api/worker/tasks/:taskId/return`.
- Worker bearers expire after 30 idle days (moved by requests and heartbeats); an expired worker needs a renewed token. Requests that carry a credential never follow a redirect.
- A repository with a cwd policy on it or on any folder inside it cannot be delegated.
- REST `POST /api/session/spawn` and browser `spawn_session` gain a `target` (local | worker id | any worker). A worker target takes its own path before any local spawn step, with its own prepare and register timeouts; local spawns are unchanged.
- Delegated work reaches the host repo as `refs/worker/<taskId>`; diff-stat, merge, push and PR run on the host repo. They publish only the agent's commits; files that were uncommitted at delegation stay local unless the user includes them after seeing the list. These operator routes live under `/api/worker-tasks/*`, which refuses worker bearers, so a stolen worker token cannot merge or push.
- Default-deny network for task containers: only the relay and an operator-owned host allowlist (default: the model provider hosts) are reachable. A worker that cannot prove this isolation offers no slots.
- Per-project container image and required tools, chosen by an operator and checked before the agent starts, so the agent can run the project's own tests.
- Client: spawn and worktree dialogs gain a "Run on" target (Local | worker `<id>` | Any worker); Settings gains a Workers section (paired workers, status, slots, tasks); delegated session cards show a worker badge and a stop action.
- Mockup: openspec/changes/add-remote-worker-delegation/mockups/2026-12-24-run-on-worker (in this change)
- Performance budgets from the spikes: warm spawn ≤ 5 s on this monorepo, delta bundle ≪ 1 MB when the worker cache holds the base, return ingest ≤ 200 ms.

Non-goals (deferred by the user to named follow-ups or later work):
- Nested delegation from a worker session (change `add-nested-worker-delegation`).
- Provisioning host extensions/packages into the container (change `add-worker-extension-provisioning`); this change runs only the image-bundled bridge.
- Teleport (moving a session's history host↔worker), sleep/wake of idle containers, VM backends, LFS object transfer.
- Building a project image on the worker from the repository's Dockerfile.

## Capabilities

### New Capabilities
- `remote-worker-delegation`: server-side delegation of a session to a paired worker — worker registry and channel, scheduling, snapshot and delta transfer, return ingest into `refs/worker/<taskId>`, task persistence and reconciliation, stop, and git review flows on returned refs.
- `worker-daemon`: the per-machine `pi-dashboard-worker` daemon — pairing with server pinning, control-channel lifecycle, repo cache and per-task worktree, container runtime and YOLO profile, credential-free relay, return bundles, cleanup, local state and CLI.

### Modified Capabilities
- `session-spawn`: spawn requests accept a run-on target that delegates to a worker.
- `bearer-device-auth`: workers get their own device registry, token issuance, ticket route and idle expiry; every existing bearer check refuses a worker bearer.
- `trusted-networks`: worker channels are never admitted by network trust.
- `pi-gateway-auth`: a task's bridge connects on a worker-only path, stays bound to its task across reconnects and may send only allowlisted frames.
- `host-cwd-policy`: a worker-targeted spawn on a folder with a policy is refused.
- `spawn-correlation`: delegated sessions carry the spawn token to the container and get their own register timeout.
- `worktree-spawn-dialog`: the dialog offers a "Run on" target.

## Impact

- Code: new `packages/worker/`; new `packages/server/src/worker/`; `packages/server/src/auth/ws-ticket.ts` (`CORE_WS_ROUTE_SCOPES`), `server.ts` (`/api/ws-ticket`, upgrade routing for `/ws/worker`), the identity floor and road gate (worker routes), `browser-handlers/session-action-handler.ts`, `session/session-api.ts`, `git-worktree/git-operations.ts` (ref-mode review ops); `packages/shared/src/worker-protocol.ts` (new), `route-tiers.ts`, `ws-message-tiers.ts`, `browser-protocol.ts`; client spawn/worktree dialogs, Settings, session card.
- APIs: new WS scope `worker` + paths `/ws/worker` and `/ws/worker/bridge/:taskId`; new worker-only routes `/api/worker/*` and operator routes `/api/worker-tasks/*`, `/api/worker-projects/*` and `/api/worker-devices`; additive `target` field on spawn REST/WS; new browser frames for worker list and tasks. All additive — old clients and servers ignore unknown fields.
- State: new persisted JSON under `~/.pi/dashboard/workers/`; new host refs `refs/worker-snap/*`, `refs/worker/*`, `refs/worker-base/*`, `refs/worker-prev/*`, `refs/worker-pub/*`; worker devices in `worker-devices.json` and `revoked-worker-devices.json`.
- Dependencies: none new in server; worker daemon is plain Node with no runtime deps; requires `git` (≥ 2.40 on the host for merge, push and PR of returned work) and `docker` or `podman` on worker machines.
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx (NEW page, registered in packages/docs-site/src/docs-registry.ts)
- Docs: packages/docs-site/src/content/docs/git/worktree-dialogs.mdx
- Docs: packages/docs-site/src/content/docs/sessions/start-stop-sessions.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- **`security-hardening`** — new paired-device kind, new ticket scope, untrusted bundles from workers, relay and egress allowlists, image allowlist, container YOLO profile, secret mounts.
- **`doubt-driven-review`** — irreversible public surfaces: WS scope `worker`, `worker-protocol.ts` frames, `/api/worker/*` and `/api/worker-tasks/*` routes, `refs/worker/*` namespace, worker CLI.
- **`performance-optimization`** — transfer budgets (warm spawn ≤ 5 s, delta ≪ 1 MB, return ingest ≤ 200 ms) and bundle-store GC.
- **`observability-instrumentation`** — new WS channel, new endpoints and the worker daemon need structured logs and task/transfer timings.
- **`systematic-debugging`** / **`node-inspect-debugger`** — opaque cross-process state (worker WS, relay, container bridge) when a task stalls.
