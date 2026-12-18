# Design

## Context

See proposal.md (Why). This change builds on `add-remote-worker-delegation` (change 1). It reuses:
- the `/ws/worker` ticket scope and frames (D1);
- bulk-over-HTTP (D2);
- per-task relay pipes to `/ws/bridge` (D3);
- the `kind: "worker"` device confinement (D5);
- the worker-pinned server identity (D7);
- the `remote-worker` seam in `spawnPiSession` (D8);
- the persisted task store and reconcile (D10);
- review on `refs/worker/*` (D11);
- path-identical worktree mounts (worker-daemon *Tasks run in an isolated YOLO container*);
- session ↔ task linkage (D14).

It integrates with `add-nested-worker-delegation` (bridge `delegate_request`, relay `/worker/delegate`, D3 parent-from-connection) and with `add-worker-extension-provisioning` (D6 state exclusion, D7 kb rebuilt in the container).

Verified current state (code survey; corrections to the contract inventory are marked ✱):
- **Origin model.** `session/session-origin.ts` already models non-local sessions. `originOf(session)` is `{local:false, deviceId}` when `originDeviceId` is set, and `decideResume` refuses every non-local origin (`remote-origin-live` / `remote-origin-ended`). Change 1 D3 attributes a relayed bridge to the worker device, so a worker session is "remote" today and hits every remote refusal.
- **Force kill.** `browser-handlers/session-action-handler.ts` `forceKillSession` (≈1392) refuses non-host pid targets via `operatorMaySignal` / `resolvePidTarget` (`session/pid-target.ts`, `originDeviceId` ⇒ `foreign`). ✱ The terminator is `spawn-process/session-terminator.ts`, not `session-terminator.ts`.
- **Terminal.** `terminal/terminal-manager.ts` `createTerminalManager` spawns host `node-pty` (`spawn(cwd, opts)`). `terminal/terminal-gateway.ts` serves `/ws/terminal/:id`. The WS messages `create_terminal` / `open_inline_terminal` are tier `operate`.
- **Files and search.** `routes/file-routes.ts`, `routes/file-write-binary-routes.ts` and `routes/grep-routes.ts` (`runGrep`, `detectRipgrep`) read the host filesystem behind the shared cwd admission and containment guards. Their tiers are listed in `shared/src/route-tiers.ts` (`/api/file*`, `/api/grep` observe; writes control).
- **Session diff.** `session/session-diff.ts` `enrichWithGitDiff` runs host git. `session/session-diff-source.ts` `resolveDiffSource` gates the transcript read with `mayReadLocalSessionFile` and otherwise falls back to the diff-event store.
- **Live preview.** `live-server/live-server-manager.ts` and `preview-pool.ts` proxy host-loopback upstreams only. ✱ The pool range is configurable (`range()`), not hard-coded to 18600-18699.
- **Retained transcripts.** `session/remote-transcript-store.ts` keeps a full-fidelity retained transcript for remote sessions; that file is the `.jsonl` for display and payloads.
- **Vault.** `vault/vault-delivery-hub.ts` refuses with `transport-insecure` unless `provenTls` and `ticketTls` are both observed on the carrying connection.
- ✱ **Plugin paths.** Plugin files live under `packages/<plugin>/src/server/…` (the contract omitted `src/`). The plugin server context is `packages/dashboard-plugin-runtime/src/server/server-context.ts`. Plugin spawns go through `createPluginSpawnHook` in `server.ts` and `spawn-process/plugin-spawn-worktree.ts`.
- ✱ **REST spawn from a container.** `POST /api/session/spawn` from inside a container (the pi-dashboard skill) is not a host spawn today. Change 1's relay answers it with 403 `relay_path_not_allowed`, and the worker bearer is confined to worker routes (D5). The in-container spawn road is change 2's `delegate` tool. This change does not open the REST road (D13).

## Goals / Non-Goals

**Goals:**
- Every dashboard feature that touches a cwd, PID or port works for worker sessions, or shows "Not available on worker"; none errors opaquely.
- The local path is byte-for-byte unchanged. The locality check is the only addition on it, and its result is `local`.
- A YOLO agent cannot use the broker to reach anything beyond its own worktree and container.

**Non-Goals (design-level):**
- No general-purpose tunnel. Port forward reaches the container's loopback only.
- No dashboard server plugins executing on workers.
- No new worker → server credential. Everything rides the existing worker-device bearer and `worker` ticket scope.

## Architecture

```mermaid
flowchart LR
    UI["Browser / Electron"]
    subgraph Host["Dashboard server"]
        R["routes: /api/file*, /api/grep, /api/git/*, /api/session-diff, preview proxy, /ws/terminal, resume/fork, force_kill, spawn"]
        L{"resolveLocality(sessionId | cwd)"}
        LOC["existing host code path (unchanged)"]
        REM["existing remote-origin refusal (unchanged)"]
        BC["WorkerBroker client + stream hub"]
        TS[("worker task store: session binding, generation, retainUntil")]
        PR["plugin runtime ctx.cwdAccess"]
    end
    subgraph W["Worker machine"]
        D["pi-dashboard-worker broker"]
        WT[("tasks/T worktree + sessions/T")]
        C["task container (pi YOLO)"]
    end
    UI --> R
    PR --> L
    R --> L
    L -->|local| LOC
    L -->|remote device| REM
    L -->|worker T| BC
    L --- TS
    BC -->|"worker_broker_* on /ws/worker"| D
    BC <-->|"/ws/worker/stream/:id (term, port)"| D
    D -->|"POST /api/worker/broker/:reqId/result"| BC
    D -->|"fs.* / fs.grep (contained)"| WT
    D -->|"git.exec, term, port connector, kill ladder (runtime exec API)"| C
    C --- WT
```

### fs family

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant W as Worker broker
    B->>S: GET /api/file?cwd=<workerHome>/tasks/T/src&path=a.ts
    S->>S: tier check (observe) → resolveLocality → worker(T, gen 3)
    S->>W: worker_broker_request {reqId, T, gen 3, op: fs.read, path, deadline 10s}
    W->>W: gen check → realpath ⊂ worktree → open O_NOFOLLOW → fstat matches
    alt size ≤ 256 KiB
        W-->>S: worker_broker_response {ok, result: bytes+meta}
    else larger
        W->>S: POST /api/worker/broker/reqId/result (stream)
        W-->>S: worker_broker_response {ok, streamed: true}
    end
    S-->>B: same response shape as local
    S->>S: audit {op, rel path, outcome, ms, bytes}
```

### terminal family

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant W as Worker broker
    participant C as Container
    B->>S: create_terminal {cwd} (tier operate)
    S->>S: locality → worker(T); register RemoteTerminalSession, mint streamId (single-use, 10 s)
    S->>W: worker_broker_request {op: term.open, streamId, cwd, cols, rows}
    W->>C: Engine API exec {Tty:true, User: pi, WorkingDir: cwd} + start (hijacked)
    W->>S: POST /api/ws-ticket {scope: worker} → WS /ws/worker/stream/streamId
    W-->>S: worker_broker_response {ok}
    B->>S: /ws/terminal/:id (unchanged browser path)
    B->>S: keystrokes (binary)
    S->>W: stream binary
    W->>C: exec stdin
    C-->>W: output
    W-->>S: stream binary (pause > 1 MiB buffered)
    S-->>B: output + existing buffer/replay
    B->>S: resize
    S->>W: stream text {resize}
    W->>C: POST /exec/{id}/resize
```

### port-forward family

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server preview proxy
    participant W as Worker broker
    participant C as Container
    B->>S: GET capability preview path (existing tiers / sandbox)
    S->>S: target localhost:5173 of worker session → upstream = worker(T)
    S->>W: worker_broker_request {op: port.forward, streamId, port: 5173}
    W->>C: exec -i node /app/worker-portfwd.mjs 127.0.0.1 5173 (stdio = TCP)
    W->>S: WS /ws/worker/stream/streamId
    S->>W: raw HTTP bytes (agent socket = stream Duplex, keep-alive ≤ 6/preview)
    W->>C: stdin
    C-->>W: stdout
    W-->>S: raw bytes
    S-->>B: proxied response (headers rewritten as today)
```

### resume family

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server
    participant W as Worker
    participant C as Container
    B->>S: resume_session {sessionId}
    S->>S: locality → worker(T, resumable, retainUntil ok, gen 3)
    alt worker online
        S->>W: worker_broker_request {op: session.resume, T, gen 4, spawnToken}
        W->>W: worktree add tasks/T from pi/T (no transfer), mount sessions/T
        W->>C: run container, pi --session <retained file>
        W-->>S: worker_task_status starting (watchdog arms, change 1 D9)
        C-->>S: session_register {spawnToken} via relay
        S-->>B: resume_result ok
    else worker offline / retention passed
        S-->>B: resume_result {code: worker_offline, offerFork: true}
        B->>S: fork_session (any worker)
        S->>S: new task T2 base refs/worker/T, seed jsonl from retained transcript
    end
```

## Decisions

### D1 Session locality seam layered on the origin model (durable)
- Context: worker sessions already look "remote" through `originOf`, and every remote refusal fires. The existing refusals must stay for genuinely foreign devices (the #E15 path-collision rationale).
- Choice: new `packages/server/src/worker/session-locality.ts`. It exports:

  ```ts
  type SessionLocality =
    | { kind: "local" }
    | { kind: "worker"; workerId; taskId; generation; worktreePath }
    | { kind: "remote"; deviceId };
  resolveLocality(ref: { sessionId } | { cwd }): SessionLocality;
  ```

  - The order is: task binding by session id (task store), then cwd prefix ⊂ any known task worktree path, then `originOf`.
  - Worker task ids are random, so a cwd-prefix match is authoritative even when the dashboard host also runs a worker (same path on disk).
  - Routes branch once, at the top of their handler. The `local` branch is the untouched existing body.
- Rejected:
  - A per-route ad-hoc check of `originDeviceId`: it duplicates logic, and a worker-relayed session cannot be told apart from a foreign device without the task store.
  - Teaching `originOf` about tasks: it is a security primitive with many callers; widening it risks re-opening #E15 paths.

### D2 Transport: control frames, per-stream WS, HTTP bodies (durable)
- Context: change 1 forbids bulk bytes on `/ws/worker` (D2) and chose one socket per bridge stream over multiplexing (D3). The broker needs three shapes of traffic: request/response, interactive duplex, and bulk bodies.
- Choice:
  - Request/response: the four `worker_broker_*` frames on `/ws/worker`, each ≤ 64 KiB, `v` on every frame.
  - Interactive duplex: a dedicated WS per terminal or per forwarded TCP connection at `/ws/worker/stream/:streamId`.
    - `routeScopeForUrl` maps the prefix to the existing `worker` scope, minted per stream by `POST /api/ws-ticket {scope:"worker"}`.
    - The stream id is single-use and bound to the issuing worker, with a 10 s TTL.
    - Binary frames carry data; text JSON carries control (`resize`).
  - Bulk bodies: `POST /api/worker/broker/:reqId/result` and `GET /api/worker/broker/:reqId/payload`. They take the worker bearer and pending requests of the caller only, 404 otherwise; they are added to `route-tiers.ts` at `operate` and to the D5 worker allowlist.
  - Hello capability `broker: 1`.
- Why: the same arguments as change 1 D3. One noisy terminal cannot block the control channel, and WS/TCP flow control gives back-pressure for free. No new ticket scope is needed, so nothing changes for old servers beyond the capability.
- Rejected:
  - Multiplexing streams in `/ws/worker` frames: needs stream ids, credit-based flow control, and couples liveness to volume.
  - An HTTP long-poll per op: latency kills the 100 ms echo budget.

### D3 File and grep ops run on the worker host; git and everything executable runs in the container (durable)
- Context: the agent is YOLO and controls the worktree, including `.git` config through the writable cache mount. Running `git` on the worker host against that repo would let agent-written `core.fsmonitor`, `diff.external`, `filter.*.process` or `core.pager` execute on the worker host. That is a container escape. Pure file reads cannot execute anything, and the containment check stops symlink escapes.
- Choice:
  - `fs.*` run in the daemon on the worker host against `<workerHome>/tasks/<taskId>`. They reuse `packages/shared/src/containment-guard.ts`: realpath ⊂ realpath(worktree), `O_NOFOLLOW` open, and an fstat dev/ino match against the decided real path. The root is the worktree only, with no git-common-root widening, because the common root is the shared cache.
  - `fs.grep` runs `rg --no-config --no-follow` on the worker host, or the bounded JS scan in a worker thread with the same caps and 10 s timeout as the server. Matches are re-filtered by containment.
  - `git.exec` runs inside the task container through the runtime exec API, with the allowlisted verbs and `-c core.fsmonitor=false -c core.pager=cat --no-ext-diff --no-textconv`. Inside the container the agent can already run anything, so nothing escalates.
- Rejected:
  - Host-side git with hardened `-c` flags: the denylist of executable config keys is open-ended (filters, hooks, credential helpers, `include.path`).
  - fs via container exec: about 100–200 ms per op breaks the 150 ms read budget, and it gains nothing over containment.

### D4 Terminal = runtime Engine API exec TTY (durable)
- Context: the worker package has no native dependencies (change 1). `docker exec -it` needs a client-side TTY, which would mean shipping `node-pty` on the worker.
- Choice: the worker uses the Engine HTTP API over the runtime socket on the worker host: `POST /containers/{id}/exec {Tty:true,User:"pi",WorkingDir}`, a hijacked `POST /exec/{id}/start`, and `POST /exec/{id}/resize`. Docker and podman (`podman system service`, compatible API) both serve it; the socket path comes from worker config.
  - When there is no API socket, the worker advertises `brokerOps` without `term`/`port`, and the UI shows "Not available on worker (runtime API socket not configured)".
  - The socket stays on the worker host and is never mounted into containers, which keeps the change 1 profile.
- Server side: `terminal-manager.ts` gains a `RemoteTerminalSession` that implements the existing `TerminalSession` interface. The gateway, replay ring, naming, keep-alive and inline-terminal logic stay unchanged.
- Back-pressure: the worker pauses the hijacked stream above 1 MiB `bufferedAmount` and resumes below 256 KiB. The server's existing ring bounds memory per terminal.
- Rejected:
  - `node-pty` on the worker: a native build per platform and a new runtime dependency.
  - `script -qfc` in the container: resize cannot be propagated.

### D5 Port forward = in-container connector over a stream per TCP connection (durable)
- Context: dev servers usually bind `127.0.0.1` inside the container, so a published port or the per-task network cannot reach them. The preview proxy (tiers, capabilities, sandbox) must stay the single trust boundary.
- Choice:
  - For each upstream TCP connection the preview proxy wants, the server asks `port.forward {port}`.
  - The worker runs `exec -i node /app/worker-portfwd.mjs <port>` in the container: about 20 lines, image-provided, and it connects only to `127.0.0.1` / `::1`. It pipes the exec stdio onto a fresh stream WS.
  - The server's HTTP agent for that preview uses a `createConnection` that returns a Duplex backed by the stream, keep-alive ≤ 6 per preview.
  - Static targets of worker sessions use `fs.read`.
  - Agent-declared URLs still need the confirm chip.
- Rejected:
  - Publishing container ports: exposes them on the worker's network and fails for loopback-bound servers.
  - An HTTP-level proxy in the worker: re-implements the preview proxy's header and capability rules off-host.

### D6 Session persistence and resume on the same task id (durable)
- Context: change 1 removes the container and worktree on stop. pi's session file records the cwd, and worker cwds are path-identical per task id, so resuming into a different task id changes the cwd.
- Choice:
  - Each task mounts `<workerHome>/sessions/<taskId>` as the container's `~/.pi/agent/sessions` (separate from change 3's excluded host sessions).
  - Stop keeps that directory and branch `pi/<taskId>` in the cache until `retainUntil` (`worker.broker.sessionRetention`, default 7 d); the worker GC sweeps both after it.
  - The task store gains `sessionId`, `sessionFile`, `generation`, `resumable` and `retainUntil`.
  - A new transition `stopped → preparing` (resume) increments `generation`, re-adds the worktree from `pi/<taskId>` with no transfer, and launches `pi --session <file>` at the same cwd.
  - Every broker request carries `generation`. A mismatch gives `stale_task`.
- Rejected:
  - A new task id per resume: a different cwd breaks pi's session-to-cwd association and the session-diff/cwd keyed state.
  - Keeping containers alive while idle: costs slots (sleep/wake stays deferred by change 1).

### D7 Fork and cross-worker resume = new task from the returned head (one line)
Before forking, the worker forces a return (as change 2 D5 step 4) and branches `pi/<T2>` locally from `pi/<T>` (change 2 D6 `snapshotLocal`), copying the `.jsonl` (fork-from-entry truncation is done by the same pi fork invocation the local path builds); on another worker the base is `refs/worker/<T>` plus a jsonl seeded from the server-retained transcript (`remote-transcript-store.ts`, full-fidelity).

### D8 Force-kill ladder on the worker (one line)
`forceKillSession` branches on locality: `worker` → `proc.kill` runs SIGTERM to pi through `kill --signal TERM` on the container (`--init` forwards it), waits 2 s, then `stop -t 5`, then `kill`; the worker then runs the change 1 stop path (final return, cleanup per D6 retention) and reports; `success` only after the container is confirmed gone. The host PID registry and `session-terminator` are never consulted for worker sessions.

### D9 Spawn locality inheritance in `spawnPiSession` (one line)
Before change 1's D8 branch, when `options.target` is absent and `parentSessionId` or `cwd` resolves to `worker(T)`, the server sets `target = worker(T.workerId)` and `baseRef = refs/worker/<T>` (after a forced return). An explicit `local` with a worker cwd gives `worker_cwd_not_local`. This covers `createPluginSpawnHook`, the agent-teams driver, automation actions and the MCP spawn tool without per-caller edits.

### D10 Plugin `cwdAccess` facade; migrate OpenSpec, flows, session-diff (one line)
`ServerPluginContext.cwdAccess(ref)` returns `{locality, readFile, list, stat, writeFile, git}`:
- local → the existing guarded host functions;
- worker → broker ops;
- `writeFile` requires the plugin's existing cwd write admission (harden-plugin-cwd-admission).

Migrated in this change:
- The OpenSpec poll uses the local-derivation path over `cwdAccess`, never the CLI, for worker directories. The gate is one recursive `fs.list` with mtimes; the poll runs every 15 s while subscribed, because there is no fs watch on workers. Task toggle goes through `writeFile`.
- `flows-plugin/src/server/flow-files.ts` file open.
- Session-diff enrichment.

A plugin that does not declare `cwdAccess` support shows "Not available on worker".

### D11 KB, CodeGraph, automation watcher, MCP client list = unsupported on workers (one line)
Running dashboard server plugins on workers would be a new remote code-execution surface (indexes of about 229 MB, native drivers), and the agent-side kb already works in the container through change 3 D7. These panels and triggers declare no `cwdAccess` support and show "Not available on worker"; a worker-side plugin runner is a follow-up.

### D12 Vault over relay: allowed only with hub-proven TLS, task binding and per-worker opt-in (durable)
- Context: the hub refuses relayed sessions over plain transport (`transport-insecure`). The contract offered two options: trust the worker channel as transport proof, or keep the worker-local secrets file only. The container hop is on the worker machine (per-task network or loopback relay), the same trust class as a local unix socket there. The YOLO agent can read anything delivered to it.
- Choice:
  - Keep the existing remote-TLS proof unchanged. The hub must observe TLS on the connection that carries the relayed bridge, which is the worker → server hop. No "relay attests TLS" shortcut is added.
  - Add two conditions: (a) the session is bound by the register gate to a live task of that worker device, and (b) the worker device has `vaultDelivery: true`, set by an operator in Settings → Workers with a confirm that names the risk ("the agent can read and exfiltrate delivered values").
  - Refusal causes: `worker-relay-plain`, `worker-task-unbound`, `worker-not-opted-in`.
  - Deactivating the worker withdraws its values (existing rule).
- Rejected:
  - Treating the pinned worker channel as TLS proof: the hub would trust a claim about a hop it cannot observe.
  - Secrets file only: it forces model and tool credentials onto disk on every worker and loses rotation and revocation.

### D13 REST spawn from a container stays blocked (one line)
The relay allowlist is not widened. In-container spawns use change 2's `delegate` tool, which already inherits the locality, and the pi-dashboard skill text points to it when `PI_WORKER_RELAY` is set; widening the relay would give a YOLO container a control-tier dashboard road.

### D14 Transcript-backed features use the retained transcript (one line)
Attachment original zoom (`attachments/original-store.ts` `findOriginalInTranscript`), diff-event extraction and session listing after restart read the server-retained transcript for worker sessions, with no broker round trip; an end-to-end test proves retention through the relay (the contract marked it unverified).

### D15 Memory continuity = non-goal (one line)
hermes-memory and context-mode stores are SQLite or JSON with no merge semantics, and change 3 D6 excludes them as secret-bearing by default; sync would need conflict rules and a new opt-in surface, so containers stay memoryless and this is listed as a follow-up.

### D16 Feature flag and audit (one line)
`worker.broker.enabled` (server config, default `false`) is checked in the seam, so when it is off worker sessions get `worker_broker_disabled` and nothing reaches workers. Every op writes one audit line (`worker.broker` logger: workerId, taskId, op, principal, tier, outcome, ms, bytes, worktree-relative path; never content or keystrokes) and updates per-op latency histograms.

## Failure modes

| Failure | Behaviour |
|---|---|
| Worker offline mid-op | Control-channel close rejects all pending requests of that worker with `worker_offline` at once. Open streams continue until their own socket drops. The UI shows "Worker offline — retry when it reconnects". The session card keeps change 1's `disconnected` badge. |
| Stream lost (terminal) | The server marks the terminal disconnected and keeps its transcript. The worker keeps the exec 30 s for re-attach by a new stream id issued for the same terminal, then kills it. |
| Stale handle | Generation mismatch → `stale_task`. The client refetches the session and retries once. Unknown stream id → upgrade refused. |
| Op timeout | Deadline (fs 10 s, grep 10 s, git 30 s, term.open 10 s, port.forward connect 5 s) → 504 `worker_op_timeout` and `worker_broker_cancel`. The worker aborts the child process or read. |
| Large file | > 256 KiB → HTTP result stream. The same size caps as the local routes apply. A client abort cancels the request, and the worker stops uploading. |
| PTY flood | Back-pressure as in D4. The server ring caps memory. A browser that never drains is dropped by the existing gateway rules. |
| Container not running | git/term/port → `worker_task_not_running`. fs ops still work while the worktree exists (stopped and retained tasks: read-only, `fs.write` refused). |
| Retention expired | Resume becomes a fork offer (D7). fs ops → `worker_task_gone`. |
| Worker reconnects with a different generation | The change 1 reconcile wins. Server-side pending requests for that task fail `stale_task`. |

## Risks / Trade-offs

- [Container escape through git config executed on the worker host] → git runs only in the container (D3). Return bundling in change 1 runs `git bundle` with hooks off; filters do not run on bundle creation. That is noted for change 1's review.
- [Symlink and TOCTOU races by the agent] → realpath plus opened-handle verification on every op. Writes go to a temp file opened `O_EXCL` in the target directory, which is re-verified before rename.
- [Terminal = arbitrary exec] → explicit operator action at tier `operate`, inside the container only, audited. No broker op lets the agent or a lower tier execute.
- [Engine API socket on the worker host is root-equivalent] → it is used only by the daemon and never mounted. The daemon was already trusted with the runtime CLI (change 1).
- [Per-connection exec for port forward adds 100–200 ms on new connections] → keep-alive pool. The preview budget is not in scope.
- [Polling OpenSpec on workers costs requests] → one `fs.list` per 15 s per subscribed worker directory; zero when unsubscribed.
- [Vault values in a YOLO container] → per-worker opt-in with an explicit risk confirm; default off.

## Migration Plan

- State: the task store gains optional fields. Older servers ignore them and treat resumable `stopped` tasks as terminal. `<workerHome>/sessions/` is created lazily. Worker paired-device rows gain optional `vaultDelivery`; when absent it is false.
- Compatibility:
  - Local sessions: the seam returns `local` and runs the unchanged body. Tests assert identical responses.
  - Old worker (no `broker` capability): `worker_unsupported`, and the UI shows the unavailable state.
  - Old server: never sends broker frames, so a new worker is idle on that path.
  - New frames follow change 1 D1 (`v`, unknown types ignored).
  - Clients without the new `code` values show the generic error text, which is acceptable.
- Deploy: server + client, then worker update. Enable `worker.broker.enabled` after the E2E budget gate passes.
- Rollback:
  - Set `worker.broker.enabled=false`. All worker-session features return the unavailable state, and local behaviour never changed.
  - A full revert also deletes `<workerHome>/sessions/*` (the worker GC does this at retention) and ignores the extra task-store fields.
  - No host repo or host session file is written by this change.

## Seams under test

- `resolveLocality` (new: the single dispatch point) — catches local / worker / remote classification, cwd-prefix precedence and the binding after restart. It misses route wiring.
- Existing route handlers through fastify `inject` with a fake broker client (`/api/file*`, `/api/grep`, `/api/session-diff`, `/api/git/*`, `/api/open-in-system`) — catch the unchanged local path, worker delegation, unsupported codes and tiers. They miss real workers.
- `worker-protocol.ts` codec — catches frame shape, `v` and the 64 KiB cap. It misses timing.
- The worker broker against temp worktrees with planted symlinks and races — catches containment, atomic write, grep caps and the gen check. It misses containers.
- The worker runtime adapter stub (change 1 seam) extended with exec-TTY and connector calls — catches the git argv, the kill ladder order and terminal resize. It misses real Engine API quirks.
- `TerminalManager` with `RemoteTerminalSession` — catches gateway, replay and back-pressure behaviour. It misses the network.
- `forceKillSession` and the resume/fork handlers (existing seams) — catch the worker branch, `worker_offline` and the generation increment.
- `spawnPiSession` with no target and a worker cwd (existing seam) — catches inheritance and `worker_cwd_not_local`.
- `vault-delivery-hub` decide function (existing seam) — catches the three new refusal causes.
- Opt-in Playwright + docker worker E2E — catches the real round trip per family, the budgets and the retained transcript through the relay. It is slow and CI-optional.

## Open Questions

- The default retention (7 d) and the per-worker disk quota for retained sessions: tune after first use.
- Whether `fs.watch`-based push for OpenSpec on workers is worth a follow-up once poll cost is measured.
