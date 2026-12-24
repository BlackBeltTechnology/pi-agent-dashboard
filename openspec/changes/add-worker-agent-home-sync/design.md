# Design

## Context

See proposal.md (Why). Builds on four siblings, whose names are reused verbatim:
- `add-remote-worker-delegation` (change 1): `/ws/worker`, `worker_hello`/`worker_spawn`/`worker_task_status`, worker-bearer confinement D5, delta bundles D4, container profile D13, task store D10, runtime adapter.
- `add-nested-worker-delegation` (change 2): child tasks on the same or another worker.
- `add-worker-extension-provisioning` (change 3): manifest, per-task generated agent dir D3, state exclusion D6, kb D7.
- `add-worker-session-broker` (change 4): per-task sessions volume D6, kill ladder D8, vault over relay D12, memory non-goal D15.

Facts that shape the approach (read-only research; no secret file was read):

- **pi agent dir** (pi `docs/configuration.md`):
  - pi reads `settings.json`, `mcp.json`, `models.json`, `auth.json`, the context files `AGENTS.override.md`/`AGENTS.md`/`CLAUDE.md`, `SYSTEM.md`, `APPEND_SYSTEM.md`, and the dirs `extensions/`, `skills/`, `prompts/`, `themes/` from `<agent-dir>` (`PI_CODING_AGENT_DIR`).
  - Context files also load from the cwd and every parent directory, without trust.
  - `mcp.json` (pi `docs/mcp.md`) supports `${VAR}` and `!command` in `env`/`headers`. Stdio `command` is a single executable. OAuth servers keep tokens outside `mcp.json`.
  - `models.json` (pi `docs/models.md`) takes `apiKey` and headers with `$NAME` interpolation.
- **Host agent dir** (listing only):
  - Present: `AGENTS.md`, `agents/` (9 subagent `.md` defs, the path form the subagents plugin expects: `~/.pi/agent/agents/<name>.md`, `packages/subagents-plugin/src/subagent-types.ts`), `models.json` (+ `models.json.d/`), `providers.json`, `mcp.json`, `hermes-memory-config.json`.
  - Many backups: `settings.json.bak*`, `models.json.bak-*`, `providers.json.old`, `*.corrupt-*`.
  - No `prompts/` or `themes/` on this host. Other entries: `trust.json`, `sim/`, `tools/`, `tmp/`.
- **pi-hermes-memory 0.11.0** (`~/.pi/agent/npm/node_modules/pi-hermes-memory/src`):
  - Root = `PI_CODING_AGENT_DIR` or `~/.pi/agent` (`paths.ts` `resolveAgentRoot`).
  - Project name (`project.ts` `detectProject`/`resolveProjectName`) = basename of the git repo root. A linked worktree resolves through `commondir`, and the root is the dirname only when the common dir's basename is `.git`. An existing `projects-memory/<cwd-basename>/` wins as a migration bridge.
  - On a change 1 worker the worktree's common dir is `<workerHome>/cache/<repoKey>.git`, so hermes derives the project name `<repoKey>.git`.
  - **Markdown is authoritative.** The SQLite `memories` table is a "search mirror" reconciled from Markdown (`handlers/sync-markdown-memories.ts`, `extension_metadata` keys `mdsync:v1:[target,project]` with a sha256).
  - Entries are delimited by `\n§\n` (`constants.ts` `ENTRY_DELIMITER`).
  - Markdown writes take a lease from `.pi-hermes-locks.sqlite` keyed `mutation:<canonical path>` (`store/markdown-mutation-lock.ts`, `atomic-lock-coordinator.ts`; wait 5 s, stale 300 s).
  - DB: WAL, `busy_timeout` 5000 (`store/db.ts`), `user_version` 0. Schema per the contract plus index `idx_memories_scope_content(target, project, category, content)`, and FTS kept by triggers `memories_ai/ad/au`, `messages_ai/ad/au`.
  - Write-time scanner `store/content-scanner.ts` (injection/exfiltration and secret patterns).
  - Sizes: `sessions.db` 436 MB (110 712 pages × 4096 B) plus WAL, `failures.md` 3.5 MB, `projects-memory/` 164 MB.
- **context-mode 2.2.4** (`~/.pi/agent/npm/node_modules/context-mode/pi/index.js`):
  - The data root is `CONTEXT_MODE_DATA_DIR` or `~/.context-mode` (`resolveConfigDir`).
  - One DB per project: `projects/<projectKey>/context.db`, `projectKey = sha256(realpath(git common dir)).slice(0,16)` (`resolveProject`). `SCHEMA_VERSION = 7` in `user_version`, WAL.
  - Tables: `events` (`seq` AUTOINCREMENT, `session_id`, `worktree`, …, unique cost index on `(session_id, turn)`), `sources` (AUTOINCREMENT), FTS5 `chunks*`, `line_units`, `meta`.
  - On this host: 30 project DBs, 2.5 GB total. This repo's key `b9d49a6f11b28f0a` holds 1.9 GB and 94 k events.
  - **`~/.pi/context-mode/` (102 MB) is the legacy v1 dir.** 2.x only reports it ("old context-mode data dir … keep aside").
- **pi session history** (pi `docs/session-format.md`, `docs/sessions.md`, `dist/core/session-manager.js`):
  - Files live at `~/.pi/agent/sessions/--<path>--/<timestamp>_<session-id>.jsonl`. `<path>` = cwd with the leading separator removed and `/`, `\`, `:` replaced by `-` (`session-manager.js` line 296). The encoding is lossy (a `-` in a dir name is ambiguous), so the cwd must come from the header, never from decoding the dir name.
  - First line is the header `{"type":"session","version":3,"id","timestamp","cwd"}`. Entries are appended line by line; a session never changes its recorded cwd. Old v1/v2 files are migrated (rewritten) on load.
  - A `custom` entry type exists (`customType`, `data`; not in LLM context), but it is a tree entry with `id`/`parentId` and becomes the new leaf when appended.
  - `--session`/`--resume` run in the session's recorded cwd; a missing cwd makes non-interactive modes exit with an error. `--fork` copies a session into the current cwd as a new session.
  - pi's own listing reads per-dir `readdir` names ending in `.jsonl` and accepts symlinked dirs (`isDirectory() || isSymbolicLink()`), so symlinked session files are listed.
  - Host: 4.4 GB in 438 dirs; this repo 1.3 GB / 2 023 files, plus one dir per `.worktrees/*` checkout. Consumers: skills such as `session-log-analyzer`, `distill-session-knowledge`, `faq-mine`, and ad-hoc scripts that read `~/.pi/agent/sessions`. (hermes `session_search` reads `sessions.db`, which D3 already ships.)
  - Change 4 D6 mounts `<workerHome>/sessions/<taskId>` as the container's `~/.pi/agent/sessions`; it is the worker-side resume source.
- **Dashboard code:**
  - `session-scanner.ts` `scanAllSessions()` walks `~/.pi/agent/sessions/*/*.jsonl`, takes the session id from the file name, and reads or writes a `.meta.json` sidecar. `session-discovery.ts` `discoverSessionsForCwd()` reads the headers of one encoded dir. Neither knows about workers.
  - `packages/hermes-memory-plugin` edits only `hermes-memory-config.json` (settings UI). It does not touch stores.
  - `packages/server/src/vault/` delivers env bindings only (`vault-delivery-hub.ts`, `vault-bindings.ts`). Non-destructive import from local files exists (`vault-import.ts`).

## Goals / Non-Goals

**Goals:**
- A `read-write` worker task sees the same memory, instructions, subagents and model/MCP config as a local session of the same repo, and its learning reaches the host.
- Host memory can never be corrupted by a worker: merges are additive, scanned, attributable, idempotent and reversible.
- Near-zero cost on warm spawns. Large stores cross the network about once per worker.
- A worker task with history access can read the operator's pi session history of all projects, including the current repo's history under its own cwd, and a `read-write` worker's sessions come back into the host history with provenance.

**Non-Goals (design-level):**
- No redaction or content scanning of session history. It is shipped verbatim, gated only by the trust level and the project filter.
- No rewriting of paths inside session entries (tool calls, results, messages); only the header is translated.
- No generic "sync any SQLite" engine. Each store merges only through a format-aware adapter. Anything else is a sidecar.
- No change to hermes or context-mode, to change 1's worktree layout, or to change 3's settings generation.
- No memory propagation between concurrently running tasks.

## Architecture

### Down: host → worker → container

```mermaid
flowchart TD
    subgraph Host["Dashboard host"]
        AH[("~/.pi/agent + ~/.context-mode")]
        SAN["sanitize + scope filter (D1, D9, D10)"]
        MIR[("~/.pi/dashboard/agent-home.git")]
        SNAP["online backup → chunk manifest (D3)"]
        SS[("workers/agent-home/snapshots")]
        API["GET …/agent-home/bundle · GET …/agent-home/stores/:storeId"]
    end
    subgraph Worker["Worker machine"]
        WM[("<workerHome>/agent-home.git")]
        WS[("<workerHome>/agent-home/stores/<storeId>/<snapshotId>.db")]
        CoW["CoW task home + identity translation (D4, D6)"]
        HOME[("<workerHome>/homes/<taskId>")]
        C["task container: pi + hermes + context-mode"]
    end
    AH --> SAN --> MIR
    AH --> SNAP --> SS
    MIR --> API
    SS --> API
    API -->|"delta bundle ^advertised heads"| WM
    API -->|"missing chunks only, sha256-verified"| WS
    WM --> CoW
    WS --> CoW
    CoW --> HOME -->|"bind mounts (D5)"| C
```

### Up: container → worker → host

```mermaid
flowchart TD
    C["task container writes memory"] --> HOME[("<workerHome>/homes/<taskId>")]
    HOME --> T["text: commit on baseline → bundle ^baseline"]
    HOME --> X["exporter container (--network none): rows > HWM → NDJSON (D7)"]
    T -->|"POST …/checkpoints/:seq/text"| S["server: verify + fetch → refs/agent-home/worker/<taskId>"]
    X -->|"POST …/checkpoints/:seq/stores/:storeId"| V["server: schema-validate NDJSON"]
    S --> Q["per-store merge queue (D12)"]
    V --> Q
    Q --> AD["adapters: text · hermes · context-mode · generic (D8)"]
    AD --> SC["credential + injection scan (D14)"]
    SC -->|clean| W[("host stores + journal + undo")]
    SC -->|hit| QU[("quarantine")]
```

### Merge-back sequence (one checkpoint)

```mermaid
sequenceDiagram
    participant W as Worker
    participant E as Exporter container
    participant S as Server
    participant M as Merge engine
    participant H as Host stores
    W->>W: commit task home text on baseline → bundle
    W->>E: run (ro task home, rw -shm, no network)
    E-->>W: NDJSON rows > max(HWM, ackedHWM), schema fingerprint
    W->>S: POST …/checkpoints/seq/text (bundle)
    W->>S: POST …/checkpoints/seq/stores/hermes (ndjson)
    W->>S: worker_agent_home_checkpoint {taskId, generation, seq, parts, final}
    S->>S: verify bundle, validate NDJSON, check access level = read-write
    S->>M: enqueue (store serial queue)
    M->>M: journal lookup (taskId, gen, seq, key) → skip applied
    M->>H: text: hermes lock lease → 3-way entry merge → atomic rename
    M->>H: sqlite: BEGIN IMMEDIATE (busy wait) ≤500 rows/txn, INSERT … dedupe
    M->>M: write journal + undo records, provenance
    S-->>W: worker_agent_home_checkpoint_ack {seq, ackedHWM, outcome}
    S-->>S: worker.agentHome log line + UI update
```

### Session history: down, container view, merge-back (D18–D23)

```mermaid
flowchart TD
    subgraph Host["Dashboard host"]
        HS[("~/.pi/agent/sessions (all projects)")]
        MAN["manifest: relPath, size to last newline, mtime, 1 MiB block hashes (D19)"]
        PROV[("~/.pi/dashboard/worker-session-provenance.json")]
        MB["history merge: header cwd rewrite, append, conflict copy (D21)"]
    end
    subgraph Worker["Worker machine"]
        CACHE[("<workerHome>/sessions-cache/view (shared, 0444)")]
        TASK[("<workerHome>/sessions/<taskId> (change 4 D6)")]
        C["task container ~/.pi/agent/sessions"]
    end
    HS --> MAN -->|"append ranges or whole files, zstd, resumable"| CACHE
    CACHE -->|"one ro bind per host dir (D20)"| C
    TASK -->|"rw root + alias dir of file symlinks"| C
    C -->|"new sessions"| TASK
    TASK -->|"regular *.jsonl only, new bytes"| MB
    MB --> HS
    MB --> PROV
```

### Per-store adapter selection

```mermaid
flowchart TD
    P["changed path or store in checkpoint"] --> A{"access level"}
    A -->|"none / read"| SKIP["skip: merge_skipped_read_only"]
    A -->|read-write| D{"scope class"}
    D -->|"down-only (instructions, agents, prompts, themes, config)"| R["report down_only_changed"]
    D -->|"hermes markdown / projects-memory / skills"| TX["text adapter: entry or line 3-way"]
    D -->|"hermes sessions.db"| F1{"fingerprint host = baseline = export ∈ supported?"}
    D -->|"context-mode project db"| F2{"fingerprint match ∧ user_version = 7?"}
    D -->|"unknown path"| G["generic: list path/size/hash → sidecar ≤ 16 MiB"]
    F1 -->|yes| HM["hermes adapter: memories dedupe + stats, sessions/messages INSERT OR IGNORE"]
    F1 -->|no| SD["sidecar + schema_drift"]
    F2 -->|yes| CM["context-mode adapter: events re-insert, worktree rewrite"]
    F2 -->|no| SD
    TX --> SCAN["scan → apply or quarantine"]
    HM --> SCAN
    CM --> SCAN
```

## Decisions

### D1 Scope and direction: memory two-way, everything else down-only (durable)
- Context: the user wants two-way memory and wants instructions, subagents, prompts, themes and config synced. A worker runs a YOLO agent over untrusted repo content. Anything merged back is read by every later host session.
- Choice:
  - Two-way: hermes Markdown memory, hermes `skills/`, `projects-memory/<p>/` (Markdown and skills), hermes `sessions.db`, and the task repo's context-mode project DB.
  - Down-only: context files, ancestor context files, `agents/`, `prompts/`, `themes/` and sanitized config. Worker changes to them are reported as `down_only_changed` and never applied.
  - Ancestor context files of the host cwd outside the repo (e.g. `/Users/robson/Project/AGENTS.md`) have no counterpart on the worker's path. They are folded into the container's `<agent-dir>/AGENTS.md` after the agent-dir file, outermost first, each under a `<!-- host: <path> -->` marker.
  - Session history (`sessions/`) is never part of the text mirror or its bundles. It has its own transport and trust level (D18–D23).
  - Fixed exclusions: credential files, backups (`*.bak*`, `*.old`, `*.corrupt-*`, `settings*.json` other than generated), `npm/ git/ bin/ cache/ tmp/ extensions/ skills/`, `trust.json`, and any unlisted state root.
- Rejected:
  - Two-way for everything: a hijacked agent could rewrite `AGENTS.md` or a subagent definition, which becomes a persistent instruction for every host session.
  - Syncing the whole agent dir: secrets, darwin binaries and change 3's territory (change 3 D1 rejected (a) for the same reasons).

### D2 Text transport = host mirror repo + delta bundles (durable)
- Choice:
  - `~/.pi/dashboard/agent-home.git` is a bare repo. The tree is built directly from the filtered walk (`git hash-object -w` + `git mktree`), never through a work tree or index over `~/.pi/agent`, so an unlisted file can never be staged by accident.
  - Fixed top-level layout: `context/`, `agents/`, `prompts/`, `themes/`, `config/`, `hermes/`, `projects-memory/`.
  - `commit-tree` happens only when the tree sha changes; `refs/heads/main`.
  - A worker task gets `git bundle create main ^<advertised heads that pass cat-file -e>`. The worker fetches into `<workerHome>/agent-home.git` the same way as change 1 D4 (no `clone <bundle>`).
  - Up: the worker commits the task's text tree on the baseline commit as `refs/agent-home/tasks/<taskId>/<gen>`, and sends `bundle ^<baseline>`. The server verifies it, fetches to `refs/agent-home/worker/<taskId>/<gen>`, checks ancestry, and rejects paths outside the two-way scope.
  - Size caps: 32 MiB per text bundle, 1 MiB per file.
- Why: it reuses change 1's verified mechanism and delta economics (S1: 4.1 MB vs 276 MB). The baseline commit gives the merge base for free. History is the text rollback store.
- Rejected: rsync or tar (no delta, no merge base); content-addressed tar artifacts like change 3 D2 (no merge base).

### D3 SQLite transport = online backup + page-aligned 64 KiB chunks (durable)
- Context: the stores total about 2.3 GB for this repo and are written continuously (WAL).
- Choice:
  - Snapshot with the SQLite online backup API: `node:sqlite` `backup()`, behind a capability probe. Fallback: the `sqlite3` CLI `.backup`. It is transactionally consistent, includes committed WAL frames, and preserves page numbers.
  - Chunks = 16 pages (64 KiB at 4096 B pages), sha256-addressed, plus the whole-file sha256 → `manifest {storeId, snapshotId, pageSize, chunks[], fileSha, schemaFingerprint, hwm}`.
  - The server keeps the last 3 manifests per store. The worker advertises `{storeId: snapshotId}` in `agentHomeCache`. The server streams the new manifest plus the missing chunks, and falls back to a full ship when the worker's snapshot is unknown.
  - Worker cache: the last 2 assembled snapshots per store, plus a chunk dir garbage-collected by LRU (default 10 GB).
  - Snapshot reuse: a snapshot is re-cut only when the store's `(db, -wal)` size and mtime changed and the newest snapshot is older than `snapshotMaxAge` (15 min). Spawns ship the newest snapshot. Staleness is safe, because merge-back is keyed by baseline HWM, not by time.
- Why page-aligned, not CDC: SQLite mutates whole pages in place, so a page-aligned split yields exactly the changed pages. Content-defined chunking costs more CPU and gains nothing on page-structured files.
- Rejected:
  - `VACUUM INTO`: it renumbers pages, which destroys chunk reuse.
  - Raw file copy: torn across WAL.
  - Shipping logical row deltas down: the worker would need an initial copy anyway, and FTS shadow tables would have to be rebuilt.

### D4 Per-task copy-on-write home + baseline (one line)
`<workerHome>/homes/<taskId>/` is assembled from the caches: `cp --reflink=always` (Linux btrfs/xfs) or `clonefile` (`cp -c`, macOS APFS), falling back to a full copy (the copy time is reported). The text tree is checked out from the mirror commit. The baseline written to `homes/<taskId>/.baseline.json` and to the server task store is `{mirrorCommit, stores: {storeId: {snapshotId, fingerprint, hwm: {table: maxRowid}}}, generation}`.

### D5 Container mount layout (one line)
After change 3 generates the per-task agent dir, the worker adds `AGENTS.md` (with ancestors folded in), `SYSTEM.md`/`APPEND_SYSTEM.md`, `agents/`, `prompts/`, `themes/`, `models.json(.d)`, `providers.json`, `mcp.json` and `hermes-memory-config.json` from the task home. It never writes `settings.json` or a change-3-mounted path; a collision means change 3 wins and is reported. It bind-mounts `homes/<taskId>/pi-hermes-memory` and `homes/<taskId>/projects-memory` read-write under `/home/pi/.pi/agent/`, and `homes/<taskId>/context-mode` at `/home/pi/.context-mode` with `CONTEXT_MODE_DATA_DIR=/home/pi/.context-mode`. Change 3's legacy `~/.pi/context-mode` mount stays as it is.

### D6 Project identity = boundary translation, worktree layout unchanged (durable)
- Context: on the worker, hermes derives `<repoKey>.git` (the bare cache common dir), and context-mode derives `sha256(realpath(<workerHome>/cache/<repoKey>.git))`. The contract suggested a `tasks/<taskId>/<repoName>` worktree path. That would change change 1's layout and change 4's path-identical resume D6. It would also not fix context-mode, which keys on the common dir rather than the worktree.
- Choice:
  - Host side: `project-identity.ts` computes the host hermes name for the spawn cwd with hermes' documented rule (repo-root basename, with the `projects-memory/<cwd-basename>` bridge) and the host context-mode key (sha256 of the host common-dir realpath). Both travel in `worker_spawn.agentHome.identity`.
  - Worker side: it computes the worker values by the same rules against the container-visible paths. These paths are identical to worker paths (change 4 D6).
  - Down translation, in the task copy only (trusted bytes, before start):
    - rename `projects-memory/<host>` to `<worker>`;
    - `UPDATE memories SET project=:w WHERE project=:h` and the same on `sessions` (both indexed; milliseconds);
    - place the context-mode DB at `projects/<workerKey>/context.db`.
  - Up translation, in the adapters: `project`, `cwd` (worker worktree prefix → host cwd) and context-mode `worktree` are mapped back.
  - Both rules are version-gated per adapter. A golden test runs the installed hermes and context-mode derivation against fixture layouts, so drift fails CI instead of silently stranding memory.
- Rejected:
  - A changed worktree layout: it breaks siblings and does not fix context-mode.
  - An env override: hermes has none (only `PI_CODING_AGENT_DIR`).
  - Patching upstream: excluded by the contract.

### D7 Worker-side SQLite is parsed only in a sandboxed exporter (durable)
- Context: after start, the task's DB files are agent-controlled. Opening them with SQLite on the worker host or the server exposes a large parser surface: crafted files, views shadowing tables, malicious `sqlite_master`.
- Choice:
  - The image ships `/app/worker-agent-home-export.mjs`. The worker runs it as a one-shot container: task image, `--network none`, non-root, change 1 D13 limits, the task home mounted read-write but opened `SQLITE_OPEN_READONLY` (WAL readers need `-shm`), defensive mode on.
  - It reads only adapter-known tables by explicit column list, emits rows with `rowid` above `max(baseline HWM, ackedHWM)`, the stats columns of memories rows at or below the HWM whose `last_hit_at` is after the baseline, and the store's schema fingerprint.
  - The server validates every line against a strict per-table schema (types, ≤ 64 KiB per text field, ≤ 200 k rows and ≤ 256 MiB per export) and inserts through prepared statements only.
  - The same exporter runs at checkpoints while the task runs (WAL allows concurrent readers) and after stop.
- Rejected: copying worker DB files to the host for merge (multi-GB, and it parses untrusted files outside a sandbox); exporting with the worker daemon's own SQLite (the same surface on the worker host).

### D8 Per-store adapters (durable)
- **text** (`projects-memory/**`, `hermes/{MEMORY,USER,failures}.md`, `hermes/skills/**`):
  - hermes `§` files merge entry-wise with set semantics:
    - worker-added entries are appended;
    - a worker deletion applies only when the host entry equals the baseline entry;
    - an entry edited on both sides is a conflict: keep the host entry and append the worker entry under `<!-- worker <workerId> task <taskId> -->`.
  - Other files use `git merge-file -p --diff3` with the same host-wins rule. A conflict keeps the host text and appends the worker hunk in the same marked section.
  - New files are added. A file deleted by the worker is kept on the host and reported.
  - Writes take the hermes mutation lease (D11) and use a temp file + rename.
- **hermes** (`sessions.db`, fingerprint-gated):
  - `memories` rows above the HWM are `INSERT … SELECT … WHERE NOT EXISTS` on `(target, project, category, content)`, which uses `idx_memories_scope_content`, with no id.
  - Matches get `hit_count += worker delta since baseline` and `last_referenced`/`last_hit_at = max`.
  - `sessions`/`messages` use `INSERT OR IGNORE`, so FTS follows through the existing triggers.
  - Not merged: `extension_metadata` (host `mdsync` keys stay host-owned), `session_files` (worker paths have no host file; host backfill must not chase them).
  - Markdown stays authoritative: the text adapter merges first, and hermes' own `mdsync` reconcile on the host converges the mirror. The row insert only pre-warms search. It is idempotent with the reconcile because both dedupe on the same content key.
  - Deviation from the contract ("re-insert memories rows") with evidence: inserting rows without their Markdown would be removed by hermes' reconcile (`BackfillCounters.removed`).
- **context-mode** (`context.db`, `user_version = 7` and fingerprint): `events` with `seq` above the HWM are re-inserted without `seq`, with `worktree` rewritten and `INSERT OR IGNORE` against the unique cost index. `sources`, `chunks*`, `line_units` and `meta` are not merged. They are a re-indexable content cache: their FTS shadow tables and AUTOINCREMENT ids would need remapping, for data context-mode rebuilds on demand. Only the task repo's DB is shipped. The other 29 project DBs are keyed to other repos, which the container never resolves. "Ship everything" applies to the store the task can read.
- **generic**: files created in the task home outside known stores are listed (path, size, sha256). Content of 16 MiB or less goes to `~/.pi/dashboard/workers/agent-home/sidecars/<taskId>/`. Nothing is merged.
- Fingerprint = sha256 over the normalized `sqlite_master.sql` of the adapter's tables plus `user_version`. Each adapter lists its supported fingerprints. A mismatch on any of host, baseline or export means `schema_drift` and a sidecar. Change 3 pins the container's extension versions to the host's installed versions, so drift arises only from a host upgrade during a task.

### D9 Config sanitize + rewrite on the host (one line)
`config-rewrite.ts` produces `config/*` in the mirror:
- Literal `apiKey`, header values, `env` values and `!command` values are dropped from `models.json`, `models.json.d/*` and `providers.json`. `$NAME`/`${NAME}` references are kept and collected as `requiredEnv`.
- `mcp.json` stdio servers:
  - `npx`/`node`/`npm` commands and image-present binaries are kept;
  - commands under a change 3 manifest artifact are rewritten to its container path;
  - everything else gets `enabled:false`, `mcp_command_unavailable`.
- Loopback URLs get `mcp_host_loopback`. Servers with `oauth` or a token in `mcp-auth.json` (checked by server name only, never by reading the file) get `mcp_oauth_not_delivered`.
- `hermes-memory-config.json` passes credential detection. Host home paths are rewritten to `/home/pi`.
- Change 3's credential detection is reused unchanged.

### D10 Secrets = vault env bindings only (durable)
- Context: the user asked for brokered secrets (`auth.json`, `mcp-auth.json`, `plugin-credentials.json`) via the vault, opt-in per worker. The vault hub delivers env bindings, not files. Change 4 D12 already decided delivery over the worker relay (TLS proof on the worker hop, task binding, per-worker `vaultDelivery`).
- Choice:
  - Reuse change 4 D12 unchanged. Agent-home sync contributes `requiredEnv` (from D9) to the task card and Settings → Workers, as "bound / unbound for this worker". The remedy links to the existing vault import (`vault-import.ts`) and binding UI.
  - No credential file is ever read for sync or synthesized in the container.
  - API keys stored in `auth.json` reach the container only after the operator imports them into the vault as bindings.
  - Refresh tokens and MCP OAuth tokens are never delivered: a worker refresh would rotate the token and log the host out. Model subscriptions work through D24 without entering the container.
  - `plugin-credentials.json` is server-side plugin state that bridges never need, so it is never delivered.
- Rejected:
  - Shipping the files as 0600 mounts: the YOLO agent can read and exfiltrate them, and there is no revocation.
  - A new file-delivery channel in the vault: duplicates change 4 for no capability gain.

### D11 Host write discipline (one line)
Text writes acquire hermes' lease in `.pi-hermes-locks.sqlite` (`mutation:<canonical path>`, the same key, wait ≤ 5 s). The adapter only proceeds when the lock DB's schema fingerprint is one it supports. Otherwise it defers with `merge_pending` and re-checks every 60 s for 24 h before going to a sidecar. SQLite merges open the host DB with `busy_timeout = 5000`, use `BEGIN IMMEDIATE`, ≤ 500 rows per transaction and a yield between transactions, so hermes writers wait at most one batch. `SQLITE_BUSY` after the timeout defers the checkpoint (`merge_pending`, exponential retry ≤ 5 min). The merge never deletes WAL, never checkpoints with TRUNCATE and never changes `journal_mode`.

### D12 Serialization + idempotency (one line)
There is one in-process FIFO per host store (`text:<path-root>`, `hermes`, `context-mode:<key>`). The journal `~/.pi/dashboard/workers/agent-home/journal/<store>.jsonl` (append-only, fsync per merge) records `{mergeId, taskId, generation, seq, workerKeys[] → hostKeys[], statsDeltas[], textBefore/After commit}`. A checkpoint whose `(taskId, generation, seq)` is already journaled is acked with zero work.

Idempotency inside a checkpoint never depends on the journal, because the host store and a journal file cannot commit atomically together (SQLite WAL is not atomic across ATTACHed DBs, and the third-party schema must not gain a table). Instead every adapter insert is naturally idempotent:
- memories: content key;
- sessions/messages: TEXT primary key;
- context-mode events: `NOT EXISTS` on `(session_id, kind, created_at, tool, key)`;
- text: an entry already present is not re-added.

The journal is appended after commit. A crash in between leaves the rows applied but unjournaled. The replay then applies nothing new and marks that merge `journal_incomplete`, which limits its rollback to the rows it can still attribute.

### D13 Trust levels (durable)
- Context: `USER.md` holds personal data, and merged memory is a prompt-injection path into every host session.
- Choice:
  - `memoryAccess: none | read | read-write` is an optional field on the worker's paired-device row (the same place as change 4's `vaultDelivery`; older servers ignore it). Default `none`.
  - `read-write` is set via `PUT /api/agent-home/workers/:workerId/policy` (tier `operate`) with a confirm naming the risks.
  - Operator routes live under `/api/agent-home/*`, outside change 1 D5's worker-bearer allowlist, and additionally refuse `kind: "worker"` principals. A stolen worker bearer cannot raise its own level or approve its own quarantine.
  - Nested children (change 2) use the level of the worker they run on, and their baseline is that worker's cached host snapshot, not the parent's live home. Siblings therefore stay consistent with the host, and an unmerged parent state cannot leak sideways.
- Rejected: per-project levels (they multiply the confirm surface; projects can still be excluded through `worker.agentHome.excludeProjects`); default `read` (personal data would leave the host without a decision).

### D14 Scan, quarantine, provenance, rollback (durable)
- Choice:
  - Every merged text entry and memory row passes the dashboard credential detection plus `memory-scan.ts`. That scan is an injection and exfiltration pattern list covering the same categories as hermes' `content-scanner.ts` (instruction override, role hijack, deception, curl/wget exfiltration of secrets, secret-file reads, ssh) plus invisible-unicode detection. It is owned by the dashboard, not imported from hermes.
  - A hit goes to quarantine (`workers/agent-home/quarantine/`) with provenance. Approve applies it through the normal adapter path; reject drops it.
  - Provenance lives in the journal (worker, task, generation, seq, time). It is not inline in memory files, so model-visible text is not polluted.
  - Rollback keeps the last 5 merges per store:
    - SQLite: delete the journaled `hostKeys` that the merge inserted, and subtract or restore the `statsDeltas`.
    - Text: re-apply the pre-merge content per entry when the file's current entry still equals the merged result. Otherwise report `rollback_conflict`.
  - Older journal entries stay as audit but are not reversible.
- Rejected:
  - Full pre-merge copies of the stores (N=5 × 436 MB + 1.9 GB) as the contract suggested: the undo journal gives the same reversibility at row cost.
  - Inline provenance markers in memory text.

### D15 Checkpoint cadence (one line)
Every `worker.agentHome.checkpointInterval` (default 10 min), on `worker_stop`, inside change 4 D8's kill ladder (after SIGTERM, before `docker stop`, bounded at 20 s), and on daemon SIGTERM. A final checkpoint carries `final: true`. The worker keeps `homes/<taskId>` until the final checkpoint is acked or the change 4 retention elapses. Unacked checkpoints are re-sent after hello reconcile (change 1 D10).

### D16 Protocol and routes (one line)
These are additive, with `v` per change 1 D1:
- Hello: `capabilities.agentHome: 1` and `agentHomeCache {mirrorHeads ≤ 16, stores {storeId: snapshotId}}`.
- `worker_spawn.agentHome {mirrorCommit, stores[{storeId, snapshotId, manifestSha}], identity, accessLevel, requiredEnv}`.
- `worker_task_status` phase `agent_home` with `stores[{storeId, state, bytes, ms}]`.
- `worker_agent_home_checkpoint {taskId, generation, seq, parts[], final}` / `_ack {seq, ackedHwm, outcome, quarantined, conflicts}`.
- Worker routes at `operate`, owner-task-only (404 otherwise), listed in `route-tiers.ts` and change 1's D5 allowlist: `GET …/agent-home/bundle`, `GET …/agent-home/stores/:storeId?have=`, `POST …/agent-home/checkpoints/:seq/text`, `POST …/agent-home/checkpoints/:seq/stores/:storeId`.
- History (D18–D21): hello `capabilities.sessionHistory: 1` with `historyCache {manifestId | null}`; `worker_spawn.agentHome.history {access, manifestId, hostCwd, aliasDir}`; checkpoint part `history`. Routes (same rules): `POST …/agent-home/history/plan` (body: worker file states only when its `manifestId` is unknown; reply: per-file `skip | append from | whole`), `GET …/agent-home/history/files?plan=<planId>&cursor=` (zstd stream of ranges, resumable by cursor), `POST …/agent-home/checkpoints/:seq/history`.

### D17 Feature flag (one line)
`worker.agentHome.enabled` (default `false`) is checked when building `worker_spawn` and on every agent-home route (`agent_home_disabled`). When it is false, change 3 D6 applies verbatim. When it is true, D1's scope supersedes D6's state-root and config exclusions, only for workers whose level allows and only for the paths D1 lists. Also: `worker.agentHome.required` (default `false`), `snapshotMaxAge`, `checkpointInterval`, `excludeProjects`. History adds `worker.agentHome.history.enabled` (default `false`, needs the parent flag), `history.includeProjects` / `history.excludeProjects` (globs over the header cwd) and worker-side `history.cacheCap` (default 20 GB).

### D18 History scope, direction and trust (durable)
- Context: session history is used as input for tasks (skills and scripts that mine `~/.pi/agent/sessions`). It holds prompts, tool output, file content and possibly pasted secrets.
- Choice:
  - Scope: all project dirs under `~/.pi/agent/sessions`, minus the project filter (D17 globs, matched against each file's header cwd; files with an unreadable header are skipped and counted).
  - Direction: two-way. Down = the whole filtered history into a shared worker cache. Up = sessions the worker created, into the host history with provenance.
  - Trust: a separate per-worker `historyAccess: none | read | read-write` on the paired-device row, default `none`, independent of `memoryAccess`. `read` ships history down only; `read-write` also merges back. Raising it goes through the D13 policy route with its own confirm that names the risks (all prompts and outputs of all projects leave the host; merged worker sessions become input for host tools).
  - Redaction is a non-goal. History is shipped verbatim; the filter and the level are the only controls.
  - Audit: every down-sync records `{workerId, taskId, manifestId, dirs, files, bytes}` in `~/.pi/dashboard/workers/history/audit.jsonl`; every merge-back lands in the provenance index (D21).
- Rejected:
  - Reusing `memoryAccess`: history is broader and more sensitive than curated memory; an operator may want memory without history.
  - Only the task's project: the user decided on all projects; cross-project history tools are a stated use.
  - Content scanning or redaction: multi-GB, high false-negative rate, and a false sense of safety.

### D19 History transport = block-hashed manifest + append-delta, not git (durable)
- Context: 4.4 GB of append-only JSONL, some files growing while sessions run. Git would store every grown file as a new blob (no append economics) and duplicate the whole history in a mirror repo.
- Choice:
  - Host index `~/.pi/dashboard/workers/history/index.json`: per file `{relPath, size, mtimeMs, blocks[]}`. `size` is the offset after the last `\n` (complete lines only; a partial tail line is held back until it is complete). `blocks` are sha256 of 1 MiB blocks of `[0, size)`, the last one partial. `fileHash` = sha256 over the block list; any prefix length can be compared through the block list plus one partial-block hash.
  - Refresh: stat all files (about 15 k, ~100 ms). Unchanged `(size, mtime)` → reuse. Grown → re-hash only the old last block and the new bytes, after re-checking the first block (header). Shrunk, same size with a new mtime, or a first-block mismatch → full re-hash (rewrite: pi migration, manual edit). A rate-limited background sweep re-verifies all files once a day. A new `manifestId` is minted only when the index changed; the server keeps the last 3.
  - Plan: the worker advertises its `manifestId`. Known → the server diffs the two manifests. Unknown → the worker posts `{relPath, size, blocks[]}` per file. Per file: equal → `skip`; worker blocks are a prefix of host blocks (the partial block compared by reading at most 1 MiB on the host) → `append from <size>`; otherwise → `whole`. Host files gone → `delete` from the cache.
  - Stream: zstd (`node:zlib` zstd when present, else gzip, probed once), framed per file range with its expected block hashes. Resumable: the worker writes into `<file>.partial`, the cursor names the next range, and a re-request continues from the partial length.
  - Verify: the worker re-hashes each completed range against the manifest blocks; a mismatch refetches that file whole once, then drops it (`history_verify_failed`). Cache files are written temp + rename (whole) or appended in place (append), and kept mode `0444`.
  - Budgets: cold = the filtered 4.4 GB once per worker (zstd on JSONL is expected around 5–8×). Warm = only new and appended bytes; ≤ 2 s on LAN for a typical day.
- Rejected:
  - Git mirror (the D2 mechanism): no append-delta, doubles host disk, and history is not mergeable text.
  - rsync: an extra dependency on both ends, and no task-scoped auth through the worker bearer.
  - Reading the whole history on every sync to hash it: 4.4 GB of I/O per spawn breaks the warm budget.

### D20 Worker cache and container view (durable)
- Cache: `<workerHome>/sessions-cache/view/<hostEncodedDir>/<file>.jsonl`, shared by all tasks of the worker, never written by a container. Cap `history.cacheCap`: when a sync would exceed it, the task's own host dir is pinned, other dirs are kept by most-recent use (LRU by dir), and dirs that do not fit are left out and reported `history_truncated`.
- Container layout (extends change 4 D6, does not replace it):
  - The writable root stays `<workerHome>/sessions/<taskId>` mounted at `/home/pi/.pi/agent/sessions`. pi can still create a session dir for any cwd, and change 4 resume (`pi --session <file>`) is unchanged.
  - Each cached host dir is bind-mounted read-only at `/home/pi/.pi/agent/sessions/<hostEncodedDir>` (one mount per dir; 438 today). Host history therefore appears as real dirs and regular files, so `find`, `rg`, `os.walk` and pi's listing see each host file exactly once.
  - Above `history.maxMounts` (default 1024) the least recent dirs are exposed instead as dir symlinks into one read-only mount of the whole cache at `/home/pi/.pi/agent/.sessions-host` (reported `history_symlinked_dirs`; tools must follow links for those dirs).
  - Alias: the dir for the worker cwd (`<workerEncodedDir>`, pi's encoding of the worker worktree path) is a real dir in the writable root, pre-populated with relative file symlinks `<file>.jsonl → ../<hostEncodedDir(task.hostCwd)>/<file>.jsonl`. "Sessions of the current cwd" lookups (pi `/resume`, `--continue`-style tools) find host history. A name that already exists as a regular file (the task's own session on resume) wins over the alias.
  - Writes through an alias or into a host dir fail with `EROFS`. Continuing an aliased host session in the container is unsupported; `pi --fork` copies it into the worker cwd as a new session, which works. The worker never launches `--continue`.
  - Without change 4, this change creates `<workerHome>/sessions/<taskId>` with the same path and mount; it is kept until the final checkpoint is acked.
- `cwd` in host sessions stays the host path (untranslated). Tools see host paths for old sessions and worker paths for sessions of this task; history tools that group by cwd see the alias dir under the worker cwd and the original dir under the host cwd.
- pi's "all sessions" view lists an aliased session twice (once per dir). Accepted and documented; the session id is identical, so consumers can dedupe.
- Rejected:
  - Read-only mount of the whole cache at `~/.pi/agent/sessions`: pi could not create a session dir for any other cwd (subagent or tool run elsewhere) and change 4's writable volume would be lost.
  - Dir symlinks for all host dirs: `find`, `rg` and `os.walk` skip symlinked dirs by default, so cross-project tools would silently see nothing.
  - Hard links or full per-task copies: hard links share the inode with the cache (a same-uid agent can `chmod` and write it); copies cost up to 4.4 GB per task.
  - Path-identical layout (worker worktree at the host path so encodings match): the user chose boundary translation, and it keeps the worker layout uniform across hosts and with changes 1 and 4. Possible future option.

### D21 History merge-back (durable)
- Selection: at each checkpoint (D15), regular `*.jsonl` files (by `lstat`; symlinks and empty mountpoint dirs skipped) under `<workerHome>/sessions/<taskId>/`, only at `historyAccess: read-write`.
- Validation: the header must parse as a pi session header (strict schema, known `version`), the id must match the file name, and the cwd must be inside the task's worker worktree. Sessions with a cwd outside it are kept on the worker and reported `history_outside_worktree`. Caps: 512 MiB per file, 2 GiB per checkpoint; lines are shipped as bytes and not parsed further.
- Translation: the header `cwd` (and `parentSession` when it points into the task's sessions root) is rewritten from the worker worktree prefix to `task.hostCwd` + the same subpath. The host dir is pi's encoding of the rewritten cwd (`encodeSessionDir()`, golden-tested against the installed pi rule). The file name is kept (session ids are unique). Paths inside entries are NOT rewritten; the provenance records the path map for tools that want it.
- Provenance: a sidecar index `~/.pi/dashboard/worker-session-provenance.json` keyed by session id: `{workerId, taskId, generation, hostFile, workerFile, pathMap {worker → host}, workerBytes, hostBytes, headerDelta, fileHash, mergedAt}` (atomic write, serialized like D12). The session file itself gets no extra entry.
- Idempotency and growth: same id with `workerBytes` equal → skip. Grown and the worker prefix hash matches the recorded `fileHash` → append worker bytes `[workerBytes, end)` (host offset = worker offset + `headerDelta`). Worker prefix changed → conflict.
- Conflict: the host never overwrites a file it did not write unchanged. If the host file exists and is not this provenance's file at its recorded size and hash (another origin, or edited locally after merge), the worker copy is written as `<timestamp>_<id>.worker-<taskId>.jsonl` beside it and reported `history_conflict`.
- Rollback: a task's merged sessions can be moved to `~/.pi/dashboard/workers/history/trash/` from the review panel when their hash still equals the recorded one; otherwise `rollback_conflict`.
- Rejected:
  - An appended pi `custom` entry for provenance: it becomes the session's new leaf (`parentId` chain), changes the bytes so the next append-delta no longer lines up, and puts dashboard metadata into the agent's history.
  - Rewriting every path in every entry: unbounded parsing of untrusted content, and it would falsify what the agent actually saw.

### D22 Dashboard discovery and dedupe (one line)
`session-scanner.ts` and `session-discovery.ts` consult the provenance index by session id: a merged file gets `workerProvenance {workerId, taskId}` (worker badge + task link on the card); when the server already holds a record for that id (live or retained remote session, change 1 D14), the scan attaches `hostSessionFile` to it instead of creating a second entry; `*.worker-*.jsonl` conflict copies are not listed as sessions and appear only in the merges panel.

### D23 Relation to change 4 and local continuation (one line)
The worker's `<workerHome>/sessions/<taskId>` stays the resume source for the task (change 4 D6/D7); the host copy exists for history, search and audit. A finished worker session can already be forked locally with plain `pi --fork <hostFile>` (header cwd is the host path); a dashboard "continue locally" action that first checks out `refs/worker/<taskId>` is a follow-up. A local append to a merged file makes later merges of that id land as a conflict copy (D21), never as an overwrite.

### D24 Model subscriptions: the worker adds a short-lived token, the container never sees it (durable)
- Context: the operator uses a subscription login, not an API key. S6 proved that the access token alone (`ANTHROPIC_OAUTH_TOKEN`) runs a real model turn on another machine. It also put the token where a YOLO agent can read it, and pi resolves its credential once per process, so an env value cannot be renewed in a long session.
- Choice:
  - The server resolves the access token through its existing provider-auth storage, which refreshes under the `auth.json` lock. Only the host refreshes.
  - It sends `{provider, accessToken, expiresAt}` in a `worker_model_token` frame to a worker that has `modelSubscription: true` and a live task, and only when the server itself observes TLS on that worker connection. It sends a new one before expiry.
  - The worker holds the token in memory only. Its relay gains `/model/<provider>/*`, which forwards to that provider's fixed origin and replaces the authorization header.
  - The container gets a placeholder credential and a generated `models.json` entry that sets only the provider's `baseUrl` to the relay route.
  - Setting `modelSubscription` needs an operator confirm: tasks on this worker spend the subscription, and whoever controls the worker machine can use the token until it expires.
  - Turning it off, stopping the last task or revoking the worker drops the token from worker memory and stops new ones. A token already sent stays valid at the provider until it expires.
- Evidence (S8, pi 1.10.0 on macOS, real Anthropic API): with a placeholder in `ANTHROPIC_OAUTH_TOKEN` and only `baseUrl` set, a relay that swaps the authorization header ran a real turn. An invalid relay token gave a clean 401; after the relay's token was replaced, the same pi process succeeded. The token was absent from pi's output, its files and the relay log. The placeholder must contain `sk-ant-oat`, because pi selects subscription mode by that marker.
- Consequence: pi does not retry the 401 itself, so the server must renew before expiry.
- Unproven: the worker image's older pi (1.8.0), tool calls and long streams through the relay, and delivery of the token from the server. Fallback if the image fails: the S6 method, with the session limited to one token lifetime and a confirm that says the agent can read it.
- Scope: Anthropic first, the only provider tried. The operator must check that the provider's terms allow this use.
- Rejected: copying `auth.json` (two machines rotate one refresh token); env delivery as the default (readable by the agent, not renewable); sending every model request through the dashboard host (adds latency and ties model turns to its uptime).

## Failure modes

| Failure | Behaviour |
|---|---|
| Worker dies before final checkpoint | Changes up to the last acked checkpoint are merged. The rest is lost if the worker disk is lost; otherwise the checkpoint is re-sent after restart from `homes/<taskId>`. |
| Host DB locked by hermes | Wait up to 5 s per batch. Beyond that, `merge_pending` with retry (D11); the worker keeps the checkpoint. Hermes sees no error. |
| hermes lock DB schema unknown | Text merge deferred, then sidecar after 24 h (D11). |
| Schema drift (host upgraded mid-task) | Sidecar + `schema_drift` in review. The operator can re-run the merge after the adapter supports the new fingerprint. |
| Corrupt chunk / assembled file hash mismatch | Refetch once, then discard the snapshot; the task starts without that store (`chunk_verify_failed`) unless `required`. |
| Worker cache evicted or corrupt | Advertises no snapshot → full ship. A corrupt mirror is quarantined as in change 1 (cache quarantine) → full bundle. |
| Export invalid or over cap | `export_invalid` / `export_too_large`. Nothing merged, sidecar kept, task flagged. |
| Duplicate / replayed checkpoint | Journal hit → ack with zero work. |
| Text conflict | Host kept, worker version appended under a marker, conflict listed. |
| Injection or secret in merged memory | Quarantined; host untouched until approved. |
| Server restart mid-merge | The open batch transaction rolls back. Committed batches stay. The checkpoint is unacked → the worker re-sends, and natural-key idempotency (D12) skips what was committed. |
| Host repo moved | Identity rewrite uses the stored host cwd. The merge still applies (memory is not repo-bound). |
| Snapshot cost spike (FTS merge rewrites many pages) | Delta exceeds 5 % → logged `delta_ratio`; the budget gate in tasks catches regressions. |
| Host session still being written | Only complete lines up to the last `\n` are in the manifest; the partial tail ships with a later sync (D19). |
| History cache file corrupt or truncated | Block hashes mismatch → whole-file refetch once, then `history_verify_failed` and the file is dropped from the cache. |
| Host session rewritten (pi migration, manual edit) | First-block check, size shrink or daily sweep detects it → whole-file resend. |
| Worker history cache over cap | Task dir pinned, LRU by dir, rest omitted with `history_truncated`. |
| Too many host dirs for bind mounts | Least recent dirs beyond `history.maxMounts` exposed as dir symlinks (`history_symlinked_dirs`). |
| Same session file on host with different bytes | Worker copy written as `<timestamp>_<id>.worker-<taskId>.jsonl`, `history_conflict`. |
| Two tasks of one repo merge concurrently | Per-store FIFO; content dedupe makes order irrelevant for rows; text conflicts are resolved host-wins. |

## Security

- Secrets: D10. Credential files are never opened by sync code; detection runs on everything shipped (D9) and merged (D14).
- Untrusted input: bundles (verify, ancestry, path allowlist, caps), NDJSON (schema, caps, prepared statements), no host-side parsing of worker DBs (D7).
- Authorization: worker routes are task-owner-only; operator routes are unreachable with a worker bearer (D13).
- Personal data: default `none`; USER.md ships only at `read` or above.
- Prompt-injection via memory: down-only instructions (D1), scan + quarantine + rollback (D14), provenance in the review UI.
- Session history: separate `historyAccess` (default `none`) with its own confirm; project include/exclude filter applied on the host before anything is shipped; no redaction (D18); worker JSONL is untrusted: header schema, id/name match, worktree containment, size caps, no further parsing on merge (D21); host files never overwritten (conflict copies); audit log of what went to which worker.
- Residual: a `read` or `read-write` worker's agent can read and exfiltrate all shipped memory and history. This is accepted only by operator confirmation and documented. Merged worker sessions are a prompt-injection path into host tools that mine history; provenance marks them and rollback removes them.

## Risks / Trade-offs

- [Upstream format changes in hermes or context-mode] → Fingerprint gating, sidecars and golden identity tests (D6, D8). No silent merge.
- [`node:sqlite` `backup()` missing on the dashboard's Node floor] → The probe falls back to the `sqlite3 .backup` CLI. Without either, the store is reported `snapshot_unavailable` and skipped.
- [ext4 workers without reflink pay a full copy (~2.3 GB) per task] → Reported `copyMs`. The 3 s budget is stated for reflink filesystems. Operators can exclude a store per worker.
- [hermes reconcile semantics differ from the assumption (Markdown authoritative)] → Task 6.4 proves it against the installed version, including that the host reconcile neither removes merged rows nor duplicates them.
- [The 2.5 GB cold ship over WAN] → Once per worker. The UI shows progress; the task starts without the store when not `required`.
- [History tools that use `fs.readdir` + `isDirectory()` or no-follow walks miss symlinked dirs] → Bind mounts per dir by default (D20); symlinks only above `maxMounts`, reported.
- [pi changes its session dir encoding or header] → `encodeSessionDir()` and the header schema are golden-tested against the installed pi; drift fails CI.
- [Journal side DB and host store diverge on manual edits] → Rollback checks current equality and reports `rollback_conflict`.

## Migration Plan

- State migration: none for existing data. New host paths (`agent-home.git`, `workers/agent-home/`) are created lazily. The paired-device fields `memoryAccess` and `historyAccess` are optional (absent = `none`). The provenance index and `workers/history/` are created lazily. The task store gains optional `agentHome` baseline fields.
- Compatibility:
  - All frames, fields and capabilities are additive.
  - An old worker has no `agentHome` capability → memoryless start, unchanged.
  - An old server never sends `worker_spawn.agentHome` → the worker skips sync.
  - Change 3's D6 exclusions remain the behaviour whenever the flag is off.
- Rollout: server + client first with the flag off, then the worker package, then the flag on per installation; set worker levels explicitly.
- Rollback:
  - Set the flag off (stops all sync immediately; running tasks finish memoryless for further checkpoints, which are refused `agent_home_disabled` and kept on the worker as sidecars).
  - Roll back individual merges from the review panel (last 5 per store).
  - Downgrading the server leaves merged rows and entries in place. They are ordinary memory; the journal identifies them for manual removal.
  - Delete `~/.pi/dashboard/agent-home.git` and `workers/agent-home/` to drop all sync state; workers' `agent-home*` and `homes/` dirs are GC-able.

## Seams under test

- `buildMirrorTree(agentDir, scope)` (new, server) — fixture agent dirs: scope, exclusions, backups, credential hits by entry, ancestor folding. Misses real git transport.
- `sanitizeConfig()` (new, server) — golden JSON for models/providers/mcp: stripping, env refs kept, mcp classification. Misses runtime command availability.
- `snapshotStore()` + `chunkManifest()` (new, server) — temp DBs under concurrent writes: integrity, stable chunks across snapshots, delta ratio. Misses network.
- `deriveIdentity()` (new, shared by server and worker) — golden against the installed hermes and context-mode derivation on fixture worktree layouts. Catches upstream drift.
- Worker `assembleTaskHome()` (new) — CoW isolation, baseline capture, identity translation. Misses container mounts.
- Exporter script (new, run in node) — crafted DBs (views, huge rows), HWM, stats rows. Misses container sandbox flags (covered by the E2E).
- `mergeCheckpoint()` engine + adapters (new) — idempotency, dedupe, stats, text 3-way, conflicts, lock deferral, schema drift, quarantine, rollback.
- `worker-protocol.ts` codec (existing, change 1) — additive frames and fields.
- Agent-home routes via fastify `inject` (existing route seam) — ownership, tiers, worker-bearer refusal on operator routes, caps.
- `encodeSessionDir()` + `readSessionHeader()` (new, shared) — golden against the installed pi rule. Catches upstream drift.
- `buildHistoryManifest()` + `planHistoryDelta()` (new, server) — fixture session trees: partial-line holdback, append vs whole vs skip, rewrite detection, filter. Misses network.
- Worker `applyHistoryStream()` + `assembleSessionView()` (new) — cache verify/resume/LRU; mount list and alias symlinks via the runtime-adapter stub; pi's installed `SessionManager` listing over the assembled tree. Misses real container mounts (E2E).
- `mergeWorkerSessions()` (new, server) — header rewrite, provenance, idempotent append, conflict copy, outside-worktree, symlink skip, caps.
- `scanAllSessions()` / `discoverSessionsForCwd()` (existing) — provenance attach and dedupe by session id.
- Docker E2E (existing harness, opt-in) — real container memory and history round trip and budgets.

## Open Questions

- Default worker chunk-cache LRU (10 GB) and journal reversibility depth (5) may be tuned after first multi-worker use. This changes no spec or task.
