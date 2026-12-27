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
- `/ws/bridge` on the dashboard HTTP listener is refused with 400 unless the socket is native TLS and `tls.acceptBridges` is on (`routeBridgeUpgrade`, `packages/server/src/tls/tls-bridge-route.ts:28`). Behind a tunnel (zrok, tailscale, Electron remote) it is therefore never usable, and this change needs its own path (D3).
- The bridge reads its spawn token once per process and omits it on every later register (`packages/extension/src/session-sync.ts:160`), so a gate cannot ask for the token after a reconnect.
- `pi-gateway.ts` lets a socket's first named frame claim a session without a register, and `event-wiring.ts:2998` spawns a host session for any `spawn_new_session` frame. Both are closed for worker sockets in D3.
- The auth plugin runs only when `config.authConfig` exists (`packages/server/src/server.ts:2876`) and returns early for a request that the bearer hook already authenticated, so it cannot confine worker bearers (D5).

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
        SRV["server: /ws, /ws/worker, /ws/worker/bridge/:taskId, /api/worker/*"]
        WMOD["server/src/worker: registry, scheduler, snapshot, bundle-store, task-store"]
        REPO[("host repo: refs/worker-snap/*, refs/worker/*")]
    end
    subgraph M1["Worker machine"]
        D["pi-dashboard-worker daemon"]
        R["per-task relay"]
        CACHE[("cache/<repoKey>.git (daemon only writes)")]
        TASK[("tasks/<taskId> (agent writes)")]
        C["container: pi YOLO + bridge (relay-placeholder token)"]
    end
    UI -->|"HTTPS/WSS"| SRV
    SRV --- WMOD --- REPO
    D -->|"/ws/worker (ticket)"| SRV
    D -->|"GET bundle / POST return (bearer)"| SRV
    R -->|"/ws/worker/bridge/:taskId (worker ticket)"| SRV
    C -->|"only to its relay"| R
    D --- CACHE
    D --- TASK
    C --- TASK
    C -.->|read-only| CACHE
```

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant W as Worker
    participant C as Container
    B->>S: spawn_session {cwd, target:any-worker, requestId}
    S->>S: scheduler (free slot, warm heads) → w1; snapshot → refs/worker-snap/T
    S->>S: base bundle ^heads(w1) + snapshot bundle ^base → bundle store; persist task T
    S->>W: worker_spawn {T, repoKey, snapSha, spawnToken, cwdRel, limits}
    W->>S: GET .../bundle/base (skipped when the worker holds it)
    W->>W: fetch base into cache, clone --shared to tasks/T
    W->>S: GET .../bundle/snapshot (all tasks except baseRef)
    W->>W: fetch snapshot into tasks/T only, branch pi/T
    W->>S: worker_task_status starting (S arms watchdog, GCs bundle)
    W->>C: run container (relay URL, spawn token)
    C->>W: POST /api/ws-ticket {bridge} (relay answers a placeholder ticket)
    C->>W: WS upgrade /ws/bridge
    W->>S: own worker ticket, upgrade /ws/worker/bridge/T, pipe
    S->>S: gate: T is assigned to w1 and live
    C-->>S: session_register {spawnToken} (token used for correlation only)
    S->>B: session_added {spawnRequestId}
    C->>C: agent commits on pi/T
    W->>S: POST /api/worker/tasks/T/return (bundle snap..pi/T)
    S->>S: check in scratch repository → refs/worker/T
    W->>S: worker_return_ready {head}
    S->>W: worker_return_ack {head}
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
    stopping --> lost: no progress within the stop timeout
    lost --> stopped: worker reports the end later
    preparing --> disconnected
    fetching --> disconnected
    starting --> disconnected
    stopping --> disconnected
    preparing --> failed
    fetching --> failed
    starting --> failed
    running --> failed
    running --> disconnected
    disconnected --> running: worker reports T, its phase is restored
    disconnected --> lost: grace elapsed / T absent on reconnect
    lost --> running: worker reports T again
    lost --> stopping: queued stop delivered
    stopped --> [*]
    failed --> [*]
    lost --> [*]: removed by the user
```

## Decisions

### D1 Control channel = core ticketed WS scope `worker` (durable)
- Context: workers dial out, often across a tunnel; server must push spawn/stop.
- Choice: add `worker` to `CORE_WS_ROUTE_SCOPES`, path `/ws/worker` in `routeScopeForUrl`, both also reserved for core in `ws-route-registry.ts`, minted only by `POST /api/worker/ticket` with a worker bearer (D5); `/api/ws-ticket` refuses the scope. Frames in `packages/shared/src/worker-protocol.ts`: `worker_hello`, `worker_hello_ack` (limits, heartbeat interval/timeout, protocol version), `worker_spawn`, `worker_stop`, `worker_task_status`, `worker_return_ready`, `worker_heartbeat`. Every frame carries `v`; unknown types are ignored, unknown versions refused at hello.
- Rejected: plugin WS route (local-peer only, S4); HTTP long-poll (S4 worked but needed 8 s polls under the idle timeout, seq/ack to avoid drops, and adds spawn latency).

### D2 Bulk bytes over HTTP, never WS frames
One line: `GET /api/worker/tasks/:taskId/bundle/{base,snapshot}` and `POST /api/worker/tasks/:taskId/return` with worker bearer, size-capped (return default 256 MiB), listed in `route-tiers.ts` as `operate`; registered in an encapsulated Fastify scope with a streaming `application/octet-stream` parser, its own body limit and the per-request socket timeout off (the server default is 1 MiB and 10 s) but an idle timeout of 60 s; keeps WS frame-size limits and back-pressure untouched.

### D3 Bridge reachability = worker-only path per task (durable)
- Context: the container bridge must reach the dashboard when only the HTTP port is exposed. `/ws/bridge` is refused there (Context), and a spawn-token gate would lock a running task out after any reconnect.
- Choice:
  - New core path `/ws/worker/bridge/:taskId`, admitted only by a `worker`-scope ticket. The upgrade is decided before and apart from `authorizeWsUpgrade`, so loopback, cookies, local tokens and trusted networks never admit it. It needs an active `worker` device and a non-ended task assigned to that device. The admitted socket goes to the pi-gateway tagged `{taskId, deviceId}`.
  - The connection proves the task, so a register needs no spawn token. Before any handler sees a frame from a tagged socket, one sanitizer drops `sessionFile`, `sessionDir`, `pid`, `pidNamespace` and git worktree fields and replaces `cwd` with `worker:<workerId>/<taskId>`. That value is not a path, so it can never match or open a host folder, whatever a container or a stolen worker token reports. The socket's origin is always the worker device, also when its peer address is loopback. The transcript goes to the server's own remote transcript store. Sessions with a task binding are left out of every host consumer of session cwds (known folders, OpenSpec polling, folder head polling) through one helper. A token on the first register is used only for spawn correlation. Reattach, `/new`, `/fork` and `/resume` registers on a tagged socket are accepted and move the task's stored `sessionId`. A register that names a session of another origin or another task is refused.
  - Frames that arrive before the first `session_register` are dropped and the socket stays open (closed after 100), because the bridge may flush streamed text first on a reconnect: no placeholder claim, no provisional register, no move commit. One live socket per task; a newer one replaces it.
  - Frames from a tagged socket pass a default-deny allowlist (`packages/server/src/worker/worker-bridge-frames.ts`). Refused and logged: `spawn_new_session`, `sessions_list`, `path_gate_refusal`, `prompt_request` with path-gate metadata, `session_moved` and move commit, `vault_*`, `sudo_credential_*`, `path_grant_request`, `path_yolo_request`, `preview_path_*`, `canvas_server_declare`, `plugin_request`, `plugin_pi_message`, `dispatch_extension_command`. `asset_register` is capped at 10 MiB per frame and 50 MiB per task. Each session keeps an immutable `workerTaskId`. A register is accepted only for an id that no live, ended or archived session has, or that has the same `workerTaskId`; it never unarchives or deletes another record. The owner is set from the task on every register. A type-level test fails when a member of `ExtensionToServerMessage` is in neither list.
  - `decideVaultTrust` refuses a tagged channel first, whatever the bridge claims about certificates.
  - The bridge is unchanged. It asks the relay for a `bridge` ticket and dials `/ws/bridge` on the relay. The relay answers with a placeholder ticket without contacting the server. On the upgrade the daemon mints its own `worker` ticket and dials the task path.
- Why: works through any HTTP tunnel, survives restarts, needs no stored spawn token, and a container never triggers a call with the worker bearer other than its own task socket. Cost: 1 + N sockets per worker.
- Rejected: opening `/ws/bridge` on plain HTTP (changes the rules for every paired device); native TLS only (no tunnels); multiplexing over `/ws/worker` (framing, flow control and gateway admission would be rebuilt).

### D4 Transfer = git snapshot + delta bundles (durable)
- Context: S1 measured tar.gz 229 MB/216 s vs full bundle 276 MB/3 s vs delta 4.1 MB/0.06 s (S4 warm delta 638 B).
- Choice:
  - Snapshot with a temp index (`cp <git-dir>/index tmp`, or `read-tree HEAD` when no index file exists; `GIT_INDEX_FILE=tmp git add -A`; `write-tree`; `commit-tree -p HEAD`) → `refs/worker-snap/<taskId>`. A repository without a commit fails with `no_commits`.
  - `baseRef` is checked with `isValidRefArg` and resolved to a commit; the snapshot is that commit itself.
  - Two bundles, because git unpacks a whole bundle whatever ref is fetched. `git bundle create` needs refs, so the server also creates `refs/worker-base/<taskId>`. The base bundle holds that ref `^<advertised heads that pass git cat-file -e>`; the snapshot bundle holds `refs/worker-snap/<taskId> ^refs/worker-base/<taskId>`. For `baseRef` the snapshot is the base itself (`synthetic: false` on the task). There is no snapshot bundle when the snapshot commit equals the base commit. A bundle that would be empty is not built. `worker_spawn.bundles` lists the ones that exist, fetched at `GET /api/worker/tasks/:taskId/bundle/base` and `/bundle/snapshot`.
  - Worker: `git init --bare` + `git fetch <bundle> <ref>:refs/...` with `transfer.fsckObjects=true` (never `git clone <bundle>`, S1 pitfall). The base bundle goes into the shared cache. The snapshot bundle goes only into the task's own repository, so uncommitted files of one task are never readable by another. The worker advertises base commits only.
  - Return = bundle `pi/<taskId> ^<snap>`. With no new commit there is no upload; `worker_return_ready` carries the head and `empty: true`.
  - Server ingest runs in a scratch bare repository that borrows the host's objects: `git bundle verify`, fetch of `refs/heads/pi/<taskId>` with `--no-tags` and `transfer.fsckObjects=true`, ancestry check. Only then is that one ref fetched from the scratch repository into the host repository and `refs/worker/<taskId>` moved by compare-and-swap. The scratch repository is always deleted, so a rejected return leaves no object in the host repository.
  - A new head that does not contain the previous returned head means the agent rewrote history. The old head is kept as `refs/worker-prev/<taskId>/<n>` and the task shows `history rewritten`. A head reset to the snapshot counts as no return.
  - `repoKey` = sha256 of the smallest root commit and the task owner's id (or `local` without user login). Checkouts and forks of one user that share a root commit share committed history in a worker's cache; two users never do.
  - Snapshot commits use the fixed identity `pi-dashboard`, so a host without git user settings works.
- Rejected: tar/rsync (no delta, slow), OCI layers (heavy, no merge story), pushing to a shared remote (needs remote credentials on workers and leaks dirty state).

### D5 Worker devices have their own registry (durable)
- Context: paired-device bearers are verified in at least six places (bearer hook, `/api/ws-ticket`, `/api/device-session`, rotation, `isKnownBearer`, MCP device-token services). A worker row in the same registry would need an exception in each of them, and older servers would treat it as an ordinary `operate` device.
- Choice:
  - `WorkerDeviceRegistry` (`packages/server/src/worker/worker-device-registry.ts`) keeps rows in `~/.pi/dashboard/worker-devices.json` and revoked rows in `revoked-worker-devices.json` (both 0600). Tokens have the prefix `pi_worker_`; only their hash is stored. `PairedDeviceRegistry` is unchanged and never sees a worker, so every existing verifier refuses a worker bearer as unknown.
  - The first `onRequest` hook of the server owns `/api/worker/`, matched on the raw and the resolved path as the network guard does (`parseGuardTarget`). It verifies the bearer itself and refuses every request without an active worker bearer, so no later hook can admit another credential. Refusal applies when either path form is under the prefix; admission needs both. The one path without a bearer is `POST /api/worker/challenge`, the same signed identity answer as `/api/pair/challenge`, which a login policy would block. Outside the prefix the same hook answers 403 `worker_route_not_allowed` to any request that carries a `pi_worker_` token, so neither network trust nor a later hook can admit it and no plugin sees it. After verification the hook removes the `Authorization` header, so no identity resolver plugin ever receives a worker bearer. On success it sets `isAuthenticated` (honoured by the auth plugin and the network guard) and a worker stamp that the identity floor and the road gate accept only on that prefix.
  - Tickets come from `POST /api/worker/ticket`. Its only scope is `worker`.
  - Operator routes `POST/GET /api/worker-devices`, `DELETE /api/worker-devices/:id` and `POST /api/worker-devices/:id/token` issue, list, revoke and renew, with the same operator-only rule as `POST /api/paired-devices`. Renewing gives an existing worker, also an expired or revoked one, a new token under the same device id. Renewing ends the old token: a token generation is stored with tickets and sockets, and older ones are refused or closed like on revocation. The worker's tasks and unreturned commits stay its own.
  - Refusals carry a code: `device_revoked`, `device_expired` or `unknown_device`.
  - `/api/worker/*` holds only routes a worker calls for its own tasks. Operator actions live under `/api/worker-tasks/*`, `/api/worker-projects/*` and `/api/worker-devices`. A route-table test fails when a route under `/api/worker/*` accepts another credential or skips the owner check.
  - Revoking also aborts that device's running transfers. A return re-checks the device right before it moves the ref, and both WebSocket upgrades re-check it after the ticket is consumed.
  - Revoking closes the control socket and every task socket of that device at once, deletes its pending bundles and marks its live tasks `lost`. Only on `device_revoked` does the daemon stop its task containers; it keeps their folders for manual recovery. On any other refusal, such as an older server that does not know the bearer, it reports `server_refused`, keeps containers running and retries every 5 minutes.
- Rejected: a `kind` field in `paired-devices.json` with a confinement check (an exception at every verifier, unsafe after a downgrade, also through the shared revoked-device file).

### D5a Worker bearer expires after 30 idle days (durable)
- Context: an ordinary paired-device row never expires; under the same rule the bearer of a retired or stolen worker machine would work until someone revokes it.
- Choice:
  - A worker row carries a server-held `idleExpiresAt` (epoch ms), set to now + 30 days at issuance. The token string is not rotated.
  - Authenticated use moves it to now + 30 days: any accepted worker bearer request, and any `worker_heartbeat` on that worker's live `/ws/worker` socket. Heartbeats must count, because a healthy worker can hold one socket for weeks without another HTTP request. The deadline is written to disk at most once per day per row.
  - Past the deadline every worker route answers 401 `device_expired`. A missing or malformed `idleExpiresAt` on a worker row counts as expired. The worker stops reconnecting, reports `device_expired` and needs a renewed token (D5).
- Rejected: the browser rule of `PairedDeviceRegistry.currentVerdict` (it ends a login 30 days after pairing, which would log out an active worker); token rotation (a lost reply locks an unattended worker out).
- Limit: a thief who keeps using the bearer also keeps it alive. Revocation is the remedy. Binding the bearer to the worker's device key is a separate spike (`docs/research/remote-worker-delegation.md`).

### D5b Credential-carrying requests never follow redirects
One line: every request of the daemon to the server, the identity challenge included (ticket mint, bundle, return, relay forwarding, and any relay route a later change adds that sends a credential, such as the model route of `add-worker-model-subscription` D3) goes through one helper that sets `redirect: "manual"`, treats any 3xx as `redirect_refused` and logs only the target origin; a WS upgrade answered with anything but 101 fails. The D7 proof covers the pinned origin only, so a followed redirect would send the credential to an unproven one.

### D6 Relay endpoint per task; container holds `relay-placeholder`
- macOS/Windows (OrbStack, Docker Desktop): the daemon listens on a loopback TCP port. Only the sidecar dials it, as `host.docker.internal:<port>`; the task container dials `pi-relay`.
- Linux: per-task network `pi-task-<taskId>` without a host-side gateway address (D15). A forwarder sidecar named `pi-relay` is the only other member and pipes to the daemon over a mounted unix socket. The daemon applies the allowlist and holds the bearer; the sidecar holds no dashboard credential.
- The sidecar binds only its address on the task network, never `0.0.0.0`. On OrbStack and Docker Desktop it also sits on the default bridge, and a wildcard listener was reachable from unrelated containers there.
- Deviation from the contract's "unix-socket relay on Linux": the bridge treats `ws+unix:` and loopback endpoints as local and uses the local-credential path, not tickets (`isRemoteEndpoint`), so a socket relay would need a bridge change; the per-task network gives the same per-task isolation with an unchanged bridge.
- The loopback port (OrbStack, Docker Desktop) is reachable from other containers and local processes. Each connection from the sidecar therefore starts with a random per-task key that the daemon gave the sidecar as a 0600 file; the daemon closes any connection without it. The sidecar mounts the socket's folder, not the socket file, and the loopback port is stored, so both survive a daemon restart; if the port is taken the daemon replaces the sidecar under the same network name.
- Limits per task: one bridge connection, one upgrade per second, 1 KiB ticket request, 64 proxy connections, 5 min proxy idle time. This covers the relay and the egress proxy. The task container never sees the key, and it opens nothing but that task's relay.
- Allowlist: `POST /api/ws-ticket` (body scope must be `bridge`, answered locally, D3) + WS upgrade `/ws/bridge`; else 403 `relay_path_not_allowed`. No identity endpoint is needed: the container bridge has no pin store (cause `unpinned-legacy`, logged), the worker is the pinning party (D7).

### D7 Worker pins the server identity at pairing
One line: `pair <url> --token-file <f>` shows the proven fingerprint and stores it only after an interactive yes or a matching `--fingerprint` (without a terminal the flag is required); pairing again with a renewed token needs the same fingerprint; it is the only pairing path, because the LAN knock flow refuses forwarded peers and cannot carry a kind; it runs the challenge at `POST /api/worker/challenge` and stores the fingerprint; every daemon start and reconnect re-proves it before sending the bearer; the origin must be `https:`, or `http:` only for loopback and tailnet addresses, else `insecure_origin`, because the signed challenge proves the key but not the channel and could be forwarded by an on-path attacker; for the same reason the daemon exits with `tls_verification_disabled` when `NODE_TLS_REJECT_UNAUTHORIZED=0` is set — closes S3's `unpinned-legacy` gap for the hop that carries credentials.

### D8 Delegation has its own entry point
- `delegateToWorker()` in `server/src/worker` is called by `handleSpawnSession` and `POST /api/session/spawn` as soon as `target` names a worker, before any local spawn step. `spawnPiSession`, `SpawnMechanism`, the host preflight, the cwd-keyed intent registries, `pendingDashboardSpawns` and `armSpawnWatchdog` are not involved and not changed. The result type adds the literal mechanism `"remote-worker"`.
- Order: validate target, branch, model and thinking (`resolveSpawnChoice` on the host, so role names are resolved before they leave it) → cwd exists → repository (a shallow clone is refused with `shallow_repository`) → state folders → cwd policy → reserve a slot → snapshot → bundles → persist task → `worker_spawn` → answer the caller. The slot is reserved in the same tick as the choice, so two concurrent spawns cannot take the last one; every later failure releases it.
- The whole repository is shipped, so the policy check covers the repository root: a policy on the root, on a parent of it or on any folder inside it (new `CwdPolicyRegistry.intersects(root)`) refuses with `cwd_policy_restricted`. The check also covers the main worktree and every linked worktree of the repository, because they share its content. A repository that contains, equals or lies inside the dashboard or agent state folders (`dashboard-state-guard.ts`; for example a home folder kept in git) is refused with `repo_contains_dashboard_state`. The policy protects the folder's contents, which a delegation would copy to another machine (user decision).
- The caller gets its answer once `worker_spawn` is sent. Later failures (prepare or register timeout, image, tools, bundle) reach the browser as `worker_task_update` and `spawn_error` with the request id, and are written to the spawn failure log.
- `SpawnFailureCode` gains the worker codes, and `SpawnErrorBanner` a hint for each.
- Spawn intents (initial prompt, attached proposal, worktree base, request id, and the user who owns the session) are stored on the task and applied when its session registers.
- `SpawnTarget.branch` is the default push branch. It must pass `isValidRefArg` and `git check-ref-format --branch`, else `invalid_branch`.
- Rejected: a branch inside `spawnPiSession` (both callers run preflight, record cwd-keyed intents and arm the watchdog around it, so each of those would need an exception).

### D9 Register timeout belongs to the worker module
One line: `armSpawnWatchdog` is not used, because it is also keyed by cwd (a local session in the same folder would clear it) and can only kill host pids; the worker module keeps its own timers per task: a prepare timeout (default 120 s, from `worker_hello_ack` limits) that restarts with every progress report (`worker_task_status` with received bytes, at least every 10 s during a transfer) and is capped at 60 min in total → `WORKER_PREPARE_TIMEOUT`, then from `starting` the configured register timeout → `REGISTER_TIMEOUT`, both sending `worker_stop`; the slot is freed as for any stop (D10). A register counts as `starting` and `running`, whichever arrives first, and a late `starting` changes nothing. Deadlines are stored on the task and re-armed after a server restart. The request id is read from the task at register, so no correlation entry with its own lifetime is needed. Cold spawns measured 12.8 s.

### D10 Persisted task store + reconcile
- `worker-task-store` writes `~/.pi/dashboard/workers/tasks.json` (0600) atomically on every state change. It never holds a spawn token.
- The ticket's device id is the worker's identity. A worker id in `worker_hello` is only a label. Every later frame that names a task of another worker is dropped and logged.
- Tasks loaded after a server restart start as `disconnected` with a new grace period. A task in a final state that a worker still reports gets `worker_stop`.
- On hello the server diffs reported against stored task ids: unknown on the server → `worker_stop`; missing on the worker → `lost`; reported again while `disconnected` or `lost` → the phase the worker reports, and `running` only once the bridge has registered. `lost` means "not heard from", so it is recoverable until the user removes the task; queued returns are accepted in that state. Grace before `disconnected` → `lost` is 120 s.
- With multi-user login enforced, a task belongs to the user who delegated it. Every `/api/worker-tasks/:taskId` route and every task frame to browsers applies the same owner rule as sessions; other users see only a worker's name, state and slot counts.
- A stop is stored on the task (`stopRequested`) and sent now or at the next hello, also from `lost` and after a server restart. The stop timeout runs only while the worker is connected and restarts with every progress report of the final return. A `lost` task may still end `stopped`. A slot counts as free only when the worker reports it free or the worker is offline.
- `DELETE` is refused with 409 `task_active` until the task ended. It keeps a discard tombstone that is sent at each hello until the worker confirms with `worker_discarded`.
- The server confirms every return, also one without commits, with `worker_return_ack {taskId, head}`. The worker sends `worker_cache_update {repoKey, heads}` after each fetch and after `cache_corrupt`, so deltas are never built on stale heads.
- Task ids are server-generated UUIDs and repo keys 40 or 64 hex digits; both sides check the format before using them in a path or ref.
- Input caps: `/ws/worker` frame 1 MiB, 256 repo keys, 64 heads per key, 64 live tasks, 64 slots; one return at a time per task and four per worker.
- The task stores `baseSha`, `baseRef`, `sourceBranch` (the branch checked out at delegation, none when detached) and `pushBranch`.
- It also stores `publishFrom` (its snapshot) and `publishOnto` (its base), and D11 replays from these fields only. `add-nested-worker-delegation` lets a child inherit them, so uncommitted files of the root stay out; storing them from the first release keeps that true after a rollback.
- A browser gets the current worker and task lists when it connects, not only on change.

### D11 Review publishes the agent's commits only (durable)
- Context: `refs/worker/<id>` descends from the snapshot commit, which holds every uncommitted and untracked non-ignored file. Pushing it would publish, for example, an unignored `.env`.
- Choice (user decision):
  - `refs/worker-pub/<taskId>` is the agent's commits after `publishFrom` replayed on `publishOnto`, for a root its snapshot and that snapshot's parent, commit by commit with `git merge-tree --write-tree --merge-base` and `commit-tree`, without a checkout. A range that contains a merge commit becomes one commit. When `publishFrom` is `publishOnto` (a task from `baseRef`) no replay is needed.
  - The replay copies author, committer, dates and message, so repeating it gives the same commits. It leaves out commits that change nothing. The task stores the last published source and result; a later publication replays only newer commits on top of it. When the published source is no longer part of the task's history the answer is 409 `history_rewritten`, and only a request with `force: true` replaces the branch.
  - Merge, push and PR use that ref. When the replay conflicts, the agent built on uncommitted content: 409 `depends_on_uncommitted` with every file added or changed between `publishOnto` and `publishFrom` (not only the conflicting ones) and a digest of that list. Repeating the request with `includeSnapshot: "<digest>"` publishes the full history; another value answers 409 again. The digest proves the caller received the list, so no client can skip it.
  - The merge target and the PR base default to `baseRef` when it is a local branch, else to `sourceBranch`; without either the request must name `into`. The server never switches branches: when the source checkout is on another branch it answers 409 `branch_not_checked_out`.
  - Git commands of these operations run with `core.hooksPath=/dev/null`: a repository may keep its hooks in a tracked folder, and an agent's commit could add a `post-merge` hook that would then run on the host.
  - Merge runs in the source checkout with the existing clean-checkout guard (`dirty_main`). After the user commits or stashes their own changes the replayed commits merge without repeating them.
  - Diff-stat is `snap..worker` and, for a synthetic snapshot, also returns the files it added over its parent.
  - Routes: `/api/worker-tasks/:taskId/{diff-stat,merge,push,pr}` with the tiers of `/api/git/worktree/*`.
- Needs git ≥ 2.40 on the host for these operations; an older git answers `git_too_old`.
- Rejected: always publishing the snapshot with a warning (relies on reading a list every time); refusing dirty tasks (dirty delegation is the main use).

### D12 Scheduler
One line: slots are reserved at selection (D8); filter online ∧ free slot ∧ runtime ∧ project image allowed (`worker_hello.allowedImages`, D16); sort by (has base sha in heads) desc, used/total asc, worker id; named target never falls back.

### D13 Container profile
One line: `--entrypoint` the mounted entry script (the image's own entrypoint starts a dashboard), `--init -u pi --cpus/--memory/--pids-limit` from worker config (default 2 / 4g / 512), `--cap-drop ALL`, `--security-opt no-new-privileges`, labels `pi-worker=<id>`, `pi-task=<taskId>`; env `PI_WORKER_TASK`, `PI_WORKER_DEPTH=0`, `PI_WORKER_RELAY`, `HTTPS_PROXY`/`HTTP_PROXY` → the egress proxy on `pi-relay` and `NO_PROXY=pi-relay,localhost,127.0.0.1` (upper and lower case), `PI_DASHBOARD_TOKEN=relay-placeholder`, `PI_DASHBOARD_URL=ws://pi-relay:<port>/ws/bridge` (with the path, because the bridge adds it only for `wss:`), `PI_DASHBOARD_HTTP_URL=http://pi-relay:<port>`, `PI_DASHBOARD_SPAWN_TOKEN`, `--workdir <task folder>/<cwdRel>`, `PI_DASHBOARD_NO_MDNS=1`, `PI_DASHBOARD_GRANT_YOLO=unscoped`, `PI_DASHBOARD_AGENT_PATH_GATE=off`, `PI_EXT_PI_DASHBOARD_ASK_USER_PROMPT_TIMEOUT_SECONDS=30`, `GIT_LFS_SKIP_SMUDGE=1`, `GIT_CONFIG_*` (`core.hooksPath=/dev/null`, `safe.directory=*`), `GIT_AUTHOR_*`/`GIT_COMMITTER_*`; image default `pi-dashboard:local`, or `start --image <ref>`; never pulled implicitly, a missing image ends `start` with `image_missing` and the build command; launch `pi --mode rpc -e /app/packages/extension/src/bridge.ts` (plus the task's model and thinking level) through a read-only mounted entry script that loads the 0600 secret file and holds stdin open with a read-write FIFO (`exec 3<>fifo; exec pi … <&3`), so a detached start or a daemon restart does not end pi, and the container ends when pi ends (the `tail | pi` form of S2/S4 would hide a crash). Model and thinking are passed as separate, format-checked arguments. Podman runs with `--userns=keep-id:uid=1000,gid=1000`, so the agent user owns the mounted folders (unproven, task 10.0). Model credentials come from a worker-local secrets file passed at `start --secrets-file` (refused unless mode 0600; `start` checks with a probe container that the agent user can read it, else `secrets_not_readable`).

### D14 Session placement
One line: the session's cwd is the synthetic `worker:` value (D3); the client shows no action that needs a host folder on such a session (git status, commit, branch switch, new session or worktree here, OpenSpec) and offers the task's review actions instead; the server links session ↔ task on register and the client groups it under `task.hostCwd` with a worker badge.

### D15 Default-deny egress through the worker (durable)
- Context: S6 ran next to production services. From Docker's default network the container reached the node's SSH port, cluster ports and the internet. From an isolated network it reached only the worker.
- Choice:
  - The task container joins only its task network, which is internal and has no host-side gateway address (Docker, OrbStack: `--internal` plus `com.docker.network.bridge.gateway_mode_ipv4=isolated`).
  - Outbound HTTPS goes through a CONNECT proxy in the daemon, reached over the same sidecar as the relay. It matches exact `host:port` entries, refuses IP literals, and refuses names that resolve to any address range blocked by `packages/kb/src/net-guard.ts` (loopback, private, link-local, shared/tailnet, unique-local and IPv4-mapped forms).
  - The secrets file holds `NAME=value` lines. The default list comes from a built-in table of known names (`ANTHROPIC_API_KEY`, `ANTHROPIC_OAUTH_TOKEN` → `api.anthropic.com:443`; `OPENAI_API_KEY` → `api.openai.com:443`; further rows in code). `start` prints the effective list, names every variable without a known host, and exits with `no_provider_host` when the list is empty. An operator extends it on the worker (`start --allow-egress <host:port>`). Neither the repository nor the server can extend it.
  - At start the daemon runs a probe container against the host and the default gateway. A reachable target means zero slots and `egress_not_isolated`.
  - OrbStack and Docker Desktop: the sidecar also joins the default bridge to reach the daemon's loopback port. The task container does not.
- Evidence: on OrbStack 2.2.5 (Docker 29.8.2) a task container reached only `pi-relay`; the Mac (including `host.orb.internal`), its LAN address, the internet, external DNS and another task's sidecar were unreachable. Echo p50 0.12 ms, 1.9 GB/s, a 90 s idle connection survived. Docker Desktop 29.1.3: host and internet blocked and relay reachable; cross-task and idle not measured. S6 proved the isolated network on Linux with a containerized worker, not a sidecar.
- Unproven: the unix-socket sidecar on Linux, podman, and the egress proxy through a sidecar (task 10.0).
- Rejected: host firewall rules (need root, differ per distribution, risky on shared hosts); a plain `--internal` network (its gateway address still exposes host services); open egress with a warning.

### D16 Project toolchain = operator-chosen image (durable)
- Context: in S6 the agent fixed a Python bug but could not run the test, because the image has no `python3`.
- Choice:
  - The server keeps an operator-set `{image, requiredTools[]}` per `repoKey` (Settings › Workers) and sends it in `worker_spawn`. Absent means the worker's default image.
  - `requiredTools` entries must match `^[A-Za-z0-9._+-]{1,64}$`. Server route: `GET/PUT /api/worker-projects/:repoKey` (tier `operate`).
  - The worker runs only its default image or one named by `start --allow-image <ref>`; else `image_not_allowed`.
  - Before `running` the worker checks that `pi` and the bridge file exist (`image_incompatible`) and that every required tool resolves (`toolchain_missing`).
  - Project images derive from the default image. The docs page shows a short example.
- Rejected: building the repository's Dockerfile on the worker (runs repo code with network access and build privileges; follow-up); one large image with every toolchain; letting the agent install tools (non-root, read-only, no package-mirror egress).

### D17 Worker files must be writable by the agent user
One line: the container user (uid 1000 in the default image) must own the worktree and cache, so `start` creates a probe repository exactly as it creates a task's and commits in it from a probe container; it exits with `worker_home_not_writable` instead of failing at the first commit (S6: a work folder below `/root` failed with `EACCES`).

### D18 Git on agent-writable repositories runs only in a container (durable)
- Context: the agent can write its repository's `config` and hooks. A daemon that runs git there would execute agent code on the worker machine, next to the worker bearer.
- Choice:
  - The shared cache is written only by the daemon and mounted read-only into containers. The daemon runs git only in the cache, with `core.hooksPath=/dev/null`, `gc.auto=0` and system and global config off.
  - Each task gets its own repository `<workerHome>/tasks/<taskId>` made with `git clone --shared` from the cache before any container starts. It is the only path the agent can write.
  - After that, git on the task repository (branch head, return bundle) runs inside the task container as the agent user, or in a one-shot container without network once the task container is gone. The daemon treats the output as untrusted bytes.
  - Cleanup removes the folder with file operations that do not follow symlinks, never with git.
  - Order: the bundle is fetched into the task repository before its container starts; that is the last host-side git there.
- Consequence: a cache is never repacked, pruned, moved or deleted while a task still borrows its objects. A corrupt cache is only marked bad: new tasks use a new generation `cache/<repoKey>.<n>.git`, and the old one is removed with its last borrower.
- Stop order: end the task container first, then inspect and bundle in the one-shot container, so nothing can be written after the inspection.
- Every git call that the daemon starts in a container and whose output it reads has a 30 s limit and a 1 MiB output cap (a bundle: 256 MiB, and 60 s without output); exceeding one counts as a failed inspection.
- Fetches, cache generations and task creation for one `repoKey` are serialized in the daemon. `<workerHome>` has a lock file; a second daemon exits with `already_running`.
- Containers are removed with their anonymous volumes (`rm -f -v`, `--rm` for one-shot ones), because the image declares volumes that would keep transcripts.
- The sidecar, its key file, the task network and the task container carry the same task label. Stop, crash and start-up sweep remove all four on every platform.
- Before a final return the daemon looks for work outside `pi/<taskId>`: uncommitted files, a detached head, anything reachable from another ref including the stash, and new Git LFS files (a bundle carries only their pointers). A failed inspection counts as leftover. It reports them as `leftover` (at most 200 entries), keeps the folder and the task shows "unreturned work on worker"; only the user's discard deletes it.
- A task folder is otherwise deleted only after the server acknowledged the final return (or acknowledged that there is none), or after `worker_stop` with `discard: true`, which the server sends when the user removes the task. Until then the slot is free but the folder stays, also for orphans; `status` lists it as `return pending`.
- Rejected: linked worktrees on a shared writable cache (S4; one task could plant a hook for the next); host-side git with per-command overrides (config such as `core.fsmonitor` and filters is easy to miss).

## Failure modes

| Failure | Behaviour |
|---|---|
| Worker disconnect mid-task | Container keeps running; task `disconnected`; returns queue on worker; reconnect → hello lists task → `running`, also from `lost` (D10). |
| Server restart | Task store reloaded; workers reconnect (backoff) and reconcile (D10); bridges reconnect through their relays to the task path (D3), with no spawn token; bundle files without a live task GC'd at boot. |
| Bundle verify failure (return) | 422 `bundle_verify_failed`, ref unchanged, task flagged; worker retries once with a fresh bundle, then reports `return_failed` and keeps the task folder. The same applies to 413 (too large). |
| Transfer slower than the prepare timeout | Progress reports keep the timer alive, up to 60 min (D9). |
| Bundle fetch failure (spawn) | Worker reports `failed/bundle_fetch`; server frees slot, deletes bundle. |
| Cache corruption | Worker marks that cache generation bad and advertises no heads for it; running tasks keep it, the next spawn gets a full bundle into a new generation (D18). |
| Slot leak | Slot authority = worker hello (truth on reconnect) + server task state; prepare timeout, stop timeout (default 30 s while connected → `lost`) and reconcile all free slots; worker sweeps labelled orphan containers at start. |
| Host repo moved/deleted | Return ingest answers 410 `source_repo_missing`; worker keeps worktree until stop. |
| Return not descendant | 422 `return_not_descendant`. |
| Egress isolation probe fails | Worker advertises zero slots with `egress_not_isolated`; no task starts. |
| Image not allowed or unusable | `failed` with `image_not_allowed`, `image_incompatible` or `toolchain_missing` (names the tools); slot freed. |
| Worker revoked with live tasks | Sockets closed, tasks `lost`, bundles deleted; returned refs stay reviewable; daemon stops containers and keeps task folders. |
| Worker idle for 30 days | 401 `device_expired`; worker stops reconnecting and needs a renewed token (D5). Its tasks were already `lost` (D10). |
| Server or proxy answers a credentialed request with a redirect | `redirect_refused`; nothing is sent to the target. The control channel retries with the normal backoff and `status` shows the target origin. |

## Risks / Trade-offs

- [Container escape → worker machine] → non-root, no socket, no-new-privileges, cgroup limits; VM backend is a follow-up; worker machines should be dedicated.
- [YOLO agent exfiltrates mounted model key] → reduced: default-deny egress (D15) leaves only the relay and allowed hosts, but the agent can still write the key into a commit or transcript. Keys are worker-local and scoped by the operator; the container never sees dashboard credentials.
- [Allowed host used as an exfiltration channel] → accepted: the proxy filters by host and port, not content. The operator owns the list.
- [Loopback relay port reachable by other local processes] → per-task key on every connection (D6).
- [Untrusted return bundles] → verify, size cap, ancestry check, fetch only one ref into `refs/worker/*`, never checkout, `transfer.fsckObjects=true`, hooks irrelevant (fetch runs no hooks).
- [Worktree add dominates warm time (4.1–4.9 s)] → budget 5 s is tight; measured as a task gate; sparse checkout / pre-warmed pool are follow-ups if it regresses.
- [Host repo bloat from snapshot/return refs] → refs deleted on task removal; `git gc` reclaims.
- [Protocol lock-in] → `v` on every frame, version negotiation at hello.

- [Forks and checkouts with the same root commit share committed history in a worker's cache] → accepted: same operator, read-only mount, and uncommitted files stay in the task's own repository (D4).

- [An agent fills the worker's disk] → reduced: no new task below 10 GiB free, and a task folder above 20 GiB (configurable) is stopped with `disk_limit`. Between two checks a fast writer can still fill the disk; a quota needs file-system support.
- [Dependent changes were written against a session cwd on the worker and a cache shared for writing] → `add-nested-worker-delegation`, `add-worker-session-broker`, `add-worker-agent-home-sync` and `add-worker-extension-provisioning` must be re-checked against D3, D8, D14 and D18 before they are built.

## Migration Plan

- State: new `~/.pi/dashboard/workers/` (created lazily); worker devices in their own files `worker-devices.json` and `revoked-worker-devices.json`. `paired-devices.json` is unchanged. An older server never reads the new file, so worker bearers stop working after a downgrade (D5).
- Compatibility: `target` on spawn REST/WS is optional (absent = local, byte-identical); old clients never send it; old servers ignore it (bare local spawn). An older server refuses the worker bearer; the worker reports `server_refused` and keeps its containers (D5). Bridge unchanged.
- Deploy: server + client first; then install `@blackbelt-technology/pi-dashboard-worker` on workers and `pair`.
- Rollback: revert server/client; stop worker daemons; `git for-each-ref refs/worker refs/worker-snap refs/worker-base refs/worker-prev refs/worker-pub` can be deleted with `git update-ref -d`; delete `~/.pi/dashboard/workers/` and, when workers will not come back, both worker device files. No host branch or index is ever modified by this change, so no repo rollback is needed.

## Seams under test

- Egress proxy and image check on the runtime adapter seam, plus a real-container probe — catches allowlist, IP-literal and private-address bypass, missing tools; misses exfiltration through allowed hosts.
- `/api/worker/ticket` + `/ws/worker` upgrade (server HTTP/WS via fastify inject + ws client) — catches scope/kind gating and wrong-scope refusal; misses tunnel/TLS behaviour.
- `worker-protocol.ts` frame codec (new: single typed definition shared by server and worker) — catches version/shape drift; misses timing.
- `worker-ws-handler` driven by a fake worker socket — catches hello/ack, heartbeat expiry, reconcile, stop queueing; misses real containers.
- Snapshot + bundle + ingest functions on temp git repos — catches dirty/untracked/ignored, index untouched, delta exclusion, verify/ancestry rejection, ingest timing; misses network.
- `delegateToWorker()` called from both spawn entry points — catches target and policy checks, slot reservation, untouched local spawn state; misses worker execution.
- `/ws/worker/bridge/:taskId` upgrade + pi-gateway with a tagged socket — catches owner and state gate, pre-register frames, reconnect without token, frame allowlist, revocation; misses real containers.
- Review operations on temp repos — catches replay, dependency on uncommitted files, secrets staying local.
- Worker daemon against a fake server + `docker`/`podman` adapter stub (new: runtime adapter interface) — catches argv/env profile, relay allowlist, return retry, cleanup, restart re-adopt; misses real runtime quirks.
- Real container script `qa/tests/30-worker-container.sh` (new) — catches planted hooks, agent crash, network isolation, daemon restart, folder access and warm spawn time; needs Docker or podman, not part of `npm test`.
- Rendered dashboard with a scripted fake worker (new Playwright helper) — catches the dialog, session card, push warning and late errors; misses real containers.
- E2E (opt-in Playwright + docker harness) — real container round trip and budgets; slow, CI-optional.

## Open Questions

- Default return-size cap and bundle TTL values (256 MiB / 1 h proposed) — tune after first real use.
- Whether `status` should also expose a local HTTP health port for supervisors (systemd/launchd) — additive later.
