# Proposal

## Why

A session delegated to a remote worker (`add-remote-worker-delegation`) starts without the operator's agent home. It has no hermes memory, no project memory or memory-store skills, no context-mode history, no global `AGENTS.md`, no subagent definitions and no model or MCP config. `add-worker-extension-provisioning` ships extension code and skill directories but deliberately excludes this state (its D6). `add-worker-session-broker` lists memory continuity as a non-goal (its D15). So a delegated worker does not "do the same work as a local worker": it forgets, repeats mistakes and loses what it learned when the container is removed. It also cannot use the operator's pi session history, which skills and scripts mine as task input. This change syncs the agent home, including session history, both ways. The host copy goes down at task start. What the worker learns merges back into the host, the host stays authoritative, and every merge records its provenance and can be rolled back.

## What Changes

- **Agent-home mirror (host).** A bare git repo `~/.pi/dashboard/agent-home.git` holds a sanitized snapshot of the text part of the agent home. A new commit is made only when the tree changes. Contents:
  - global context: `AGENTS.md` / `AGENTS.override.md` / `CLAUDE.md`, `SYSTEM.md`, `APPEND_SYSTEM.md`, and host ancestor context files outside the repo;
  - `agents/`, `prompts/`, `themes/`;
  - hermes markdown memory (`MEMORY.md`, `USER.md`, `failures.md`), hermes `skills/`, `projects-memory/<project>/` (memory and skills);
  - sanitized config: `models.json`, `models.json.d/`, `providers.json`, `mcp.json`, `hermes-memory-config.json`.

  Secrets, backups (`*.bak*`, `*.old`, `*.corrupt-*`), caches, `sessions/` (own transport, below) and anything change 3 already ships are never in the mirror. It goes to the worker as a delta git bundle against the mirror heads the worker advertises, cached at `<workerHome>/agent-home.git`.
- **SQLite store sync (down).** Stores: hermes `sessions.db` (436 MB here, plus WAL), and the context-mode project database for the task's repo (`~/.context-mode/projects/<key>/context.db`, 1.9 GB for this repo).
  - Snapshots use the SQLite online backup API, so they are consistent and WAL-safe and keep page numbering stable.
  - The snapshot is cut into page-aligned 64 KiB chunks addressed by sha256 and shipped as a delta against the snapshot the worker already holds.
  - Chunks and whole files are hash-verified. The cold transfer happens once per worker.
- **Per-task copy-on-write agent home** on the worker (reflink, else a full copy). It is assembled from the cache, with baselines recorded (mirror commit, per-table row high-water marks) and mounted into the task container next to change 3's generated agent dir.
- **Project identity mapping.** The worker computes the names that hermes and context-mode derive inside the container (hermes project name, context-mode project key). The per-task copy is translated from host names to worker names before start. Merge-back translates back, and worker paths (`cwd`, `worktree`) become host paths. Change 1's worktree layout is not changed.
- **Merge-back (up).** It runs at task stop, at periodic checkpoints (default 10 min), on the force-kill ladder and on worker shutdown.
  - Text memory: entry-level 3-way merge (hermes `§`-delimited entries; lines for other files). The host wins. A conflict keeps the host text and appends the worker version in a marked `worker <id> task <taskId>` section.
  - hermes SQLite: rows above the baseline high-water marks are exported by a sandboxed exporter container as NDJSON, validated, and inserted on the host:
    - `memories` without id, deduped on `(target, project, category, content)`, with hit statistics merged;
    - `sessions` / `messages` with `INSERT OR IGNORE`, so FTS is kept by hermes' own triggers.
  - context-mode: new `events` rows are re-inserted with the worktree rewritten. Derived `sources` / `chunks` are not merged.
  - Unknown stores and schema drift are never merged. They are kept as sidecars and reported.
  - Merges are serialized per store on the host and made idempotent by a merge journal.
- **Session history sync (two-way, all projects).** Gated by a separate per-worker `historyAccess: none | read | read-write` (default `none`) and a host-side project include/exclude filter.
  - Down: a block-hashed manifest of `~/.pi/agent/sessions` (complete lines only) drives an append-delta transfer: only new bytes of grown files, whole files when rewritten; zstd, resumable, hash-verified. Not git. The worker keeps one shared cache (`<workerHome>/sessions-cache/`, LRU-capped, task project pinned).
  - Container: every host session dir is bind-mounted read-only under `~/.pi/agent/sessions`; the worker-cwd dir is a writable per-task dir pre-populated with symlinks to the host-cwd dir's files, so current-cwd lookups find host history. Old sessions keep host paths.
  - Up: new worker sessions are copied into `~/.pi/agent/sessions/<host-encoded-cwd>/` with the header `cwd` translated, provenance in `~/.pi/dashboard/worker-session-provenance.json`, idempotent append on growth, and a `<id>.worker-<taskId>.jsonl` conflict copy instead of any overwrite. The dashboard shows them with a worker badge and task link, deduped with the live remote session by id.
- **Down-only state.** Global context files, `agents/`, `prompts/`, `themes/` and config are read-only to the worker. Worker edits to them are reported, never merged.
- **Config rewrite.** `models.json` / `providers.json` lose literal keys and `!command` values; `$NAME` references are kept. `mcp.json` stdio servers resolve in the container (image runtime, or a change 3 manifest artifact) or are disabled with a reason. Loopback HTTP servers and OAuth-backed servers are disabled with a reason.
- **Secrets.** The secret files (`auth.json`, `mcp-auth.json`, `plugin-credentials.json`) are never copied. Values reach the container only as vault environment bindings, under change 4's vault-over-relay rule (TLS proof, task binding, per-worker `vaultDelivery`). The UI lists the variables the synced config references that have no binding.
- **Trust and safety.**
  - Per-worker `memoryAccess: none | read | read-write`, default `none`. `historyAccess` is a separate level with the same values and default. `read-write` needs an operator confirmation that names the risks.
  - Merged entries go through credential detection and an injection-pattern scan. Hits are quarantined for review.
  - Every merge records provenance (worker id, task id, generation, checkpoint) in a host journal.
  - The last 5 merges per store can be rolled back (mirror commits for text, an undo journal for SQLite).
- **Protocol (additive).** Hello capability `agentHome: 1` with `agentHomeCache` (mirror heads, held snapshot ids). `worker_spawn.agentHome`. `worker_task_status` phase `agent_home`. Frames `worker_agent_home_checkpoint` / `worker_agent_home_checkpoint_ack`. Task-scoped worker-bearer routes under `/api/worker/tasks/:taskId/agent-home/*`. Operator routes under `/api/agent-home/*`, outside the worker-bearer allowlist.
- **UI.** Settings → Workers memory access. An agent-home sync badge on the task card. An "Agent home merges" review panel (provenance, conflicts, quarantine approve/reject, rollback).
- **Model subscriptions.** The host keeps the login and refreshes it. An opted-in worker receives only the short-lived access token, keeps it in memory and adds it to model requests in its relay, so the agent never sees it and long sessions keep working.
- **Feature flag** `worker.agentHome.enabled` (server, default `false`). When it is off, change 3's exclusions apply unchanged.

Non-Goals:
- Redacting or scanning session history. It ships verbatim; the access level and project filter are the controls.
- Rewriting paths inside session entries. Only the header `cwd` is translated; provenance holds the path map.
- Path-identical worker layout (worktree at the host path). Boundary translation was chosen; this stays a possible future option.
- A dashboard "continue locally" action for finished worker sessions (plain `pi --fork` works; the UI action is a follow-up).
- Delivering OAuth refresh tokens or `mcp-auth.json` tokens. Refresh-token rotation on two machines would invalidate the host's tokens.
- Merging worker edits to global instructions, subagent definitions, prompts, themes or config back into the host.
- Merging derived caches: context-mode `sources`/`chunks` content index, the kb index (change 3 D7), `pi-web-access`, `web-search-cache`, `pi-blackhole`.
- Live, bidirectional, sub-minute memory replication between concurrently running tasks. Tasks see the host snapshot taken at their start.
- Legacy context-mode v1 data (`~/.pi/context-mode/`). context-mode 2.x does not read it.
- Upstream changes to pi-hermes-memory or context-mode.
- VM isolation backends (change 1 follow-up).

## Capabilities

### New Capabilities
- `worker-agent-home-sync`: what agent-home state is synced to and from remote-worker tasks, and its direction. It covers the text mirror and SQLite chunk-delta transport, per-task copy-on-write homes and baselines, project-identity mapping, per-store merge-back adapters with idempotency and serialization, config sanitization and rewrite, secret handling via the vault, per-worker memory trust, provenance, quarantine and rollback, two-way pi session history sync (append-delta transport, read-only container view with cwd alias, translated merge-back, provenance, dedupe, separate history trust), budgets, the feature flag, and the boundary with extension provisioning.

### Modified Capabilities
None. The sibling capabilities this change interacts with (`worker-extension-provisioning`, `worker-session-broker`, and the `credential-delivery` delta of change 4) are still in-flight changes, not specs under `openspec/specs/`. The precedence over change 3's exclusions is stated as a requirement of `worker-agent-home-sync`.

## Impact

- Code:
  - Server: new `packages/server/src/worker/agent-home/` with these modules:
    - `agent-home-mirror.ts` (snapshot, sanitize, bundle)
    - `store-snapshot.ts` (online backup, chunk manifest)
    - `merge-engine.ts` (per-store queue, journal, rollback)
    - `adapters/{text,hermes,context-mode,generic}.ts`
    - `config-rewrite.ts`
    - `project-identity.ts`
    - `memory-scan.ts`
    - `agent-home-routes.ts`
    - `history/{history-manifest,history-plan,history-merge,session-provenance}.ts`
  - Server edits: `worker-ws-handler` (frames), `worker-task-store` (baseline fields), `route-tiers.ts`, the worker-bearer allowlist, `session/session-scanner.ts` and `session/session-discovery.ts` (provenance attach, dedupe by session id).
  - Shared: `encodeSessionDir()` / `readSessionHeader()` mirroring pi's rule.
  - Shared: `packages/shared/src/worker-protocol.ts` (additive), new `packages/shared/src/agent-home-manifest.ts`.
  - Worker: `packages/worker/src/agent-home/*` (cache, chunk store, CoW home assembly, identity translation, checkpoint, exporter launch, history cache and session view). The exporter script is image-provided (`/app/worker-agent-home-export.mjs`).
  - Client: Settings → Workers memory access, task card badge, merges panel.
- APIs (all additive):
  - Worker-bearer routes (`operate`): `GET /api/worker/tasks/:taskId/agent-home/bundle`, `GET /api/worker/tasks/:taskId/agent-home/stores/:storeId`, `POST /api/worker/tasks/:taskId/agent-home/checkpoints/:seq/text`, `POST /api/worker/tasks/:taskId/agent-home/checkpoints/:seq/stores/:storeId`, `POST …/agent-home/history/plan`, `GET …/agent-home/history/files`, `POST …/agent-home/checkpoints/:seq/history`.
  - Operator routes: `GET /api/agent-home/merges` (observe); `POST /api/agent-home/merges/:mergeId/rollback`, `POST /api/agent-home/quarantine/:entryId/{approve,reject}` (control); `PUT /api/agent-home/workers/:workerId/policy` (operate).
- State:
  - Host: `~/.pi/dashboard/agent-home.git`, `~/.pi/dashboard/workers/agent-home/` (snapshots, manifests, journal, sidecars, undo).
  - Host history: `~/.pi/dashboard/workers/history/` (index, audit, trash), `~/.pi/dashboard/worker-session-provenance.json`; merged worker sessions are written into `~/.pi/agent/sessions/`.
  - Worker: `<workerHome>/agent-home.git`, `<workerHome>/agent-home/stores/`, `<workerHome>/homes/<taskId>/`, `<workerHome>/sessions-cache/` (up to the full history, capped).
  - Paired-device rows for workers gain optional `memoryAccess` and `historyAccess`.
  - Host memory stores are written by merges (journaled, reversible).
- Dependencies: none new. Uses `node:sqlite` (online backup), `git`, and the change 1 runtime adapter.
- Docs: `docs/architecture.md` (agent-home sync), the docs-site remote-workers page (what syncs, trust levels, session history, review/rollback), through DocScribe.

## Discipline Skills

- **`security-hardening`** — memory carries personal data and is a prompt-injection channel back into every host session. Required:
  - per-worker trust levels, default none;
  - secrets never in the mirror, bundles or chunk packs;
  - untrusted worker SQLite parsed only inside a sandboxed exporter container;
  - schema-validated NDJSON with parameterized inserts;
  - credential and injection scans with quarantine;
  - operator routes unreachable with a worker bearer;
  - provenance and rollback;
  - session history behind its own `historyAccess` (default none), host-side project filter, untrusted worker JSONL validated (header schema, worktree containment, caps), host files never overwritten, audit of what went to which worker; redaction explicitly out of scope.
- **`performance-optimization`** — budgets: warm task-start sync ≤ 3 s when only text changed; SQLite delta ≤ 5 % of DB size for a typical day; one-time cold ship of about 2.5 GB per worker; merge of a typical checkpoint ≤ 2 s without blocking hermes writers beyond its 5 s busy timeout; session history cold ship (4.4 GB) once per worker, warm history sync ≤ 2 s for a typical day (append-delta, no full re-hash).
- **`observability-instrumentation`** — new worker routes, frames and the host merge engine: one `worker.agentHome` log line per sync or merge (bytes, chunks, rows applied, deduped, quarantined, ms, outcome, never content), latency histograms and UI status.
- **`doubt-driven-review`** — irreversible steps:
  - merges write into the operator's long-lived memory stores;
  - new public protocol surface (frames, routes, `agentHome` capability);
  - the mirror and journal formats;
  - the decision to supersede change 3's state exclusions when the flag is on.
