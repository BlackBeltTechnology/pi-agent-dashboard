# Tasks

## 1. Shared worker protocol and types

Blocked by: none

- [ ] 1.1 Add `packages/shared/src/worker-protocol.ts`: versioned frames `worker_hello`, `worker_hello_ack` (limits, heartbeat interval/timeout, supported versions), `worker_spawn`, `worker_stop`, `worker_task_status` (closed state + failure-code sets), `worker_return_ready`, `worker_heartbeat`, plus `parseWorkerFrame()` narrowing untrusted JSON; verify with unit tests on the frame-codec seam (valid frames round-trip, unknown type ignored, bad version/shape rejected, >64 heads truncated).
- [ ] 1.2 Widen `SpawnMechanism` with `"remote-worker"` in `packages/shared/src/platform/spawn-mechanism.ts` (leave `selectMechanism` and the spawn-env-contributor mechanism union unchanged); add `SpawnTarget` (`local` | `worker` + `workerId` | `any-worker`, optional `baseRef`) and optional `target` on `SpawnSessionBrowserMessage` and the REST spawn request type; verify `tsc --noEmit` and existing spawn-mechanism tests pass.
- [ ] 1.3 Add browser frames for worker list and task state (`workers_snapshot`, `worker_task_update`) to `browser-protocol.ts` and their `observe` tier in `ws-message-tiers.ts`; add worker routes `/api/worker/tasks/:taskId/bundle` and `/return` (`operate`) and operator routes `/api/worker-tasks/:taskId/diff-stat` (`observe`), `/merge`, `/push`, `/pr`, `/stop`, `DELETE /api/worker-tasks/:taskId` (`control`) to `route-tiers.ts`; verify the route-tier table test covers every new route.
- [ ] 1.4 Update `packages/shared/src/AGENTS.md` rows (and `platform/AGENTS.md`) for the new/changed files; verify rows present.

## 2. Worker device kind, ticket scope and bearer confinement

Blocked by: 1

- [ ] 2.1 Add optional `kind?: "worker"` to `PairedDevice`/`PairedDeviceView` in `packages/server/src/pairing/paired-devices.ts`, settable only at issuance (pairing approval of a worker request, direct issuance); verify legacy registry fixture loads unchanged and a worker row round-trips (bearer-device-auth "Legacy rows load unchanged").
- [ ] 2.2 Add `worker` to `CORE_WS_ROUTE_SCOPES` and map `/ws/worker` in `routeScopeForUrl` (`packages/server/src/auth/ws-ticket.ts`); add `decideWorkerTicketMint` in `/api/ws-ticket` (kind `worker` + tier `operate`, no local-trust path); verify on the `POST /api/ws-ticket` seam: worker mints, ordinary operate device 403, bearer-less local caller 403, worker ticket refused on `/ws` and browser ticket refused on `/ws/worker`.
- [ ] 2.3 Confine worker bearers in the auth plugin: allow only `POST /api/ws-ticket` (scopes `worker`,`bridge`), `/api/worker/*` and `POST /api/pair/challenge`; else 403 `worker_route_not_allowed`; verify with route tests (`POST /api/session/spawn`, browser-scope ticket and every `/api/worker-tasks/*` route refused, own task included). Add a route-table test that every `/api/worker/*` route refuses non-worker devices and checks task ownership.
- [ ] 2.4 Add `--kind worker` to `pi-dashboard token create` (`packages/server/src/cli.ts`) printing the token once with a `pi-dashboard-worker pair <url> --token-file` hint; show the kind in the Paired Devices settings list; verify CLI test and client list test.
- [ ] 2.5 Security review of the new scope and confinement with `security-hardening` + `doubt-driven-review` (irreversible public scope name); record findings in the PR description; update `auth/AGENTS.md` and `pairing/paired-devices.ts.AGENTS.md`.
- [ ] 2.6 Idle expiry (D5a): tests first with a fake clock on the `PairedDeviceRegistry` and ticket-mint seams. Cover: expired after 30 idle days → 401 `device_expired`; bearer use extends; at most one deadline write per day; missing or malformed `idleExpiresAt` on a worker row refused; an active worker passes 30 days after pairing (no browser ceiling); ordinary rows unchanged. Then implement `idleExpiresAt` in `paired-devices.ts` and verify they pass.

## 3. Server worker channel and registry

Blocked by: 2

- [ ] 3.1 Create `packages/server/src/worker/worker-registry.ts` (online state, slots, runtimes, heads per repoKey, last-seen) and `worker-ws-handler.ts` (hello-first, version check, `worker_hello_ack` with limits, heartbeat timeout → offline, newer socket supersedes older); wire the `/ws/worker` upgrade in `server.ts`; verify on the worker-ws-handler seam with a fake socket: non-hello first frame closed, unsupported version refused, silent worker goes offline, second connection supersedes.
- [ ] 3.2 Broadcast `workers_snapshot` on registry change to `observe`+ browsers; verify with a browser-gateway test.
- [ ] 3.3 Structured logs for connect/disconnect/hello (worker id, version, slots) with no ticket/bearer; verify log assertions in the handler tests ("No secrets in logs").
- [ ] 3.4 Add `packages/server/src/worker/AGENTS.md` with one row per file; verify present.
- [ ] 3.5 Extend the idle deadline from `worker_heartbeat` (D5a); verify on the worker-ws-handler seam with a fake clock: 45 days of heartbeats without HTTP use keep the bearer valid.

## 4. Snapshot, delta bundles and return ingest

Blocked by: 3

- [ ] 4.1 Implement `worker-snapshot.ts`: repoKey (smallest root commit), temp-index snapshot to `refs/worker-snap/<taskId>` (uncommitted + untracked non-ignored; `baseRef` mode uses the ref commit); verify on temp repos: dirty/untracked included, ignored excluded, index file and `git status --porcelain` byte-identical before/after, clean tree equals HEAD tree, non-repo → `not_a_git_repo`.
- [ ] 4.2 Implement `worker-bundle-store.ts`: bundle `snap ^<advertised heads that pass cat-file -e>` into `~/.pi/dashboard/workers/bundles/`, delete on `starting`/task end, TTL GC (default 1 h) and boot sweep; verify delta vs full bundle, unknown sha ignored, GC removes files.
- [ ] 4.3 Add `GET /api/worker/tasks/:taskId/bundle` and `POST /api/worker/tasks/:taskId/return` (worker bearer, foreign task → 404, size cap → 413, streamed); ingest = `git bundle verify` + fetch `pi/<taskId>` into `refs/worker/<taskId>` + ancestry check (`bundle_verify_failed`, `return_not_descendant`, `source_repo_missing`); verify with route tests on temp repos including a corrupt bundle and unrelated history.
- [ ] 4.4 Performance check (`performance-optimization`): benchmark test on this monorepo asserting warm delta < 1 MB and ~2 MB return ingest ≤ 200 ms (skipped in CI when the repo is shallow); log sizes and durations per spawn/return.

## 5. Task store, reconcile and stop

Blocked by: 4

- [ ] 5.1 Implement `worker-task-store.ts` persisting tasks to `~/.pi/dashboard/workers/tasks.json` atomically; reload at boot; verify restart test (tasks listed with worker and last returned sha).
- [ ] 5.2 Reconcile on hello: unknown-on-server → `worker_stop`; missing-on-worker → `lost` + slot freed; disconnect → `disconnected`, grace (default 120 s) → `lost`; verify on the worker-ws-handler seam.
- [ ] 5.3 Stop: `POST /api/worker-tasks/:taskId/stop` and session-stop routing send `worker_stop`, queue while offline, stop timeout (default 30 s) → `lost`; `DELETE` removes task + `refs/worker-snap` + `refs/worker`; verify with handler + route tests.
- [ ] 5.4 Broadcast `worker_task_update` on every transition with phase timings; verify browser frame test.

## 6. Scheduler, remote-worker spawn and correlation

Blocked by: 5

- [ ] 6.1 Implement `worker-scheduler.ts` (online ∧ free slot ∧ runtime; warm base sha first, then used/total, then id; named target never falls back); verify unit tests for warm-wins, load spread, `no_worker_available`, `worker_unavailable`.
- [ ] 6.2 Add the `remote-worker` branch in `spawnPiSession` (`process-manager.ts`) before `existsSync`/`chooseMechanism`: no host preflight, git-repo check, scheduler, snapshot, bundle, persist, `worker_spawn` with spawn token and cwd relative to repo root; return `SpawnResult` with `mechanism`, `workerId`, `taskId`; verify on the `spawnPiSession` seam (host without tmux delegates; resume/fork/ACP → `unsupported_for_worker`).
- [ ] 6.3 Accept `target` in `handleSpawnSession` (`session-action-handler.ts`) and `POST /api/session/spawn` (`session-api.ts`) with `invalid_target` validation; absent target byte-identical; verify REST + browser handler tests.
- [ ] 6.4 Arm `armSpawnWatchdog` on `starting` using one config read; prepare timeout → `WORKER_PREPARE_TIMEOUT` + `worker_stop`; verify watchdog tests (cold 12 s prepare no `REGISTER_TIMEOUT`).
- [ ] 6.5 Bridge register gate: a bridge admitted with a worker-device ticket registers only with a live task token of that worker; link session ↔ task and expose `task.hostCwd` for grouping; verify on the bridge-gateway register seam (foreign/missing/ended token refused).
- [ ] 6.6 Update `spawn-process/AGENTS.md`, `process-manager.ts.AGENTS.md`, `spawn-register-watchdog.ts.AGENTS.md`, `browser-handlers/AGENTS.md`, `session/AGENTS.md` rows.

## 7. Review returned work on the host

Blocked by: 4

- [ ] 7.1 Add ref-mode diff-stat, push (`refs/worker/<id>:refs/heads/<branch>`, default `pi/<taskId>`), PR (gh head = pushed branch) and merge (source checkout, existing dirty-tree guards) to `git-worktree/git-operations.ts`; expose `/api/worker-tasks/:taskId/{diff-stat,merge,push,pr}`; `no_return` → 409; verify with temp-repo tests (diff-stat equals `git diff --stat snap worker`, push without checkout).
- [ ] 7.2 Update `git-worktree/AGENTS.md` and `routes/AGENTS.md` rows.
- [ ] 7.3 Store `{image, requiredTools[]}` per repoKey (tier `operate`), send it in `worker_spawn`, edit it in Settings › Workers; verify route, frame and component tests, and that a repository file cannot set it.

## 8. Worker package, pairing and control channel

Blocked by: 2

- [ ] 8.1 Scaffold `packages/worker` (`@blackbelt-technology/pi-dashboard-worker`, bin `pi-dashboard-worker`, Node ≥ 26, zero runtime deps, imports `worker-protocol.ts`), wired into pnpm workspace and vitest; verify `pnpm install` and an empty test run.
- [ ] 8.2 `pair <url>` via the pairing request/approval flow and `--token-file` + `--fingerprint`; prove `POST /api/pair/challenge`, store bearer 0600 and fingerprint in `<workerHome>/state.json`; verify against a fake server: pin stored, mismatch → `server_identity_mismatch` with no bearer sent.
- [ ] 8.3 Control channel: mint `worker` ticket, `/ws/worker`, hello with slots/runtimes/heads (≤ 64, committer-date order), heartbeat, backoff ≤ 30 s + jitter, revoked → stop with `device_revoked`, 401 `device_expired` → stop and ask for pairing; verify against the fake server.
- [ ] 8.4 `start [--slots N] [--runtime docker|podman] [--secrets-file f] [--allow-egress host:port]... [--allow-image ref]...` and `status` (works with daemon stopped); `start` without pairing exits non-zero; verify CLI tests.
- [ ] 8.5 Add `packages/worker/AGENTS.md` rows and register the package in root docs pointers where packages are listed (non-`docs/` files only).
- [ ] 8.6 One credentialed-request helper (D5b) with `redirect: "manual"`, used by ticket mint, bundle, return and relay forwarding; verify with two fake servers that a 307 on each path gives `redirect_refused` and the second server receives no request, and that a non-101 WS upgrade fails. Add a test that fails when `packages/worker` calls `fetch` outside the helper.

## 9. Worker task preparation and container runtime

Blocked by: 8

- [ ] 9.1 Repo cache + worktree: `git init --bare` cache, fetch bundle by ref (never `git clone <bundle>`), `worktree add -b pi/<taskId>`, corruption quarantine → `cache_corrupt` and no heads; verify on temp repos.
- [ ] 9.2 Runtime adapter interface (`docker`, `podman`) with detection; build run argv for the YOLO profile (D13): `--init`, non-root, cpu/mem limits, `no-new-privileges`, labels, path-identical mounts, no runtime socket, env set incl. `PI_DASHBOARD_TOKEN=relay-placeholder`, git identity, `core.hooksPath=/dev/null`, `GIT_LFS_SKIP_SMUDGE=1`; secrets file refused unless 0600 and mounted read-only; verify argv/env snapshot tests on the adapter seam and that no bearer/provider key appears in argv or env.
- [ ] 9.3 Report `preparing`/`fetching`/`starting`/`running`/`failed` with codes and phase timings; verify against the fake server.
- [ ] 9.4 Image and tool check (D16) and `<workerHome>` write probe (D17): `image_not_allowed` without a pull, `image_incompatible`, `toolchain_missing` with names, `worker_home_not_writable`; verify on the adapter seam and once with a real container.

## 10. Worker relay

Blocked by: 9

- [ ] 10.0 Spike first: isolated task network + `pi-relay` forwarder sidecar on Docker/Linux (unix socket) and podman, plus the egress proxy through the sidecar. OrbStack is done; Docker Desktop still needs the cross-task and idle checks (design D15 evidence). Record whether the host, the local network and the internet are unreachable while the relay works. If a runtime fails, stop and revise D6/D15 before 10.1.
- [ ] 10.1 Per-task relay behind the sidecar: daemon listener on a unix socket (Linux) or loopback TCP (OrbStack, Docker Desktop), network `pi-task-<taskId>`, sidecar bound to its task-network address only (test: unreachable from a container on the default bridge); forward `POST /api/ws-ticket` only for scope `bridge` with the worker bearer; else 403 `relay_path_not_allowed`; verify relay unit tests (spawn/GET refused, non-bridge scope refused).
- [ ] 10.2 WS upgrade proxy to the dashboard origin `/ws/bridge?ticket=` (TLS when https, Host rewritten, bidirectional pipe, close propagation); verify with a fake gateway that the ticket and frames pass and nothing else is forwarded.
- [ ] 10.3 Security pass (`security-hardening`) over relay + container profile: `docker inspect` shows no secret, relay logs carry no ticket/bearer.
- [ ] 10.4 Egress proxy (D15): exact `host:port` allowlist, IP literals and private/loopback/link-local resolutions refused, address pinned between check and connect; start-up probe → `egress_not_isolated` + zero slots; verify unit tests and a real-container probe.

## 11. Worker returns, stop and restart

Blocked by: 10

- [ ] 11.1 Branch watcher (default 3 s): new commit on `pi/<taskId>` → bundle `^<snap>` → `POST return` with retry/backoff → `worker_return_ready`; queued while disconnected; verify against the fake server (no commit lost across a disconnect).
- [ ] 11.2 Stop/exit: final return, remove container, remove worktree (and Linux task network), keep cache, report `stopped` or `failed/container_exited`, free slot; verify adapter-stub tests.
- [ ] 11.3 Persistent local state + restart: re-adopt labelled running containers and relays, sweep orphans; verify restart tests with the adapter stub.

## 12. Client: Run on, Workers settings and session badge

Blocked by: 6, 7

- [ ] 12.1 Store `workers_snapshot`/`worker_task_update` in client state; verify reducer tests.
- [ ] 12.2 "Run on" selector (Local | worker `<id>` free/total | Any worker; hidden with no workers; full/offline disabled with reason) in the worktree spawn dialog and the folder spawn action; worker target sends one `spawn_session` with `target` and skips `POST /api/git/worktree`; verify component tests (worktree-spawn-dialog scenarios), keyboard/ARIA labelled.
- [ ] 12.3 Settings › Workers section: paired workers, online state, slots, runtimes, tasks with stop/remove and returned-work actions (diff-stat, merge, push, PR); verify component tests.
- [ ] 12.4 Session card: delegated session grouped under `task.hostCwd` with `worker <id>` badge; stop routes to task stop; verify component tests.
- [ ] 12.5 Update client `AGENTS.md` rows for touched components (`components/spawn`, `components/worktree`, settings, session card).

## 13. User documentation

Blocked by: 12

- [ ] 13.1 Create `packages/docs-site/src/content/docs/mobile-sharing-settings/remote-workers.mdx` (pair a worker, start/status, Settings › Workers, project images, allowed hosts, security model) and register it in `packages/docs-site/src/docs-registry.ts`; verify page builds.
- [ ] 13.2 Update `packages/docs-site/src/content/docs/git/worktree-dialogs.mdx` for the "Run on" selector; add/update capture targets with `covers` ids and re-record via `capture`/`capture:try` into `packages/docs-site/frames/`.
- [ ] 13.3 Update `packages/docs-site/src/content/docs/sessions/start-stop-sessions.mdx` for delegated sessions (badge, stop, returned work); re-capture screens.
- [ ] 13.4 Delegate a `docs/user-features.md` bullet to DocScribe; map it in `packages/docs-site/src/user-features-map.json`; update the `site/index.html` feature list; cover new screens or list them in `inventory-exclusions.json`.
- [ ] 13.5 Run `pnpm --filter ./packages/docs-site build`, `check-frames`, `check-inventory`; verify all pass.

## 14. Architecture docs for durable decisions

Blocked by: 11, 12

- [ ] 14.1 Delegate to DocScribe (caveman style): promote D1 (core `worker` WS scope), D3 (per-task relay to `/ws/bridge`) and D4 (snapshot + delta bundles, `refs/worker*` namespace) into `docs/architecture.md` or a new `docs/remote-workers.md`, and mark `docs/research/remote-worker-delegation.md` S1–S4 items as implemented; verify `kb_search "remote worker relay"` returns the new section.

## 15. Integration

Blocked by: 11, 12

- [ ] 15.1 Opt-in Playwright + docker harness E2E: pair a worker, delegate from the dialog, bridge registers through relay, commit returns to `refs/worker/<taskId>`, diff-stat shown, stop frees slot; verify `npm run test:e2e` spec passes.
- [ ] 15.2 Budget run on this monorepo with a warm worker: warm spawn ≤ 5 s, delta < 1 MB, return ingest ≤ 200 ms; record numbers in the PR.
- [ ] 15.3 Failure drills: kill worker mid-task and reconnect, restart server with running task, corrupt return bundle, corrupt cache, stop while offline; verify each matches the design failure-mode table and no slot leaks (`status` and Settings agree).
- [ ] 15.4 Full suite `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and `npm run quality:changed` clean.

## Workflow follow-up

- Run `plan-proposal` (doubt-review + scenario-design) before implementation.
- Archive with `ship-change` after review; then unblock `add-nested-worker-delegation` and `add-worker-extension-provisioning`.
