# Remote worker delegation — cloudroom model on pi-dashboard

Research dossier. Explore-mode, spike S1–S8 done (S6, S7 partial), no impl. Status: OPEN.
Date: 2026-12-17.

## Goal

- Adapt cloudroom (`github.com/davidondrej/cloudroom`) execution model to pi-dashboard.
- Delegate git project / worktree / session spawn to worker machines.
- One `pi-dashboard-worker` daemon per physical machine; many coexist; each runs many sessions.
- Worker dials OUT to dashboard server. Server reachable by workers + remote Electron.
- Nested delegation: session on worker delegates further sessions (to any worker) via server.
- Spawn UI / spawn API gain "delegate to worker" target.
- Isolation = docker/podman/VM. Pi inside runs YOLO (container is boundary).

## Cloudroom prior art

- `core/` Rust service per machine: sandbox, harness process, queue, fsynced journal, sleep/wake, recovery. Harness keeps own agent loop. 7 harnesses (pi, Claude Code, Codex, OpenCode, ...).
- Per-thread sandbox + own branch `room/...`.
- RepoSync (`core/src/workspace/repo_sync.rs`): commits + pushes thread branch between turns; never force-push; never runs hooks; never pushes commits other branches own; aborts own half-done rebase via marker file.
- Teleport (`core/src/session/teleport.rs`): stage transfer, one durable activation; moves native history; resumes same chat/model/effort Mac↔cloud.
- Sleep after 30 min idle; wake on prompt; restart relaunches only recently-active sessions.
- Prompt queue: fsynced receipts, `request_id` idempotency, interrupt ≠ close.
- Auth: bearer token on every request; API on loopback; remote via Tailscale or HTTPS proxy (SSE unbuffered). Agents run as separate non-admin Linux user, no approval prompts.
- Disk guard: warn ≤5 GB, freeze <2 GB, resume >2.5 GB.

## t3code prior art — credential delegation

Source: `github.com/pingdotgg/t3code` commit `0039cd74ecd2620e9d2b741ab39cb9fa80c1477c`. Source reading only, nothing run.

Headline: t3code does NOT delegate model credentials to workers. Each machine = full T3 server ("environment") with own provider logins, Git auth, secrets. Delegates authority only. Feature name: peer link. Machine A holds scoped, revocable token for machine B `/mcp`; B runs work with B's own credentials.

```mermaid
sequenceDiagram
    actor U as User
    participant A as Environment A
    participant B as Environment B (worker)
    U->>B: create pairing code (one-time, 5 min default)
    U->>A: link A to B (code + access level)
    A->>B: OAuth + PKCE on /mcp
    B-->>A: session token (30 d sliding)
    A->>B: t3_thread_launch with T3-Mode-Limit header
    B->>B: call model provider with own login
    A->>B: follow thread
```

- Launch payload (`apps/server/src/peer/RemoteDelegation.ts`): project id, prompt, title, provider instance id + model + options, modes, workspace strategy, request id, `delegatedFrom`. No credential field. A first asks B which providers it has.
- Token on A: bearer, file 0600 in dir 0700. No encryption at rest found (`ServerSecretStore.ts`).
- Lifetime: 30 d, use extends session row on B, at most one write per day. Token string never reissued. Revocation on B stops it. Unlink on A best-effort revokes on B. (`SessionStore.ts`, `EnvironmentAuth.ts`, `PeerLinks.ts`)
- Transport: plain http refused except loopback / Tailscale. Redirects not followed (`redirect: "manual"`). Address probed before token sent.

### Weaknesses

- Probe `answersAs()` compares self-reported `environmentId` from descriptor. No signature. Guards against address reuse, not impersonator.
- Peer token = plain bearer. Stolen copy works until revoke/expiry. DPoP key binding exists for client devices, not for peer links.
- Agents run as B's OS user; provider credentials readable by them. Full-access link has no fence.

### Controls around delegated authority

- Narrow-only modes: B uses lower of link access and caller agent's current mode (`clientModeCeiling`, `McpInvocationContext.ts`).
- `linkOrigin` stamp on threads started by a link, carried to descendants. Below full access, linked work changes only same-link threads (`mcp/linkOrigin.ts`).
- Peer that cannot enforce limits refused: `linkLimitsHold` check → `incompatible`.
- Agent may request link; user answers card; pairing code goes client → server, never transcript (`PeerLinkRequests.ts`).
- Idempotency keys namespaced per caller before forwarding (`docs/internals/05_remote.md`).

### Worker-local credentials

- Claude / Codex / Pi signed in on that machine (browser, or device code from another device).
- API keys via provider env vars or `service.env`. Secrets via 1Password refs resolved by local `op`.
- GitHub: saved token / `GH_TOKEN` / `gh` login.
- Thread moves leave `.env*` and gitignored files behind.
- One exception: "Connect a ChatGPT account" can sign in through primary environment, then transfer access + refresh + ID token through client UI to target. Setup-time, user-driven, needs `providers:manage`. Primary holds tokens in memory only; target verifies identity, becomes owner. (`CodexChatGptHandoff.ts`, `CodexChatGptAuth.ts`)
- T3 Connect relay: brokers one-time bootstrap credentials bound to client DPoP key. Per their docs never sees session tokens.

## Existing dashboard foundations

- Remote bridge = paired device: `PI_DASHBOARD_URL` + `PI_DASHBOARD_TOKEN` (env only) → `packages/extension/src/bridge-ticket-client.ts` `mintBridgeTicket()` → `POST /api/ws-ticket {scope:"bridge"}`.
- Ticket scopes closed set: `packages/server/src/auth/ws-ticket.ts` `CORE_WS_ROUTE_SCOPES = ["browser","terminal","live","bridge"]`; tickets single-use, 15 s TTL. Plugin WS routes via `ctx.registerWsRoute()` (`packages/dashboard-plugin-runtime/src/server/ws-route-registry.ts`) cannot be ticketed → `worker` must be core scope (or plugin with `peerCredential`).
- Tiers `observe|control|operate` (`packages/shared/src/tiers.ts`); `spawn_session` needs `control` (`packages/shared/src/ws-message-tiers.ts`).
- Spawn path: `browser-gateway.ts` `spawn_session` → `session-action-handler.ts` `handleSpawnSession` → `spawn-preflight.ts` `preflightSpawn` → `process-manager.ts` `spawnPiSession` → `chooseMechanism()` `tmux|wt|wsl-tmux|headless` (`packages/shared/src/platform/spawn-mechanism.ts`). REST twin `POST /api/session/spawn`.
- Correlation: `PI_DASHBOARD_SPAWN_TOKEN` + `spawn-register-watchdog.ts` key on spawnToken, not mechanism → reusable for remote.
- Seam: new mechanism `remote-worker` in `spawnPiSession`; returns `SpawnResult`; skip local `preflightSpawn` (worker preflights). `registerSpawnEnvContributor({mechanism})` union widens.
- Worktree git ops: `packages/server/src/git-worktree/git-operations.ts` (`mergeWorktree`, `pushBranch`, `worktreeDiffStat`), routes `packages/server/src/routes/git-routes.ts` `/api/git/worktree/{diff-stat,merge,push,pr,remove}` — host filesystem only.
- YOLO knobs: `PI_DASHBOARD_GRANT_YOLO` (`packages/server/src/access/yolo-env.ts`, value `unscoped`); path gate `PI_DASHBOARD_AGENT_PATH_GATE` / `agentPathGate` (`packages/extension/src/path-gate/`, fails closed with no UI); `ask_user` timeout `PI_EXT_PI_DASHBOARD_ASK_USER_PROMPT_TIMEOUT_SECONDS` (default 300). pi itself has no tool-approval prompts. No bash sandbox in repo.
- Image `docker/Dockerfile` → `pi-dashboard:local` (Debian bookworm, Node 26, non-root `pi`, pi 1.8.0, tmux, gh, zrok2). `buildSpawnEnv` pins host `PI_DASHBOARD_URL` — wrong inside container.
- Tunnels: zrok v2, tailscale, remote-access wizard, Electron remote mode (`docker-packaging` spec).
- Security prereqs closed: `openspec/changes/archive/2026-10-22-close-container-loopback-impersonation`, `2026-10-24-harden-peer-address-identity`, `2026-10-22-fix-remote-bridge-ticket-origin`.
- Related: `docs/research/containerized-spawn.md` (podman faster than docker on mac; secrets via 0600 file mount not `--env-file`; layout (2) per-dir node_modules volumes), `docs/research/oci-cwd-delegation.md`.

## Transport decision — git bundle over worker channel

Answer: most efficient.

- Host snapshot: temp index (`cp .git/index tmp; GIT_INDEX_FILE=tmp git add -A; git write-tree; git commit-tree -p HEAD`) → commit incl. dirty + untracked non-ignored. Real index untouched.
- Worker keeps bare repo cache per repo (persistent volume). Reports known heads. Server sends `git bundle create <snap> --not <worker heads>` = delta only.
- Worker: `git worktree add -b pi/<task>` from cache; container mounts worktree.
- Return: after each turn worker bundles `<snap>..pi/<task>` → server `git bundle verify` + `git fetch` into `refs/worker/<task>` → existing diff/merge/PR flows reuse.
- Optional: worker with origin access fetches base from origin; bundle carries only snapshot delta.
- Ignored dirs (`node_modules`, `dist`) never shipped; worker rebuilds; dependency volume cache per repo+lockfile hash.
- Why not tar/rsync/OCI: tar = no delta, slow; OCI = good for untracked binaries but heavy; git packs = delta-compressed, content-addressed, verifiable, already merge-able.

## Spike S1 — bundle round trip on this monorepo (host, macOS)

| step | size | time |
|---|---|---|
| snapshot commit (22 dirty files) | — | 0.84 s |
| full bundle (cold worker) | 276 MB | 2.96 s |
| delta bundle (worker has HEAD) | 4.1 MB | 0.06 s |
| tar.gz tracked+untracked (comparison) | 229 MB | 215.75 s |
| cold worker fetch full bundle | 280 MiB pack | 3 s |
| warm fetch delta | — | 0.09 s |
| worktree add from cache | — | 4.90 s |
| return bundle (3 edits, 1 new file, 2 MB random binary, 1 delete) | 1.9 MB | 0.07 s |
| host verify + fetch return | — | 0.12 s |

- Return `diff --stat` correct incl binary + deletion.
- Pitfall: `git clone <bundle>` with non-HEAD ref → empty repo. Use `git init --bare` + `git fetch <bundle> <ref>:refs/heads/x`.

## Spike S2 — same round trip inside container

- Image `pi-dashboard:local`, user `pi`, cache = named volume `/cache/repo.git`, bundles mounted ro, output dir rw.
- Cold (empty cache, full bundle, worktree add, commit, return bundle): 7.96 s wall. Return bundle 391 B.
- Warm (cache populated): 3.11 s wall. Return bundle 390 B. Host fetch + diff correct.
- `pi --version` = 1.8.0 in image.
- Docker 29.1.3 on this Mac; podman not installed currently.

## Spike S3 — container bridge to isolated dashboard (no LLM)

- Isolated dashboard: scratch `HOME=~/.pi-spike-s3/home`, config `{"allowedHosts":["host.docker.internal"]}`, Node 26 (`~/.nvm/versions/node/v26.13.1`; Node 24 refused by engines check).
- Start: `PI_GATEWAY_TCP=1 PI_DASHBOARD_NO_MDNS=1 node --import ./packages/shared/src/platform/native-ts-register.mjs packages/server/src/cli.ts --port 18777 --pi-port 18779 --no-tunnel`.
- Health: production, gateway listeners unix+tcp.
- Token: `pi-dashboard token create --label s3-worker --tier operate --url http://localhost:18777` (CLI headless issuance, no pairing UI).
- Container: `pi-dashboard:local`, `--init -u pi`, token as 0600 file mount `/run/secrets/pi_token` → entry script exports `PI_DASHBOARD_TOKEN` (bridge reads env only).
- Cache: `/cache` tmpfs bare repo. Workspace: `git worktree add -b pi/s3 /home/pi/workspace` from full bundle. `/workspace` not writable by pi → use home dir or pre-chowned volume.
- Env: `PI_DASHBOARD_URL=ws://host.docker.internal:18779`, `PI_DASHBOARD_HTTP_URL=http://host.docker.internal:18777`, `PI_DASHBOARD_NO_MDNS=1`, `PI_DASHBOARD_BRIDGE=on`, `PI_DASHBOARD_AGENT_PATH_GATE=off`.
- Launch: `tail -f /dev/null | pi --mode rpc -e /app/packages/extension/src/bridge.ts` (bridge source shipped in image at `/app/packages/extension/src/bridge.ts`).
- Result: bridge log `http origin http://host.docker.internal:18777 (PI_DASHBOARD_HTTP_URL)`; MCP server registered; `/api/sessions` shows session cwd `/home/pi/workspace` status active.
- NO shim needed. Spike G shim obsolete; `fix-remote-bridge-ticket-origin` works.
- Warning: `remote identity unpinned-legacy` — bridge pinned no server identity. Worker design must pin server Ed25519 fingerprint at pairing.
- Reverse path: `POST /api/session/<id>/prompt` with bearer → `{success:true, transmitted:true}`; container pi → `extension_error` "No API key found" (no creds) ⇒ delivery proven.
- Creds: harness `credential_guard` blocks agent reading/mounting `~/.pi/agent/auth.json`. Helper `~/.pi-spike-s3/make-creds.sh` (user-run; api-key entries only → `creds.env` 0600, skips OAuth) prepared, not run.
- Design implication: worker needs server-brokered / vault credential delivery, not host auth.json mounts.
- Cleanup: container removed, scratch server stopped, token files deleted.

## Spike S4 — worker daemon + coordinator plugin + relay

### Code layout

- Worktree `~/Project/pi-agent-dashboard-s4`, branch `spike/s4-worker` (uncommitted).
- Package `packages/worker-spike-plugin/`: `src/server/index.ts` coordinator plugin (id `worker-spike`), `src/worker/daemon.mjs` worker daemon (plain Node 26, zero deps).
- Plugin loaded from installed-plugin dir `~/.pi/dashboard/plugins/<id>` (symlink) under scratch HOME. No main-repo change.
- Worktree-hosted packages NOT discovered: hoisted `node_modules` symlinks resolve `dashboard-plugin-runtime` to main repo → `findMonorepoRoot()` walks from main repo.
- Manifest needs `claims: []` (else `manifest.claims must be an array`).

### Worker channel finding (resolves Q1)

- Plugin WS routes (`registerWsRoute`, even `peerCredential:"plugin"`) enforce genuinely-local peer (loopback peer + loopback Host + no forwarding) → unusable for remote workers.
- Spike uses HTTP long-poll with paired-device bearer on `/api/plugins/worker-spike/*`. Unlisted `/api/*` ⇒ tier `operate`, fail-closed.
- Production: core `worker` WS scope (ticketed) or keep long-poll.
- Server idle timeout aborts long-poll ~10 s ⇒ `POLL_MS = 8_000`.
- Reply-drop lost commands first version ⇒ fixed with seq + `ack` query param (queue keeps cmds until acked).

### Coordinator routes

- `POST hello {workerId,slots,runtimes,heads}`
- `GET poll?workerId&ack`
- `POST delegate {repo, workerId?}`
- `GET bundle/:taskId`
- `POST return/:taskId` (octet-stream)
- `POST status/:taskId`
- `POST stop/:taskId`
- `GET state`

### Sync model

- `repoKey` = smallest root commit sha (`git rev-list --max-parents=0 HEAD`).
- Worker reports heads: ≤64 per repo cache, `for-each-ref --sort=-committerdate`.
- Server filters unknown shas via `git cat-file -e` before `git bundle create <ref> ^<have>...`.
- Worker: bare cache `~/.pi-spike-s4/<id>/cache/<repoKey>.git`, worktree `tasks/<taskId>`.
- Container `pi-worker-<id>-<taskId>` from `pi-dashboard:local`, `--init -u pi --memory 4g --cpus 2`.
- Path-identical mounts of cache + worktree (worktree `.git` file points at cache path).
- Env `GIT_CONFIG_*` safe.directory=`*`, `PI_DASHBOARD_AGENT_PATH_GATE=off`, `PI_DASHBOARD_TOKEN=relay-placeholder`.
- Watcher every 3 s: new commit on `pi/<task>` → bundle `<snap>..pi/<task>` → `POST return` → server `git bundle verify` + `git fetch --force` into `refs/worker/<task>`. Host working tree + index untouched.

### Relay

- Worker listens `127.0.0.1:1910x`; container dials `host.docker.internal:1910x` for `PI_DASHBOARD_URL` (ws) and `PI_DASHBOARD_HTTP_URL`.
- HTTP `/api/*` → dashboard origin, Authorization swapped to real bearer.
- WS upgrade → raw TCP pipe to gateway `localhost:18779`, Host rewritten.
- Bridge used exactly 2 paths: `POST /api/ws-ticket` + WS upgrade `/?ticket=…`.
- Container holds no secret (verified via `docker inspect`).

### Findings

- LFS: bundles carry LFS pointers only; `git worktree add` smudge hit LFS server and failed (`smudge filter lfs failed`). Spike: `GIT_LFS_SKIP_SMUDGE=1` (pointers in worktree). Production: ship LFS objects separately or worker fetches from LFS remote. Image lacks `git-lfs`.
- Hooks: commit inside container triggered repo `post-commit` LFS hook warning → worker must set `core.hooksPath=/dev/null` (cloudroom RepoSync never runs hooks).

### Results (two daemons `machine-1`, `machine-2`, SLOTS=2, same Mac, Docker 29.1.3)

| check | result |
|---|---|
| scheduler spread, 2 delegations | one per worker (least loaded ratio) |
| cold spawn | full bundle 285.9 MB, server prep 2.1–3.5 s; worker fetch 7.5 s; worktree add 4.2–5.2 s; total 12.1–12.8 s; bridge registered ~2 s later |
| cold spawn sessions | both `active` in `/api/sessions`, worktree cwd |
| warm spawn (heads advertised) | delta 638 B, server prep 0.4–0.7 s, worker fetch 90 ms, worktree 4.1 s, total 4.3 s; cache survives task stop |
| return | agent commit (1 new file, 1 MB random binary, 1 deletion) → 1,000,838 B bundle → host `refs/worker/<task>` diffstat correct |
| capacity | 4 tasks across 2×2 slots; 5th delegate → 409 `no_worker_available` |
| stop | `POST stop` → worker final return, `docker rm -f`, `worktree remove`, status `exited`, slot freed |
| reverse path | `POST /api/session/<id>/prompt` → `transmitted:true` through relay |

- Not done: real LLM turn (no creds), restart persistence (coordinator state in-memory), remote host (all loopback), UI.
- Cleanup done: workers SIGINT (final returns), containers removed, scratch server stopped, token deleted, worker caches deleted. Left: `~/.pi-spike-s4/host-repo` (890 MB clone) + logs.

## Spike S5 — nested delegation through worker relay

### Code (same worktree `../pi-agent-dashboard-s4`, branch `spike/s4-worker`, uncommitted)

- Server `packages/worker-spike-plugin/src/server/index.ts`: extracted `enqueueSpawn()` shared by `POST delegate` (root) + new `POST delegate-child?parentTaskId&childRef&workerId&target?&prompt?` (octet-stream body).
- Task gains `parentId`, `rootId`, `depth`.
- Limits: `MAX_DEPTH = 2` (root = 0), `MAX_TREE_TASKS = 4` (live tasks per root tree).
- Ownership check: `parent.workerId === workerId` else 403 `parent_not_owned_by_worker`; parent exited/failed → 409 `parent_not_running`.
- Worker `src/worker/daemon.mjs`: per-task capability `PI_WORKER_CAP` (24 random bytes, base64url, worker-local, meaningless to server) + `PI_WORKER_RELAY=http://host.docker.internal:<relay>` + `PI_WORKER_DEPTH` injected into container.
- Relay endpoint `POST /worker/delegate` (header `x-pi-worker-cap`, JSON `{target?, prompt?}`) maps cap → taskId → `delegateChild()`.
- `delegateChild()`: (1) `sendReturn` parent (host gets parentHead), (2) temp-index snapshot of parent worktree incl. uncommitted + untracked (`--git-path index` copy, `add -A`, `write-tree`, `commit-tree -p HEAD`), (3) `update-ref refs/child-snap/<rand>` + `git bundle create <ref> ^<parentHead>`, (4) worker bearer → `POST delegate-child`.
- Container never talks to server API.

```mermaid
sequenceDiagram
    participant C as Child container
    participant W as Worker relay /worker/delegate
    participant S as Server POST delegate-child
    participant T as Target worker
    C->>W: POST /worker/delegate (x-pi-worker-cap, {target, prompt})
    W->>W: cap → taskId; sendReturn parent → host gets parentHead
    W->>W: snapshot parent worktree (temp index, uncommitted + untracked)
    W->>W: git bundle create <childSnap> ^<parentHead>
    W->>S: POST delegate-child (worker bearer, octet-stream)
    S->>S: verify limits + ownership; git bundle verify + fetch into host refs/worker-snap/<child>
    S->>T: enqueueSpawn on target worker
    T->>T: fetch bundle, worktree add, docker run
```

### Security finding

- S4 relay forwarded all `/api/*` with worker's operate-tier bearer swapped in → container held full operator power (host spawn, delegate-child spoofing, state read).
- Fixed: allowlist `RELAY_API_ALLOW = ["POST /api/ws-ticket"]`; else 403 `relay_path_not_allowed`.
- → worker bearer could reach merge/push routes: `add-remote-worker-delegation` D5 (operator routes moved to `/api/worker-tasks/*`).
- Verified: container `GET /api/plugins/worker-spike/state` → 403; `POST /api/session/spawn` → 403; bad cap → 403 `bad_capability`.
- Resolves Q2: per-session credential = worker-local capability `PI_WORKER_CAP` (24 random bytes, base64url). Server never sees cap; relay maps cap → taskId. Relay exposes only `POST /api/ws-ticket` + `POST /worker/delegate`.

### Git identity finding

- Image has no git identity → agent `git commit` fails (`Author identity unknown`).
- Fix: worker injects `GIT_AUTHOR_NAME=pi-agent (<task>)`, `GIT_AUTHOR_EMAIL`, `GIT_COMMITTER_NAME=pi-worker <id>`, `GIT_COMMITTER_EMAIL`.
- Also `GIT_CONFIG_KEY_1=core.hooksPath` = `/dev/null` (hooks off).

### Results (2 workers × 2 slots, same Mac)

| step | result |
|---|---|
| root `d0` on machine-1 | cold full 285.9 MB |
| root container → child `target:"machine-2"` | child bundle 594 B; worker 4.8 s; server prep 3.1 s (machine-2 cache cold → full 285.9 MB); child worktree carried parent uncommitted README edit + parent untracked file; child log `child snapshot of <root>` on top of `pi-worker snapshot` |
| child `d1` → grandchild (auto target) | child bundle 324 B; delta 571 B to machine-2; server prep 101 ms; worker 2.0 s; grandchild saw `CHILD.md` (child commit) + `PARENT_UNTRACKED.md` (inherited) |
| grandchild `d2` → great-grandchild | 409 `depth_exceeded` (maxDepth 2) |
| root 2nd child | OK, delta 596 B |
| root 3rd child | 409 `tree_budget_exceeded` (4 live) |
| child commit return | host `refs/worker/<child>`; `git merge-base --is-ancestor refs/worker-snap/<root> refs/worker/<child>` true → lineage preserved in host repo (source of truth) |
| final tree | root(m1) → child(m2) → grandchild(m2); root → child2(m1) |

### Gaps / follow-ups

- Limits checked server-side AFTER worker snapshot+upload (wasted ~0.4 s + bundle) → server sends limits in hello reply; worker pre-checks with `PI_WORKER_DEPTH`.
- Auto target ignores locality → prefer parent's worker (same cache, zero transfer) when slot free.
- No stop cascade: stopping parent leaves children running → decide cascade vs detach (cloudroom `POST /v1/sessions/{id}/detach` makes child top-level).
- Child result not delivered to parent session (cloudroom: parent hears each finished child turn) → need child→parent report + parent `git fetch` child branch (merge back into parent worktree).
- Agent UX: wrap `/worker/delegate` as pi skill/tool inside container (spike used `docker exec curl`, no LLM).
- Prompt passed via query string → move to body.
- Cleanup done: workers SIGINT, containers removed, scratch server stopped, token deleted, worker caches deleted.

## Spike S6 — second machine + real model turn (bb-cluster node-5)

### Setup

- Host: production Docker Swarm node-5. x86_64, Ubuntu, 16 cores, Docker 29.9.3.
- Spike ran as plain containers outside Swarm.
- Server: scratch dashboard on Mac, ports 18777/18779. Transport: `ssh -R` reverse tunnel to unix sockets on node-5. No tailscale.
- Image: built on node-5 from `docker/Dockerfile` at HEAD minus `docs/` + `openspec/`.
- Build failed at `npm install -g pi-flows pi-dashboard-subagents`: `ETARGET @earendil-works/pi-schema@1.11.0`. Version listed in registry from Mac; cause not established. Spike skipped that step. Image 5.37 GB.

### Isolation

- Worker container: uid 1000 + `docker.sock` group; worktree files must be owned by the uid the agent runs as. Work dir must sit outside `/root` (uid 1000 cannot traverse → EACCES).
- → uid / work dir ownership: `add-remote-worker-delegation` D17.
- Worker holds `docker.sock` = root-equivalent on host. Agent container does not.
- Agent container: network `--internal` + `com.docker.network.bridge.gateway_mode_ipv4=isolated`, `--cap-drop ALL`, `no-new-privileges`, `--read-only` + tmpfs, 4g / 2 cpus / 512 pids.
- Egress: CONNECT proxy in worker, allowlist `api.anthropic.com:443`, via `HTTPS_PROXY`.
- Probe from agent network: node SSH, docker bridge gateway, one Swarm manager 22/443, public internet :443 all blocked. Same probe from default bridge: all open. No firewall change needed. → `add-remote-worker-delegation` D15: default-deny egress; forwarder sidecar unproven, task 10.0 spikes it.

### Credential

- User-run script sent only short-lived Anthropic OAuth access token as `ANTHROPIC_OAUTH_TOKEN` (0400 file mount). Refresh token stayed on Mac.
- Model turn worked with it. Token lifetime bounds session length; no renewal path tested.
- → subscription token lifetime + token readable by agent: `add-worker-model-subscription` D2, D3; worker relay adds token; proven in S8 on macOS.

### Result

- Repo: throwaway 2-file Python repo. Model Haiku. Prompt via `POST /api/session/<id>/prompt`.
- Delta bundle 472 B. Spawn 415 ms. Bridge connected ~4 s after spawn.
- Agent fixed `calc.py` (one line), committed `fix add`. Return bundle 498 B in `refs/worker/<task>` ~18 s after bridge connect.
- Host working tree untouched.
- Agent could NOT run test: image has no `python3`. Agent reported this itself. Test run on Mac: fails before, passes after.
- → worker needs project toolchain: `add-remote-worker-delegation` D16 (operator-chosen image + `requiredTools`).
- Git identity env from S5 confirmed working.
- `sk-ant-` pattern count 0 in returned commits, agent output, worker log, work folder, scratch dashboard files.

### Findings

- Dashboard MCP server inside container fails (`fetch failed`): relay allowlist blocks it. No proposal covers it.
- pi also tries `pi.dev:443`: denied, harmless.
- Restart pitfall: stale unix sockets on remote block `ssh -R` rebind. Remove first. Client-side `StreamLocalBindUnlink` does not help (server option).
- Not tested: tailscale, remote Electron, podman, large repo on second machine, extension/kb provisioning, long sessions.
- Cleanup: spike containers, network, image, work dir, token removed from node-5.

## Spike S7 — isolated task network + relay sidecar (OrbStack)

### Setup

- Purpose: test `add-remote-worker-delegation` D6/D15 topology.
- Scripts: `~/.pi-spike-net` (local, not in repo). No secrets. No model.
- Task network: `--internal` + `com.docker.network.bridge.gateway_mode_ipv4=isolated`.
- Sidecar alias `pi-relay` on task network + default bridge.
- Sidecar forwards TCP to host loopback port via `host.docker.internal`.
- Sidecar binds task-network address only.
- Task container on task network only. `--cap-drop ALL`, `no-new-privileges`, uid 1000.

### Results — OrbStack 2.2.5, Docker 29.8.2

- Task reaches `pi-relay` only.
- Blocked from task:
  - `host.docker.internal`
  - `host.orb.internal`
  - `0.250.250.254`
  - Mac LAN address
  - `1.1.1.1:443`
  - external DNS
  - second task's sidecar (both addresses)
- No default route.
- No non-loopback IPv6 address.
- Control (default bridge): same host service, LAN address, internet, DNS all open.
- IPv6 internet unreachable from control too → IPv6 egress not proven blocked by design.

### Gateway mode

- Plain `--internal`: gateway address still answers (connection refused → reachable).
- `isolated`: no gateway address. → `isolated` required.
- Sidecar bound `0.0.0.0`: reachable from default bridge.
- Sidecar bound task-network address only: refused from default bridge. → bind task address only.

### Relay performance

- Echo p50 0.12 ms, p95 0.24 ms.
- Bulk 209 MB at 1940 MB/s.
- Idle connection alive at 90 s.

### Docker Desktop 29.1.3 (pre-OrbStack)

- Host + internet blocked.
- Relay reachable.
- Echo p50 0.20 ms, p95 0.93 ms.
- Run cut off: cross-task, idle, bulk not measured.

### Not tested

- Linux unix-socket sidecar.
- podman.
- Egress proxy through sidecar.

## Spike S8 — subscription login through a header-swapping relay

### Setup

- Purpose: test `add-worker-model-subscription` D3. Worker relay adds short-lived token. Agent process never sees it.
- Scripts: `~/.pi-spike-login` (local, not in repo).
- pi 1.10.0 on macOS.
- Run: `--mode rpc --provider anthropic --model haiku --no-tools`.
- Scratch `HOME` + `PI_CODING_AGENT_DIR`.
- `ANTHROPIC_OAUTH_TOKEN` = placeholder containing `sk-ant-oat`.
- `models.json` sets only `providers.anthropic.baseUrl` = relay URL `/model/anthropic`.

### Relay

- Loopback HTTP.
- Allows only `/v1/messages*`.
- Fixed upstream `https://api.anthropic.com`.
- Replaces `authorization`.
- Reads token per request.

### Mechanism

- pi picks subscription mode by substring `sk-ant-oat` in key (`isOAuthToken`, pi-ai `anthropic-messages.js`).
- pi sends `oauth-2025-04-20` beta header.
- Placeholder must contain `sk-ant-oat`.

### Token source

- Operator ran `pi auth print-bearer-token --provider anthropic` into 0600 file.
- Refresh token not copied.
- File deleted after run.

### Result — one pi process, real API

| turn | relay token | result |
|---|---|---|
| 1 | valid | 200, answer correct |
| 2 | invalid | 401, turn ends with error, pi keeps running, no retry seen |
| 3 | replaced | 200, answer correct, no pi restart |

- Same three steps passed earlier against fake upstream with two distinct tokens.
- Token absent from pi stdout/stderr, pi files, relay log.

### Not tested

- Worker image pi 1.8.0.
- Container.
- Tool calls.
- Long streams.
- Server-side token delivery and renewal.
- Two distinct real tokens.

## Proposed architecture

```mermaid
flowchart LR
    UI["Electron / Browser"]
    SRV["Dashboard server"]
    WA["Worker daemon A (machine 1)"]
    WB["Worker daemon B (machine 2)"]
    C1["container C1: pi YOLO + worktree pi/task"]
    C2["container Cn"]
    C3["container C1"]
    UI -->|tunnel: zrok / tailscale| SRV
    WA -->|outbound WS scope worker| SRV
    WB -->|outbound WS scope worker| SRV
    WA ---|unix socket| C1
    WA ---|unix socket| C2
    WB ---|unix socket| C3
    SRV -.->|refs/worker/task| SRV
```

```mermaid
sequenceDiagram
    actor U as User
    participant S as Server
    participant W as Worker
    participant C as Container pi
    U->>S: spawn(target=worker|auto)
    S->>S: scheduler picks worker (free slots, warm repo cache)
    S->>W: ask worker heads
    W-->>S: known heads
    S->>W: delta bundle
    W->>W: git worktree add -b pi/task
    W->>C: docker run + spawnToken
    C->>W: bridge traffic (relay)
    W->>S: session_register(spawnToken)
    C->>W: turns
    W->>S: per-turn return bundle
    S->>S: fetch refs/worker/task
    S->>U: diff / merge / PR UI
```

- Worker daemon (Node): pairs as device kind `worker`, tier `operate`; advertises slots, runtimes (`docker|podman|vm`), repo caches, OS/arch; commands `spawn|stop|sleep|wake|logs|sync`.
- Worker-as-relay: containers never hold server creds; only worker needs network path to server. Per-session capability (bridge + scoped spawn) issued by server, relayed by worker.
- Nested delegation: session calls spawn API (pi-dashboard skill) → worker relay → server scheduler → any worker. Parent/child link + depth limit + per-tree slot budget. Child return bundle base = parent branch head.
- Server: new spawn mechanism `remote-worker`; scheduler; bundle store; `refs/worker/*` namespace; reuse spawnToken watchdog.
- YOLO profile inside container: `PI_DASHBOARD_GRANT_YOLO=unscoped`, path gate off, short `ask_user` timeout; non-root, `--init`, no docker socket, optional egress allowlist, secrets 0600 file mount, cgroup cpu/mem limits.
- Remote reachability: workers prefer tailscale / TLS gateway; Electron via existing tunnel; `pi_tls_` tokens enforce TLS origin.
- Cloudroom features to defer: teleport (move session jsonl host↔worker), sleep/wake idle containers, fsynced prompt queue, disk guard.

## Adoption from t3code

Status: rows 1–5 written into OpenSpec changes (design, specs, tasks). Not implemented. Open: revoke on unpair, key-bound bearer.

Why model not portable whole: t3code workers = persistent machines already signed in by human. Ours = disposable YOLO containers. Direction also differs: t3code A calls into worker and holds worker's token; our worker dials out and holds dashboard bearer.

### Already covered (keep ours)

| concern | our design | comparison |
|---|---|---|
| server identity | core D7: pin server fingerprint, re-prove before sending bearer | stronger than `answersAs` |
| confined credential | core D5: device kind `worker`; nested D1: `PI_WORKER_CAP` container-only capability | matches peer scope |
| model credentials | `add-worker-model-subscription` D3: relay adds short-lived token, container never sees it | stronger than machine login |
| origin/tree | nested D3: parent from connection + `rootId`/depth on task tree | ≈ `linkOrigin` |
| secrets stay behind | extension-provisioning D6; agent-home-sync D10 | matches |

### Adopt

| method | gap in our design (no mention in five worker changes) | shape | landed | priority |
|---|---|---|---|---|
| Sliding expiry | worker bearer no expiry rule; `PairedDevice.expiresAt` absent = non-expiring | 30 d idle deadline on server row; new field `idleExpiresAt`, NOT `expiresAt`: `expiresAt` also triggers browser ceiling (30 d after pairing) in `currentVerdict`, would log out active worker. Heartbeats count as use. Expired → re-pair | `add-remote-worker-delegation` D5a | High |
| Narrow-only policy for children | nested limits depth, budget, ownership, rate, capacity; no rule for what child may use | policy = `{egress, grants}`; child = parent ∩ target worker, server computes, worker enforces with own settings; no request field for policy. Root and host-session child = worker policy. Restricted host session → narrower child: open question in nested design, not covered | `add-nested-worker-delegation` D11 | High |
| Refuse redirects on credential-carrying requests | no redirect rule (worker→server, relay `/model/<provider>/*`) | `redirect: "manual"`, 3xx = error | `add-remote-worker-delegation` D5b (covers later relay routes incl. `add-worker-model-subscription` D3) | High, small |
| Fail closed when worker cannot enforce policy | hello version check + capability flags only | capability `taskPolicy: 1`; code `policy_not_satisfiable`; scheduler skips worker lacking required capability, visible reason | nested D11 | Medium |
| Retry-safe delegation | no replay rule found for `worker_delegate_reserve.requestId` | dedupe on (parent, `requestId`), `request_id_conflict` on changed content; tool reports `outcome` `not_run` / `unknown` | nested D12 | Medium |
| Revoke on unpair | none | worker `unpair` best-effort revokes own device row; needs one new worker-allowed route | open | Low |

### Go beyond t3code

- Key-bind worker bearer. Base: `PairedDevice.keys` primary device key + signed device proof (archived change `2026-11-15-device-key-mutual-check`).
- Idea: require worker device-key signature when minting `worker` ticket → stolen bearer alone fails.
- Design check: existing proof covers identity challenge, not ticket mint; bundle HTTP routes use bearer too, need same binding; replay protection needed.
- Value Medium/High. Spike first.

### Reject

- Refresh-token transfer (two machines rotate one login; `add-worker-model-subscription` D2 forbids).
- Unfenced full-access link.
- Self-reported environment id as identity proof.
- Machine-level provider login readable by agent as default for untrusted repos.
- Note: worker-local secrets file (core D13) nearest equivalent to t3code model, same exposure (agent can read key); `add-worker-model-subscription` D3 relay path preferred where it works.

### Suggested order

1. Key-binding spike.
2. Unpair route.

### Compatibility

- `idleExpiresAt` on `kind: "worker"` rows only. Other rows unchanged. Worker row without it = expired.
- All additive. Rollback = older server ignores policy → revoke worker devices (matches core rollback note).

## Open questions

1. ~~Worker channel: core scope `worker` vs plugin WS route with `peerCredential`.~~ RESOLVED (S4): plugin WS routes enforce local peer → remote unusable. Spike uses HTTP long-poll with paired-device bearer. Production: core `worker` WS scope (ticketed) or keep long-poll.
2. ~~Per-session credential shape for relay (bridge + spawn, short-lived, tree-scoped).~~ RESOLVED (S5): worker-local capability `PI_WORKER_CAP` (24 random bytes, base64url, worker-local, meaningless to server). Relay maps cap → taskId; allowlist `RELAY_API_ALLOW = ["POST /api/ws-ticket"]` else 403 `relay_path_not_allowed`; relay adds `POST /worker/delegate`. Bad cap → 403 `bad_capability`.
3. pi model credentials into container: mount `auth.json` 0600 vs server-brokered (credential vault). Direction chosen in `add-worker-model-subscription` D3 (relay adds short-lived token; still unimplemented).
4. Return cadence: per turn vs on idle vs on demand; conflict policy when host branch moves.
5. Dependency cache keying (lockfile hash) + cleanup.
6. VM backend (Lima/Apple container/Gondolin) vs docker/podman for untrusted repos.

## Next spikes

- S3 (partial — container bridge to isolated dashboard): done. Session active + prompt delivery proven. Real LLM turn remainder: done via S6 (short-lived OAuth access token only, no refresh path).
- S4 (done): worker daemon + coordinator plugin + relay. Follow-ups: persist tasks/workers; core `worker` scope or long-poll decision; worker sets `core.hooksPath`; LFS transfer; worktree checkout dominates warm time (4 s) → sparse checkout or pre-warmed worktree pool; server identity pinning; spawn dialog "delegate to worker" target via `remote-worker` mechanism; Linux worker should use unix-socket relay instead of loopback TCP (Docker Desktop loopback exposure).
- S5 (done): nested delegation through relay + capability auth. Follow-ups: server sends limits in hello reply + worker pre-check via `PI_WORKER_DEPTH` (limits currently checked server-side after snapshot+upload, ~0.4 s wasted); auto target prefers parent's worker (same cache, zero transfer); stop cascade vs detach decision; child→parent result report + parent `git fetch` child branch; agent-facing pi skill/tool wrapping `/worker/delegate`; prompt in body not query string.
- S6 (partial — second machine + real model turn, node-5): done. Real LLM turn worked (Haiku, one-line fix committed, return bundle 498 B). Container isolation: `--internal` isolated network, `--cap-drop ALL`, `no-new-privileges`, `--read-only`, 4g/2 cpus/512 pids, egress allowlist `api.anthropic.com:443` via CONNECT proxy. Remaining: tailscale, remote Electron, podman, large repo on second machine, extension/kb provisioning, long sessions, project toolchain provisioning (image lacks `python3`), `pi-schema@1.11.0` `ETARGET` build failure, token renewal path, D15 egress policy (default-deny; forwarder sidecar unproven, task 10.0 spikes it).
- S7 (partial — isolated task network + relay sidecar, OrbStack 2.2.5 / Docker 29.8.2): done. `isolated` gateway mode + sidecar bound task address only. Remaining: Linux unix-socket sidecar, podman, egress proxy through sidecar.
- S8 (done — subscription login through header-swapping relay, pi 1.10.0 / macOS): valid token 200, invalid token 401 with pi kept running, replaced token 200 without restart. Token absent from pi stdout/stderr, pi files, relay log. Remaining: worker image pi 1.8.0, container, tool calls, long streams, server-side token delivery and renewal, two distinct real tokens.
