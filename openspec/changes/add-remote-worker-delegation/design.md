# Design

## Context

See proposal.md — Why. Evidence: `docs/research/remote-worker-delegation.md` (spikes S1–S4; S4 code at `../pi-agent-dashboard-s4/packages/worker-spike-plugin/`, reference only).

Constraints from the current code:

- WS tickets are a closed core set — `CORE_WS_ROUTE_SCOPES = ["browser","terminal","live","bridge"]` in `packages/server/src/auth/ws-ticket.ts`; `routeScopeForUrl` maps paths; `/api/ws-ticket` (`server.ts`) mints, with a special `decideBridgeTicketMint` branch for `bridge`. Plugin WS routes enforce a genuinely-local peer, so they cannot carry remote workers (S4).
- Paired-device rows (`pairing/paired-devices.ts` `PairedDevice`) have `source` and `tier`, no device kind.
- `spawnPiSession` (`spawn-process/process-manager.ts`) switches on `chooseMechanism()` over `SpawnMechanism = "tmux"|"wt"|"wsl-tmux"|"headless"` (`shared/src/platform/spawn-mechanism.ts`) and requires `existsSync(cwd)` on the host.
- Correlation keys on `spawnToken` (`spawn-register-watchdog.ts`, `pendingClientCorrelations`), independent of mechanism.
- Worktree review ops (`git-worktree/git-operations.ts` `mergeWorktree`/`worktreeDiffStat`/`pushBranch`/`createPullRequest`, routes `/api/git/worktree/*`) take a host worktree cwd.
- The bridge already supports remote ticket mode (`bridge-ticket-client.ts` → `POST /api/ws-ticket {scope:"bridge"}` → `/ws/bridge`), an explicit `PI_DASHBOARD_HTTP_URL`, and treats loopback and `ws+unix:` endpoints as local (local-credential path, no ticket) — `remote-registration-gate.ts` `isRemoteEndpoint`.
- `/ws/bridge` lives on the dashboard HTTP listener, i.e. the port tunnels (zrok, tailscale, Electron remote) already expose.

## Goals / Non-Goals

**Goals:**
- Delegation works when the only reachable dashboard surface is its HTTP port behind a tunnel.
- No dashboard credential ever enters a task container; a stolen worker bearer cannot drive the dashboard.
- Server or worker restart never loses returned commits and never leaks slots.
- Spike budgets hold: warm spawn ≤ 5 s, delta ≪ 1 MB, return ingest ≤ 200 ms (monorepo, reference Mac).

**Non-Goals (design-level):**
- No multiplexing protocol; no general-purpose tunnel through the worker.
- No server-brokered model credentials (worker-local secret file only).
- No automatic merge or rebase of returned work; review stays user-driven.
- Return cadence beyond "each new commit + stop" (per-turn auto-commit is not added).

## Architecture

```mermaid
flowchart LR
    UI["Browser / Electron (remote via tunnel)"]
    subgraph Host["Dashboard host"]
        SRV["server: /ws, /ws/bridge, /ws/worker, /api/worker/*"]
        WMOD["server/src/worker: registry, scheduler, snapshot, bundle-store, task-store"]
        REPO[("host repo: refs/worker-snap/*, refs/worker/*")]
    end
    subgraph M1["Worker machine"]
        D["pi-dashboard-worker daemon"]
        R["per-task relay"]
        CACHE[("cache/<repoKey>.git + tasks/<taskId>")]
        C["container: pi YOLO + bridge (relay-placeholder token)"]
    end
    UI -->|"HTTPS/WSS"| SRV
    SRV --- WMOD --- REPO
    D -->|"/ws/worker (ticket)"| SRV
    D -->|"GET bundle / POST return (bearer)"| SRV
    R -->|"POST /api/ws-ticket + /ws/bridge pipe"| SRV
    C -->|"only to its relay"| R
    D --- CACHE
    C --- CACHE
```

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant W as Worker
    participant C as Container
    B->>S: spawn_session {cwd, target:any-worker, requestId}
    S->>S: scheduler (free slot, warm heads) → w1; snapshot → refs/worker-snap/T
    S->>S: bundle snap ^heads(w1) → bundle store; persist task T
    S->>W: worker_spawn {T, repoKey, snapSha, spawnToken, cwdRel, limits}
    W->>S: GET /api/worker/tasks/T/bundle
    W->>W: fetch into cache, worktree add -b pi/T
    W->>S: worker_task_status starting (S arms watchdog, GCs bundle)
    W->>C: run container (relay URL, spawn token)
    C->>W: POST /api/ws-ticket {bridge} (relay swaps bearer)
    C->>W: WS upgrade → piped to S /ws/bridge
    C-->>S: session_register {spawnToken} (gate: live task of w1)
    S->>B: session_added {spawnRequestId}
    C->>C: agent commits on pi/T
    W->>S: POST /api/worker/tasks/T/return (bundle snap..pi/T)
    S->>S: verify + fetch → refs/worker/T
    W->>S: worker_return_ready {head}
```

```mermaid
stateDiagram-v2
    [*] --> preparing
    preparing --> fetching
    fetching --> starting
    starting --> running
    running --> returning
    returning --> running
    running --> stopping
    stopping --> stopped
    preparing --> failed
    fetching --> failed
    starting --> failed
    running --> failed
    running --> disconnected
    disconnected --> running: worker reconnects with T
    disconnected --> lost: grace elapsed / T absent on reconnect
    stopped --> [*]
    failed --> [*]
    lost --> [*]
```

## Decisions

### D1 Control channel = core ticketed WS scope `worker` (durable)
- Context: workers dial out, often across a tunnel; server must push spawn/stop.
- Choice: add `worker` to `CORE_WS_ROUTE_SCOPES`, path `/ws/worker` in `routeScopeForUrl`, minted by `POST /api/ws-ticket {scope:"worker"}` through a dedicated `decideWorkerTicketMint` (kind `worker` + tier `operate`, enforced in the mint, never via local trust). Frames in `packages/shared/src/worker-protocol.ts`: `worker_hello`, `worker_hello_ack` (limits, heartbeat interval/timeout, protocol version), `worker_spawn`, `worker_stop`, `worker_task_status`, `worker_return_ready`, `worker_heartbeat`. Every frame carries `v`; unknown types are ignored, unknown versions refused at hello.
- Rejected: plugin WS route (local-peer only, S4); HTTP long-poll (S4 worked but needed 8 s polls under the idle timeout, seq/ack to avoid drops, and adds spawn latency).

### D2 Bulk bytes over HTTP, never WS frames
One line: `GET/POST /api/worker/tasks/:taskId/{bundle,return}` with worker bearer, streamed, size-capped (return default 256 MiB), listed in `route-tiers.ts` as `operate`; keeps WS frame-size limits and back-pressure untouched.

### D3 Bridge reachability = per-task relay pipes to the existing `/ws/bridge` (durable)
- Context: the container bridge must reach the dashboard when only the HTTP port is exposed (tunnel). Two candidates: (a) multiplex each bridge stream over the worker's `/ws/worker`; (b) the worker relay opens one ordinary WS per task to the dashboard's existing remote-bridge path `/ws/bridge`.
- Choice: (b). The relay answers `POST /api/ws-ticket` (scope `bridge` only) by forwarding with the worker bearer, and on WS upgrade opens a TCP/TLS connection to the dashboard origin, rewrites the request line to `/ws/bridge?ticket=<t>` and `Host`, then pipes bytes both ways. Server sees a normal ticketed bridge attributed to the worker device; the register gate (pi-gateway-auth delta) binds it to that worker's live task tokens.
- Why: reuses all bridge-gateway admission, heartbeat, frame-size and contention logic unchanged; one slow session cannot head-of-line-block the control channel or other sessions; no new framing, flow control or reconnection semantics; works over any tunnel that already serves `/ws/bridge` (S3 proved the TLS/HTTP-origin path). Cost: 1 + N sockets per worker — negligible at slot counts ≤ 16.
- Rejected (a): needs a stream-id framing layer, per-stream flow control and re-implementing gateway admission inside the worker handler; couples control-plane liveness to data volume.

### D4 Transfer = git snapshot + delta bundles (durable)
- Context: S1 measured tar.gz 229 MB/216 s vs full bundle 276 MB/3 s vs delta 4.1 MB/0.06 s (S4 warm delta 638 B).
- Choice: temp-index snapshot (`cp <git-dir>/index tmp; GIT_INDEX_FILE=tmp git add -A; write-tree; commit-tree -p HEAD`) → `refs/worker-snap/<taskId>`; `git bundle create` excluding advertised heads that pass `git cat-file -e`; worker `git init --bare` + `git fetch <bundle> <ref>:refs/...` (never `git clone <bundle>` — S1 pitfall); return = `git bundle create pi/<taskId> ^<snap>`; server `git bundle verify` + `git fetch --no-write-fetch-head <bundle> pi/<taskId>:refs/worker/<taskId>` + ancestry check. `repoKey` = smallest root commit. Snapshot with `baseRef` skips the temp index and uses the ref's commit.
- Rejected: tar/rsync (no delta, slow), OCI layers (heavy, no merge story), pushing to a shared remote (needs remote credentials on workers and leaks dirty state).

### D5 Device kind `worker` confines the bearer
One line: optional `kind?: "worker"` on `PairedDevice` (absent = ordinary); the auth plugin refuses a worker bearer outside `/api/ws-ticket` (scopes `worker`,`bridge`), `/api/worker/*` and `POST /api/pair/challenge` with 403 `worker_route_not_allowed`, so a stolen worker token cannot spawn, read sessions, merge or push. The prefix is reserved: `/api/worker/*` holds ONLY routes a worker calls for its own tasks. Every operator action on a task lives under `/api/worker-tasks/*`, which refuses worker bearers. A route-table test fails when a route under `/api/worker/*` accepts a non-worker device or skips the owner check.

### D5a Worker bearer expires after 30 idle days (durable)
- Context: a paired-device row without `expiresAt` never expires, so the bearer of a retired or stolen worker machine would work until someone revokes it.
- Choice:
  - A `kind: "worker"` row carries a server-held `idleExpiresAt` (epoch ms), set to now + 30 days at issuance. The token string is not rotated.
  - Authenticated use moves it to now + 30 days: any accepted worker bearer request, and any `worker_heartbeat` on that worker's live `/ws/worker` socket. Heartbeats must count, because a healthy worker can hold one socket for weeks without another HTTP request. The deadline is written to disk at most once per day per row.
  - Past the deadline every bearer route answers 401 `device_expired`. A missing or malformed `idleExpiresAt` on a worker row counts as expired. The worker stops reconnecting, reports `device_expired` and must pair again.
- Rejected: reusing `expiresAt` (`PairedDeviceRegistry.currentVerdict` also applies the browser ceiling of 30 days after pairing, which would log out an active worker); token rotation (a lost reply locks an unattended worker out).
- Limit: a thief who keeps using the bearer also keeps it alive. Revocation is the remedy. Binding the bearer to the worker's device key is a separate spike (`docs/research/remote-worker-delegation.md`).

### D5b Credential-carrying requests never follow redirects
One line: every request on which the daemon sets a credential (ticket mint, bundle, return, relay forwarding, and any relay route a later change adds, such as the model route of `add-worker-agent-home-sync` D24) goes through one helper that sets `redirect: "manual"`, treats any 3xx as `redirect_refused` and logs only the target origin; a WS upgrade answered with anything but 101 fails. The D7 proof covers the pinned origin only, so a followed redirect would send the credential to an unproven one.

### D6 Relay endpoint per task; container holds `relay-placeholder`
- macOS/Windows (OrbStack, Docker Desktop): the daemon listens on a loopback TCP port. Only the sidecar dials it, as `host.docker.internal:<port>`; the task container dials `pi-relay`.
- Linux: per-task network `pi-task-<taskId>` without a host-side gateway address (D15). A forwarder sidecar named `pi-relay` is the only other member and pipes to the daemon over a mounted unix socket. The daemon applies the allowlist and holds the bearer; the sidecar holds no secret.
- The sidecar binds only its address on the task network, never `0.0.0.0`. On OrbStack and Docker Desktop it also sits on the default bridge, and a wildcard listener was reachable from unrelated containers there.
- Deviation from the contract's "unix-socket relay on Linux": the bridge treats `ws+unix:` and loopback endpoints as local and uses the local-credential path, not tickets (`isRemoteEndpoint`), so a socket relay would need a bridge change; the per-task network gives the same per-task isolation with an unchanged bridge.
- Residual exposure (Docker Desktop loopback) is bounded by D5 + the register gate: a stray local process can at most mint bridge tickets that cannot register without a live task's spawn token.
- Allowlist: `POST /api/ws-ticket` (body scope must be `bridge`) + WS upgrade; else 403 `relay_path_not_allowed`. No identity endpoint is needed: the container bridge has no pin store (cause `unpinned-legacy`, logged), the worker is the pinning party (D7).

### D7 Worker pins the server identity at pairing
One line: `pair` runs the existing `POST /api/pair/challenge` proof and stores the fingerprint; every daemon start and reconnect re-proves it before sending the bearer — closes S3's `unpinned-legacy` gap for the hop that carries credentials.

### D8 `remote-worker` mechanism seam
One line: widen `SpawnMechanism` with `"remote-worker"`; `spawnPiSession` branches before `existsSync`/`chooseMechanism` when `options.target` is a worker kind and delegates to `server/src/worker` (no host preflight, no cwd-policy floor — the container is the boundary); returns `SpawnResult {mechanism:"remote-worker", spawnToken, workerId, taskId}`; `registerSpawnEnvContributor` mechanism union is NOT widened (contributors are host-env only).

### D9 Watchdog armed at `starting`
One line: arm `armSpawnWatchdog` with the same config read when `worker_task_status: starting` arrives; before that a prepare timeout (default 120 s, from `worker_hello_ack` limits) fails with `WORKER_PREPARE_TIMEOUT` — cold spawns measured 12.8 s.

### D10 Persisted task store + reconcile
One line: `worker-task-store` writes `~/.pi/dashboard/workers/tasks.json` atomically (tmp + rename) on every state change; on hello the server diffs reported task ids vs stored: unknown-on-server → `worker_stop`; missing-on-worker → `lost`; reconnect grace default 120 s before `disconnected` → `lost`.

### D11 Review on refs, not host worktrees
One line: add ref-mode variants in `git-operations.ts` (diff-stat `snap..worker`, push `refs/worker/<id>:refs/heads/<branch>`, PR via `gh` with that head, merge = `git merge` of the ref in the source checkout with the existing dirty-tree guards) exposed as `/api/worker-tasks/:taskId/{diff-stat,merge,push,pr}` (operator prefix, D5) with the tiers of `/api/git/worktree/*` (observe/control).

### D12 Scheduler
One line: filter online ∧ free slot ∧ runtime; sort by (has base sha in heads) desc, used/total asc, worker id; named target never falls back.

### D13 Container profile
One line: `--init -u pi --cpus/--memory` from worker config (default 2 / 4g), `--security-opt no-new-privileges`, labels `pi-worker=<id>`, `pi-task=<taskId>`; env `PI_WORKER_TASK`, `PI_WORKER_DEPTH=0`, `PI_WORKER_RELAY`, `PI_DASHBOARD_TOKEN=relay-placeholder`, `PI_DASHBOARD_URL`/`PI_DASHBOARD_HTTP_URL` → relay, `PI_DASHBOARD_NO_MDNS=1`, `PI_DASHBOARD_GRANT_YOLO=unscoped`, `PI_DASHBOARD_AGENT_PATH_GATE=off`, `PI_EXT_PI_DASHBOARD_ASK_USER_PROMPT_TIMEOUT_SECONDS=30`, `GIT_LFS_SKIP_SMUDGE=1`, `GIT_CONFIG_*` (`core.hooksPath=/dev/null`, `safe.directory=*`), `GIT_AUTHOR_*`/`GIT_COMMITTER_*`; image default `pi-dashboard:local` (overridable); launch `pi --mode rpc -e /app/packages/extension/src/bridge.ts` through a read-only mounted entry script that loads the 0600 secret file. Model credentials come from a worker-local secrets file passed at `start --secrets-file` (refused unless mode 0600).

### D14 Session placement
One line: the session's reported cwd is the worker path; the server links session ↔ task on register and the client groups it under `task.hostCwd` with a worker badge.

### D15 Default-deny egress through the worker (durable)
- Context: S6 ran next to production services. From Docker's default network the container reached the node's SSH port, cluster ports and the internet. From an isolated network it reached only the worker.
- Choice:
  - The task container joins only its task network, which is internal and has no host-side gateway address (Docker, OrbStack: `--internal` plus `com.docker.network.bridge.gateway_mode_ipv4=isolated`).
  - Outbound HTTPS goes through a CONNECT proxy in the daemon, reached over the same sidecar as the relay. It matches exact `host:port` entries, refuses IP literals, and refuses names that resolve to loopback, private or link-local addresses.
  - The default list is the hosts of the configured model providers. An operator extends it on the worker (`start --allow-egress <host:port>`). Neither the repository nor the server can extend it.
  - At start the daemon runs a probe container against the host and the default gateway. A reachable target means zero slots and `egress_not_isolated`.
  - OrbStack and Docker Desktop: the sidecar also joins the default bridge to reach the daemon's loopback port. The task container does not.
- Evidence: on OrbStack 2.2.5 (Docker 29.8.2) a task container reached only `pi-relay`; the Mac (including `host.orb.internal`), its LAN address, the internet, external DNS and another task's sidecar were unreachable. Echo p50 0.12 ms, 1.9 GB/s, a 90 s idle connection survived. Docker Desktop 29.1.3: host and internet blocked and relay reachable; cross-task and idle not measured. S6 proved the isolated network on Linux with a containerized worker, not a sidecar.
- Unproven: the unix-socket sidecar on Linux, podman, and the egress proxy through a sidecar (task 10.0).
- Rejected: host firewall rules (need root, differ per distribution, risky on shared hosts); a plain `--internal` network (its gateway address still exposes host services); open egress with a warning.

### D16 Project toolchain = operator-chosen image (durable)
- Context: in S6 the agent fixed a Python bug but could not run the test, because the image has no `python3`.
- Choice:
  - The server keeps an operator-set `{image, requiredTools[]}` per `repoKey` (Settings › Workers) and sends it in `worker_spawn`. Absent means the worker's default image.
  - The worker runs only its default image or one named by `start --allow-image <ref>`; else `image_not_allowed`.
  - Before `running` the worker checks that `pi` and the bridge file exist (`image_incompatible`) and that every required tool resolves (`toolchain_missing`).
  - Project images derive from the default image. The docs page shows a short example.
- Rejected: building the repository's Dockerfile on the worker (runs repo code with network access and build privileges; follow-up); one large image with every toolchain; letting the agent install tools (non-root, read-only, no package-mirror egress).

### D17 Worker files must be writable by the agent user
One line: the container user (uid 1000 in the default image) must own the worktree and cache, so `start` checks write access to `<workerHome>` with a probe container and exits with `worker_home_not_writable` instead of failing at the first commit (S6: a work folder below `/root` failed with `EACCES`).

## Failure modes

| Failure | Behaviour |
|---|---|
| Worker disconnect mid-task | Container keeps running; task `disconnected`; returns queue on worker; reconnect → hello lists task → `running`; grace elapsed → `lost`, slot freed server-side. |
| Server restart | Task store reloaded; workers reconnect (backoff) and reconcile (D10); bridges reconnect through relays as for any remote bridge; bundle files without a live task GC'd at boot. |
| Bundle verify failure (return) | 422 `bundle_verify_failed`, ref unchanged, task flagged; worker retries once with a fresh bundle, then reports `return_failed`. |
| Bundle fetch failure (spawn) | Worker reports `failed/bundle_fetch`; server frees slot, deletes bundle. |
| Cache corruption | Worker quarantines `cache/<repoKey>.git` → `cache/.quarantine/`, advertises no heads; next spawn gets a full bundle. |
| Slot leak | Slot authority = worker hello (truth on reconnect) + server task state; prepare timeout, stop timeout (default 30 s → `lost`) and reconcile all free slots; worker sweeps labelled orphan containers at start. |
| Host repo moved/deleted | Return ingest answers 410 `source_repo_missing`; worker keeps worktree until stop. |
| Return not descendant | 422 `return_not_descendant`. |
| Egress isolation probe fails | Worker advertises zero slots with `egress_not_isolated`; no task starts. |
| Image not allowed or unusable | `failed` with `image_not_allowed`, `image_incompatible` or `toolchain_missing` (names the tools); slot freed. |
| Worker idle for 30 days | 401 `device_expired`; worker stops reconnecting and must pair again. Its tasks were already `lost` (D10). |
| Server or proxy answers a credentialed request with a redirect | `redirect_refused`; nothing is sent to the target. The control channel retries with the normal backoff and `status` shows the target origin. |

## Risks / Trade-offs

- [Container escape → worker machine] → non-root, no socket, no-new-privileges, cgroup limits; VM backend is a follow-up; worker machines should be dedicated.
- [YOLO agent exfiltrates mounted model key] → reduced: default-deny egress (D15) leaves only the relay and allowed hosts, but the agent can still write the key into a commit or transcript. Keys are worker-local and scoped by the operator; the container never sees dashboard credentials.
- [Allowed host used as an exfiltration channel] → accepted: the proxy filters by host and port, not content. The operator owns the list.
- [Docker Desktop loopback relay reachable by other local processes] → register gate + worker-confined bearer (D5/D6).
- [Untrusted return bundles] → verify, size cap, ancestry check, fetch only one ref into `refs/worker/*`, never checkout, hooks irrelevant (fetch runs no hooks).
- [Worktree add dominates warm time (4.1–4.9 s)] → budget 5 s is tight; measured as a task gate; sparse checkout / pre-warmed pool are follow-ups if it regresses.
- [Host repo bloat from snapshot/return refs] → refs deleted on task removal; `git gc` reclaims.
- [Protocol lock-in] → `v` on every frame, version negotiation at hello.

## Migration Plan

- State: new `~/.pi/dashboard/workers/` (created lazily); `paired-devices.json` rows gain optional `kind` — older servers ignore it, so a downgrade keeps worker rows as ordinary `operate` devices (operator should revoke them on rollback; documented).
- State: worker rows also carry `idleExpiresAt`. Other rows never get it and keep their current expiry behaviour. An older server ignores the field, so after a rollback worker bearers no longer expire (covered by revoking them).
- Compatibility: `target` on spawn REST/WS is optional (absent = local, byte-identical); old clients never send it; old servers ignore it (bare local spawn). New ticket scope `worker` is refused by old servers (400 `invalid scope`) → worker reports `server_unsupported`. Bridge unchanged.
- Deploy: server + client first; then install `@blackbelt-technology/pi-dashboard-worker` on workers and `pair`.
- Rollback: revert server/client; stop worker daemons; `git for-each-ref refs/worker refs/worker-snap` can be deleted with `git update-ref -d`; delete `~/.pi/dashboard/workers/`; revoke worker devices. No host branch or index is ever modified by this change, so no repo rollback is needed.

## Seams under test

- Egress proxy and image check on the runtime adapter seam, plus a real-container probe — catches allowlist, IP-literal and private-address bypass, missing tools; misses exfiltration through allowed hosts.
- `POST /api/ws-ticket` + `/ws/worker` upgrade (server HTTP/WS via fastify inject + ws client) — catches scope/kind gating and wrong-scope refusal; misses tunnel/TLS behaviour.
- `worker-protocol.ts` frame codec (new: single typed definition shared by server and worker) — catches version/shape drift; misses timing.
- `worker-ws-handler` driven by a fake worker socket — catches hello/ack, heartbeat expiry, reconcile, stop queueing; misses real containers.
- Snapshot + bundle + ingest functions on temp git repos — catches dirty/untracked/ignored, index untouched, delta exclusion, verify/ancestry rejection, ingest timing; misses network.
- `spawnPiSession` with `target` (existing seam) — catches mechanism dispatch and preflight skip; misses worker execution.
- Bridge gateway register with a worker-device ticket (existing seam) — catches the task-token gate.
- Worker daemon against a fake server + `docker`/`podman` adapter stub (new: runtime adapter interface) — catches argv/env profile, relay allowlist, return retry, cleanup, restart re-adopt; misses real runtime quirks.
- E2E (opt-in Playwright + docker harness) — real container round trip and budgets; slow, CI-optional.

## Open Questions

- Default return-size cap and bundle TTL values (256 MiB / 1 h proposed) — tune after first real use.
- Whether `status` should also expose a local HTTP health port for supervisors (systemd/launchd) — additive later.
