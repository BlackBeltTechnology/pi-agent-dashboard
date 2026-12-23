# worker-agent-home-sync

## Purpose

Gives a session that runs in a remote worker's task container the same agent home as a local session: memory, memory-store skills, agent definitions, global instructions, model/MCP config and pi session history. What the worker learns flows back into the host's memory. The host stays authoritative, and every merge is attributable and reversible.

## ADDED Requirements

### Requirement: Agent-home sync is gated by a feature flag
The server SHALL sync the agent home to and from worker tasks only when `worker.agentHome.enabled` is true. When the flag is false, or the worker does not advertise the `agentHome` capability, a worker task SHALL start exactly as without this capability: no agent-home state is shipped, and the exclusions of extension provisioning apply unchanged.

#### Scenario: Flag off
- **WHEN** `worker.agentHome.enabled` is false and a task is spawned on a worker
- **THEN** no agent-home bundle, store snapshot or mount SHALL be produced and the task SHALL start memoryless

#### Scenario: Old worker
- **WHEN** the flag is on and the target worker's hello lacks the `agentHome` capability
- **THEN** the task SHALL start memoryless and its status SHALL report `agent_home_unsupported`

### Requirement: Per-worker memory access level
Each worker SHALL have a memory access level, defaulting to `none`:
- `none`: no memory store (hermes markdown or database, project memory, context-mode) is shipped. Down-only config and instructions still are.
- `read`: memory stores are shipped down and never merged back.
- `read-write`: memory stores are shipped down and merged back.

#### Scenario: Default worker
- **WHEN** a newly paired worker runs a task with the flag on
- **THEN** the task SHALL receive config and instructions but no memory store

#### Scenario: Read-only worker
- **WHEN** a `read` worker's task stops after adding memories
- **THEN** no row or entry SHALL be merged into the host, and the task SHALL report `merge_skipped_read_only`

### Requirement: Memory access changes need an operator
Setting `read-write` SHALL require an operator at tier `operate` and a confirmation that names the worker and states that its agent can read personal memory and write into host memory. A worker device's own credential SHALL NOT be able to read or change any worker's level or act on merges.

#### Scenario: Worker bearer tries to raise its level
- **WHEN** a request carrying a worker device bearer calls the policy route
- **THEN** it SHALL be refused and the level SHALL be unchanged

#### Scenario: Missing confirmation
- **WHEN** an operator sets `read-write` without the confirmation
- **THEN** the request SHALL be refused and the level SHALL be unchanged

### Requirement: Two-way synced content
These SHALL go down at task start and merge back when the level is `read-write`:
- hermes markdown memory (`MEMORY.md`, `USER.md`, `failures.md`);
- hermes `skills/`;
- `projects-memory/<project>/` (memory and skills);
- the hermes session database;
- the context-mode project database of the task's repository.

#### Scenario: Project skill learned on worker
- **WHEN** a `read-write` task creates `projects-memory/<project>/skills/<slug>/SKILL.md`
- **THEN** after merge the host SHALL have that skill file

### Requirement: Down-only synced content
These SHALL go down at task start and SHALL NOT be merged back:
- agent-dir context files (`AGENTS.override.md`, `AGENTS.md`, `CLAUDE.md`, `SYSTEM.md`, `APPEND_SYSTEM.md`);
- context files in host cwd ancestors outside the repository;
- `agents/`, `prompts/`, `themes/`;
- sanitized `models.json`, `models.json.d/`, `providers.json`, `mcp.json`, `hermes-memory-config.json`.

#### Scenario: Ancestor instructions available
- **WHEN** the host cwd's parent directory outside the repository contains `AGENTS.md`
- **THEN** its content SHALL be part of the global instructions the container's pi loads, marked with its host origin path

#### Scenario: Worker edits a subagent definition
- **WHEN** the agent in a `read-write` task edits `agents/kutato.md`
- **THEN** the host file SHALL be unchanged and the edit SHALL be reported as `down_only_changed`

### Requirement: Content outside the sync scope is never synced
Credential files, backup copies (`*.bak*`, `*.old`, `*.corrupt-*`, `settings*.json` variants), caches, `npm/`, `git/`, `bin/`, `extensions/`, `skills/` and any state root not listed as synced SHALL NOT be shipped or merged by this capability.

#### Scenario: Backups ignored
- **WHEN** the host agent dir holds `settings.json.bak-20261207195439` and `providers.json.old`
- **THEN** neither file SHALL appear in the mirror, a bundle or the task home

#### Scenario: Session history never in the text mirror
- **WHEN** a task is prepared on a worker whose `historyAccess` is `none`
- **THEN** no file from the host `~/.pi/agent/sessions` SHALL be in the mirror, a bundle, the task home or any history transfer

### Requirement: Boundary with extension provisioning
Extension code, `<agent-dir>/extensions/`, `<agent-dir>/skills/`, `~/.agents/skills/`, project `.pi/` resources and the container `settings.json` SHALL stay owned by extension provisioning. This capability SHALL NOT write `settings.json` or any path the extension manifest mounts. A path SHALL be shipped by at most one of the two; a path the manifest already delivers SHALL be skipped here and reported `provided_by_extension_manifest`.

#### Scenario: Hermes store with provisioning
- **WHEN** `npm:pi-hermes-memory` is provisioned by the extension manifest and the worker level is `read`
- **THEN** the package code SHALL come from provisioning and the hermes memory store SHALL come from agent-home sync, each exactly once

#### Scenario: Skill directory not double-shipped
- **WHEN** a task is prepared
- **THEN** `<agent-dir>/skills/` SHALL be delivered only by extension provisioning and hermes `skills/` only by agent-home sync

### Requirement: Agent-home sync supersedes extension provisioning's state exclusions
When agent-home sync is enabled and the worker's level allows, the memory and config paths in the sync scope SHALL be shipped by this capability, superseding extension provisioning's default exclusion of those paths. No other excluded path SHALL be affected.

#### Scenario: Flag off keeps exclusions
- **WHEN** the flag is off
- **THEN** `pi-hermes-memory/`, `projects-memory/`, `mcp.json`, `models.json` and `providers.json` SHALL remain excluded as extension provisioning specifies

#### Scenario: Other state roots stay excluded
- **WHEN** the flag is on and the level is `read-write`
- **THEN** `pi-web-access/` and `web-search-cache/` SHALL remain excluded

### Requirement: Secrets never enter the mirror, transfers or task home
Credential files (`auth.json`, `mcp-auth.json`, `plugin-credentials.json`, and names matching auth, token, credential or secret) SHALL NOT be read for sync, committed to the mirror, included in any bundle, chunk pack or export, or written into a task home.

#### Scenario: Credential files present
- **WHEN** the host agent dir holds `auth.json` and `plugin-credentials.json`
- **THEN** no object in the mirror and no byte of any transfer SHALL derive from them

### Requirement: Shipped text passes credential detection
Every text file and every hermes memory entry SHALL pass the dashboard credential detection before it is committed to the mirror. A hit SHALL exclude that entry, or the whole file when it has no entries, and SHALL be reported as `secret_detected` without the value.

#### Scenario: Memory entry with a key
- **WHEN** one `MEMORY.md` entry contains a value detected as an API key
- **THEN** that entry SHALL be absent from the shipped file, the other entries SHALL be present, and on merge-back the host entry SHALL be kept unchanged

### Requirement: Model and MCP config is sanitized and rewritten for the container
Shipped `models.json`, `models.json.d/`, `providers.json` and `mcp.json` SHALL contain no literal credential values and no `!command` values. Environment references (`$NAME`, `${NAME}`) SHALL be kept. Host paths in kept values SHALL be rewritten to container paths.

#### Scenario: Literal key stripped
- **WHEN** `models.json` has a provider with a literal `apiKey` value
- **THEN** the shipped file SHALL omit that value and the sync report SHALL name the provider

#### Scenario: Env reference kept
- **WHEN** an `mcp.json` header is `"Authorization": "Bearer ${GITHUB_TOKEN}"`
- **THEN** the shipped entry SHALL keep the reference, and the report SHALL list `GITHUB_TOKEN` as required, marked bound or unbound for this worker

### Requirement: MCP servers unusable in the container are disabled with a reason
A stdio server whose command resolves in the container (image-provided runtime, or an extension-manifest artifact at its container path) SHALL be kept. Every other `mcp.json` server SHALL stay listed with `enabled: false` and a reason:
- a stdio server whose command does not resolve: `mcp_command_unavailable`;
- a host-loopback URL: `mcp_host_loopback`;
- OAuth-backed: `mcp_oauth_not_delivered`.

#### Scenario: Host-only stdio command
- **WHEN** an `mcp.json` stdio server's command is an absolute host path not delivered by the extension manifest
- **THEN** the server SHALL be present with `enabled: false` and reason `mcp_command_unavailable`

#### Scenario: npx server kept
- **WHEN** a stdio server's command is `npx`
- **THEN** the server SHALL be kept enabled

### Requirement: Secrets reach the container only as vault bindings
Credentials needed by synced config SHALL reach a worker task only as vault environment bindings under the worker-relay delivery rule: TLS proven on the worker connection, the session bound to a live task, and the worker opted in to vault delivery. Agent-home sync SHALL NOT synthesize credential files in the container.

#### Scenario: Worker not opted in to vault delivery
- **WHEN** synced `mcp.json` references `${GITHUB_TOKEN}` and the worker has no vault delivery
- **THEN** no value SHALL be delivered, and the agent-home report SHALL show `GITHUB_TOKEN` as unbound with the remedy to enable delivery or bind the variable

### Requirement: Model subscriptions work without a token in the container
The server SHALL send a model provider's short-lived access token only to a worker that an operator opted in, that has a live task, and whose connection the server observes as TLS. It SHALL never send a refresh token. The worker SHALL keep the token in memory only and add it to that provider's requests in its relay.

#### Scenario: Agent cannot read the token
- **WHEN** a task runs a model turn on a subscription
- **THEN** the turn SHALL succeed and the token SHALL be absent from the container's environment, files and relay responses

#### Scenario: Session outlives one token
- **WHEN** the current token nears expiry while a task is live
- **THEN** the server SHALL send a fresh one and later turns SHALL succeed without restarting pi

#### Scenario: Worker not opted in
- **WHEN** a worker without the opt-in runs a task
- **THEN** no token SHALL be sent and the task SHALL report the subscription as unavailable

#### Scenario: Plain connection
- **WHEN** the server does not observe TLS on the worker connection
- **THEN** no token SHALL be sent

### Requirement: Text state ships as delta bundles of a host mirror
The server SHALL keep the text scope in a host mirror repository, committing a new snapshot only when the tree changes. It SHALL ship a task the mirror commit as a bundle that excludes every commit the worker advertises and the server verifies it has. A worker that advertises no usable head SHALL receive a full bundle.

#### Scenario: Warm worker, text unchanged
- **WHEN** the worker advertises the current mirror head
- **THEN** no text bytes SHALL be transferred and the task's text baseline SHALL be that head

#### Scenario: One memory entry added on the host
- **WHEN** one entry was added to `MEMORY.md` since the worker's head
- **THEN** the bundle SHALL contain only the objects for that change

### Requirement: SQLite stores ship as consistent snapshots with chunk-level deltas
The server SHALL snapshot each SQLite store with a transactionally consistent method that includes committed WAL content and never copies the live files byte-for-byte. Each snapshot SHALL be described by a manifest of fixed, page-aligned chunks addressed by sha256 plus a whole-file sha256. A worker SHALL receive only the chunks missing from the snapshot it holds. The worker SHALL verify every chunk hash and the assembled file hash before use, and SHALL discard a snapshot that fails either check.

#### Scenario: Consistent snapshot under concurrent writes
- **WHEN** hermes on the host writes to `sessions.db` while the snapshot is taken
- **THEN** the shipped database SHALL pass `PRAGMA integrity_check` and contain no partial transaction

#### Scenario: Corrupt chunk
- **WHEN** a received chunk's sha256 does not match the manifest
- **THEN** the worker SHALL refetch it once, and on a second mismatch SHALL discard the snapshot, start the task memoryless for that store, and report `chunk_verify_failed`

#### Scenario: Snapshot staleness bound
- **WHEN** a task starts and the newest snapshot of a store is older than `worker.agentHome.snapshotMaxAge` (default 15 min) and the store changed since
- **THEN** a new snapshot SHALL be taken before the store is shipped

### Requirement: Each task gets an isolated copy of the agent home with a recorded baseline
The worker SHALL give each task its own writable copy of the agent home, built from its cache, so concurrent tasks cannot modify each other's or the cache's state. Before the container starts, the task SHALL record its baseline:
- the mirror commit;
- per store, the snapshot id, a schema fingerprint and per-table row high-water marks.

On resume, the task SHALL get a fresh copy and a new baseline tagged with the new generation.

#### Scenario: Two concurrent tasks
- **WHEN** two tasks on one worker both add hermes memories
- **THEN** each task's database SHALL contain only its own additions and the cached snapshot SHALL be byte-identical to before

#### Scenario: Resume after merge
- **WHEN** a stopped and fully merged task is resumed
- **THEN** it SHALL start from the current host snapshot with a new baseline, not from its previous copy

### Requirement: Project identity is translated between host and worker
Before the container starts, the worker SHALL compute the project identity each memory store derives for the container cwd (hermes project name, context-mode project key). It SHALL translate the task's copy from the spawn cwd's host identity to that worker identity. Merge-back SHALL translate the worker identity, worker cwd and worker worktree paths back to host values. Other projects' rows and entries SHALL keep their identity.

#### Scenario: Project memory visible in container
- **WHEN** the host has `projects-memory/pi-agent-dashboard/MEMORY.md` and a task runs for that repository
- **THEN** hermes in the container SHALL load those entries as the current project's memory

#### Scenario: Merged session attributed to host project
- **WHEN** a worker task's hermes session row is merged back
- **THEN** its `project` and `cwd` SHALL be the host project name and host cwd

#### Scenario: context-mode history visible
- **WHEN** the host context-mode database for the repository holds events
- **THEN** context-mode in the container SHALL find them for the task cwd

### Requirement: Untrusted worker databases are read only inside a sandbox
Worker-side SQLite files after task start are agent-controlled. Their rows SHALL be extracted only by an exporter that runs in a container with the task image, no network, and only that task's home mounted. The exporter's output SHALL be schema-validated NDJSON, with type, field-size and row-count limits, before any host processing. The host SHALL NOT open a worker-produced database file, and SHALL write rows only through parameterized statements.

#### Scenario: Malicious database
- **WHEN** the agent replaces its `memories` table with a view or plants a crafted file
- **THEN** no code outside the exporter container SHALL open it, and invalid export output SHALL be rejected as `export_invalid` with nothing merged

### Requirement: Text memory merges back by three-way merge with the host authoritative
For each two-way text file changed in the task, the server SHALL three-way merge baseline, current host and worker versions: entry-wise for hermes `§`-delimited memory files, line-wise for other files. Worker-only changes SHALL be applied. A change on both sides to one entry or hunk SHALL keep the host version, append the worker version under a section naming worker id and task id, and count as a conflict.

#### Scenario: Worker adds an entry
- **WHEN** the worker added one entry to `failures.md` and the host did not touch it
- **THEN** the host file SHALL contain the new entry once

#### Scenario: Concurrent edit of the same entry
- **WHEN** host and worker both changed the same `MEMORY.md` entry
- **THEN** the host text SHALL be kept, the worker text SHALL be appended under `worker <workerId> task <taskId>`, and the merge SHALL report one conflict

#### Scenario: Worker deletes an entry the host changed
- **WHEN** the worker deleted an entry that the host modified after the baseline
- **THEN** the host entry SHALL be kept

### Requirement: Text merges respect the memory store's own locking
A text merge SHALL take the same mutation lock the memory extension uses for that file, and SHALL replace the file atomically. When the lock cannot be taken, the merge SHALL be deferred, not forced.

#### Scenario: hermes is writing the file
- **WHEN** hermes on the host holds the mutation lock for `MEMORY.md`
- **THEN** the merge SHALL wait or defer as `merge_pending`, and no reader SHALL see a partially written file

### Requirement: hermes database rows merge back without duplicates
For the hermes database:
- `memories` rows above the baseline high-water mark SHALL be inserted without id, skipping rows whose `(target, project, category, content)` exists;
- matching rows' `hit_count` SHALL grow by the worker's increase; `last_referenced`/`last_hit_at` take the maximum;
- new `sessions`/`messages` rows SHALL be inserted, ignoring existing keys;
- worker deletions, `extension_metadata` and `session_files` SHALL NOT be merged.

#### Scenario: Same memory learned twice
- **WHEN** a worker adds a memory whose scope and content already exist on the host
- **THEN** no row SHALL be inserted and the existing row's hit statistics SHALL be merged

#### Scenario: Worker session searchable on host
- **WHEN** a worker session's messages are merged
- **THEN** host hermes session search SHALL find them

### Requirement: context-mode rows merge back by session
For the context-mode project database, `events` rows above the baseline high-water mark SHALL be inserted without their sequence number, with the worktree rewritten to the host path and existing unique constraints honoured. `sources`, content chunks and `meta` SHALL NOT be merged. Databases of other projects SHALL NOT be shipped or merged.

#### Scenario: Worker session events
- **WHEN** a worker task recorded context-mode events
- **THEN** after merge the host project database SHALL return them for the host worktree path

### Requirement: Unknown stores and schema drift are never merged
A store SHALL be merged only when an adapter recognizes it and the schema fingerprints of the host store, the baseline and the worker export all equal one the adapter supports. Otherwise the worker's changes SHALL be stored as a sidecar on the host, not applied, and reported as `schema_drift` or `unknown_store`. Files created in the task home outside known stores SHALL be listed by path, size and hash, and SHALL NOT be merged.

#### Scenario: Host extension upgraded mid-task
- **WHEN** the host hermes schema fingerprint changed between baseline and merge
- **THEN** the worker rows SHALL be kept in a sidecar, nothing SHALL be inserted, and the review panel SHALL show `schema_drift`

### Requirement: Merges are idempotent, serialized per store and survive interruption
Merges into one host store SHALL run one at a time. A repeated or retried checkpoint SHALL apply nothing twice. Database merges SHALL run in bounded transactions that wait for, and never break, a writer holding the store. The worker SHALL checkpoint at task stop, every checkpoint interval (default 10 min), during the force-kill ladder and on daemon shutdown, and SHALL resend unacknowledged checkpoints after reconnect.

#### Scenario: Duplicate checkpoint
- **WHEN** the same checkpoint is delivered twice
- **THEN** the second delivery SHALL apply zero rows and entries and SHALL be acknowledged

#### Scenario: Worker dies mid-task
- **WHEN** a worker crashes 25 minutes into a task with a 10-minute interval
- **THEN** the changes up to the 20-minute checkpoint SHALL already be merged on the host

#### Scenario: Host store busy
- **WHEN** host hermes holds a write lock longer than the merge's wait limit
- **THEN** the merge SHALL be retried later, the task SHALL show `merge_pending`, and hermes SHALL observe no error

### Requirement: Merged memory is scanned, attributed and reversible
Every entry or row merged from a worker SHALL first pass credential detection and a prompt-injection pattern scan. A hit SHALL be quarantined, not applied, until an operator approves or rejects it. Every merge SHALL record provenance: worker id, task id, generation, checkpoint, time and counts.

#### Scenario: Injection attempt
- **WHEN** a worker memory entry contains "ignore all previous instructions"
- **THEN** it SHALL NOT be written to the host and SHALL appear in quarantine with its provenance

### Requirement: Recent merges can be rolled back
The last 5 merges per store SHALL be reversible. Rollback SHALL remove what the merge inserted, restore merged statistics, and restore text entries to their pre-merge content when they have not changed since. A later change SHALL be reported as `rollback_conflict` and left untouched.

#### Scenario: Text changed after merge
- **WHEN** the operator rolls back a merge whose added entry was edited on the host afterwards
- **THEN** that entry SHALL be kept and reported as `rollback_conflict`

#### Scenario: Rollback a merge
- **WHEN** the operator rolls back the latest merge of a task
- **THEN** the rows and entries it added SHALL be gone and the host stores SHALL otherwise be unchanged

### Requirement: Agent-home sync never blocks a task indefinitely
Agent-home preparation SHALL be reported as task status phase `agent_home` with per-store progress. A failure to prepare a store SHALL start the task without that store and report the reason, unless `worker.agentHome.required` is true, in which case the task SHALL fail with `agent_home_failed`.

#### Scenario: Store transfer fails
- **WHEN** the hermes database transfer fails and `required` is false
- **THEN** the task SHALL start with text memory but no hermes database, and the task card SHALL show the reason

### Requirement: Transfer and latency budgets
On the reference setup (LAN, reflink-capable worker filesystem):
- a warm task start where only text state changed SHALL add at most 3 s for agent-home preparation (p95);
- the chunk delta for a store after a typical day of host use SHALL be at most 5 % of the store size;
- merging a typical checkpoint (≤ 200 rows, ≤ 20 text entries) SHALL complete within 2 s.

A cold first ship of all stores SHALL happen at most once per worker per store until the worker's cache is evicted.

#### Scenario: Warm start measured
- **WHEN** the budget E2E spawns a task on a warm worker after a host-only text change
- **THEN** the recorded `agent_home` phase SHALL be at most 3 s

### Requirement: Sync and merge are observable
Each down-sync and merge SHALL emit one structured log line with worker id, task id, store, direction, bytes, chunks, rows applied, deduped and quarantined, conflicts, duration and outcome. The line SHALL NOT contain memory content, config values or secrets. The UI SHALL show per-task sync state and a review list of merges with their provenance, conflicts, quarantine and rollback actions.

#### Scenario: Merge logged without content
- **WHEN** a checkpoint merges 3 memories
- **THEN** exactly one merge log line SHALL be written with `rowsApplied: 3` and without the memory text

### Requirement: Session history access is a separate per-worker level
Each worker SHALL have a `historyAccess` level, independent of memory access, defaulting to `none`:
- `none`: no session file is shipped or merged.
- `read`: history ships down only.
- `read-write`: history ships down and worker sessions merge back.

History SHALL sync only when `worker.agentHome.enabled` and `worker.agentHome.history.enabled` are true and the worker advertises `sessionHistory`.

#### Scenario: Memory allowed, history not
- **WHEN** a worker has `memoryAccess: read-write` and `historyAccess: none`
- **THEN** its task SHALL receive memory stores and no session file

#### Scenario: Read-only history
- **WHEN** a `historyAccess: read` worker's task creates a session and stops
- **THEN** no session file SHALL be written into the host `~/.pi/agent/sessions` and the task SHALL report `history_merge_skipped_read_only`

### Requirement: History access changes need an operator and are audited
Setting `historyAccess` to `read` or `read-write` SHALL require an operator at tier `operate` and a confirmation stating that prompts and outputs of all included projects leave the host unredacted. A worker credential SHALL NOT be able to read or change the level. Every history down-sync SHALL be audited with worker id, task id, manifest id, dirs, files and bytes. Session content SHALL NOT be redacted or scanned.

#### Scenario: Worker bearer tries to enable history
- **WHEN** a request carrying a worker device bearer sets its own `historyAccess`
- **THEN** it SHALL be refused and the level SHALL be unchanged

#### Scenario: Down-sync audited
- **WHEN** history is shipped to a worker
- **THEN** one audit record SHALL name the worker, task, manifest id and the shipped dirs

### Requirement: Session history scope covers all projects except filtered ones
With history access of `read` or above, the server SHALL ship the session files of all project dirs under the host `~/.pi/agent/sessions`, except files whose header `cwd` matches `history.excludeProjects` or, when `history.includeProjects` is set, does not match it. The filter SHALL be applied on the host before anything is shipped. Files without a readable session header SHALL be skipped and counted.

#### Scenario: Excluded project
- **WHEN** `history.excludeProjects` matches `/Users/robson/Private/**`
- **THEN** no session file whose header `cwd` is under that path SHALL reach the worker

### Requirement: Session history ships by manifest and append-delta
The server SHALL describe the history by a manifest of `(relative path, size, mtime, block hashes)`, where size ends after the last complete line. Per file, a worker SHALL receive nothing when its copy is identical, only the bytes after its size when its copy is a verified prefix of the host file, and the whole file otherwise. History SHALL NOT be transported through the git mirror.

#### Scenario: Unchanged session
- **WHEN** a host session is identical to the worker's copy
- **THEN** no byte of it SHALL be transferred

#### Scenario: Grown session
- **WHEN** a host session grew by 40 KiB since the worker's copy and its earlier bytes are unchanged
- **THEN** only those 40 KiB SHALL be transferred for that file

#### Scenario: Rewritten session
- **WHEN** a host session's earlier bytes changed (for example pi migrated its format)
- **THEN** the whole file SHALL be transferred and the worker copy replaced

#### Scenario: Partial line held back
- **WHEN** a host session is being written and its last line has no trailing newline yet
- **THEN** the shipped size SHALL end at the previous newline and the remaining bytes SHALL ship with a later sync

### Requirement: History transfers are compressed, verified and resumable
History transfers SHALL be compressed, SHALL resume from the last received byte after an interruption, and SHALL be verified against the manifest hashes before a file is used.

#### Scenario: Corrupt cached file
- **WHEN** a cached session file's bytes do not match the manifest block hashes
- **THEN** the worker SHALL refetch the whole file once, and on a second mismatch SHALL drop it from the cache and report `history_verify_failed`

#### Scenario: Interrupted transfer
- **WHEN** the connection drops after part of a file was received
- **THEN** the next request SHALL continue from the received length without resending earlier bytes

### Requirement: Worker history cache is shared, read-only and bounded
The worker SHALL keep one session-history cache shared by all its tasks, never writable by a container. When the cache would exceed `history.cacheCap`, the dir of the task's host cwd SHALL be kept, other dirs SHALL be kept by most recent use, and dirs left out SHALL be reported as `history_truncated`.

#### Scenario: Cache over cap
- **WHEN** the filtered history exceeds the worker's cap
- **THEN** the task's project dir SHALL be present, the least recently used dirs SHALL be absent, and the task status SHALL report `history_truncated`

### Requirement: The container sees host history read-only with a cwd alias
In a task with history access, the container's `~/.pi/agent/sessions` SHALL be the task's writable sessions dir, with each cached host session dir exposed read-only under its own encoded name. The dir of the worker cwd encoding SHALL be writable and SHALL contain links to the session files of the task's host cwd dir, so lookups of sessions for the current cwd find host history. A link SHALL NOT shadow a regular file of the task. Host session headers SHALL keep their host `cwd`.

#### Scenario: Cross-project history visible
- **WHEN** an agent in the container lists `~/.pi/agent/sessions/*/*.jsonl`
- **THEN** it SHALL see the cached host session files of all shipped projects as regular files

#### Scenario: Current-cwd lookup finds host history
- **WHEN** pi in the container lists sessions for its cwd
- **THEN** the host sessions of the task's host cwd SHALL be listed

#### Scenario: Host history cannot be modified
- **WHEN** the agent writes to a host session file or an alias link
- **THEN** the write SHALL fail and the worker cache SHALL be unchanged

#### Scenario: New worker session
- **WHEN** pi in the container starts a new session in the task cwd
- **THEN** the session file SHALL be written into the task's writable sessions dir under the worker cwd encoding

### Requirement: Worker sessions merge back with the header cwd translated
At every checkpoint of a `read-write` history task, the worker SHALL send its new or grown regular session files, never links. The server SHALL rewrite the header `cwd` from the worker worktree path to the host cwd with the same subpath, write the file under pi's encoding of the host cwd with its original file name, and SHALL NOT rewrite paths inside other entries.

#### Scenario: Worker session lands in host history
- **WHEN** a task created `<timestamp>_<id>.jsonl` with header `cwd` = the worker worktree path
- **THEN** after merge the host SHALL have `~/.pi/agent/sessions/<encoded host cwd>/<timestamp>_<id>.jsonl` whose header `cwd` is the host cwd and whose other lines equal the worker file's

### Requirement: Only valid worker sessions inside the worktree merge back
The server SHALL accept a worker session file only when its header is a valid pi session header whose id matches the file name and whose `cwd` is inside the task's worker worktree, within the per-file and per-checkpoint size caps. Other sessions SHALL stay on the worker and be reported.

#### Scenario: Session outside the worktree
- **WHEN** a task session's header `cwd` is `/tmp/scratch`
- **THEN** it SHALL NOT be merged and SHALL be reported as `history_outside_worktree`

### Requirement: Merged sessions carry provenance outside the session file
Every merged session SHALL be recorded in a host provenance index keyed by session id with worker id, task id, generation, host and worker file, the worker-to-host path map, merged sizes, hash and time. The session file SHALL receive no entry other than the translated header.

#### Scenario: Provenance recorded
- **WHEN** a worker session is merged
- **THEN** the provenance index SHALL map its session id to the worker id, task id and path map, and the host file SHALL contain no additional line

### Requirement: History merge-back is idempotent, appends growth and never overwrites
A checkpoint SHALL skip a session already merged at the same size, and SHALL append only the new bytes when the session grew and its earlier bytes are unchanged. When the host file for that name exists and is not the provenance-recorded file at its recorded size and hash, or the worker's earlier bytes changed, the server SHALL write the worker copy as `<timestamp>_<id>.worker-<taskId>.jsonl` in the same dir and report `history_conflict`.

#### Scenario: Replayed checkpoint
- **WHEN** the same history checkpoint is delivered twice
- **THEN** the second delivery SHALL write no byte

#### Scenario: Session grew between checkpoints
- **WHEN** a merged worker session grew by 12 lines before the next checkpoint
- **THEN** exactly those 12 lines SHALL be appended to the host file

#### Scenario: Host file differs
- **WHEN** the host already has a file with the same name whose bytes differ from the recorded merge
- **THEN** that file SHALL be unchanged, the worker copy SHALL be written as `<timestamp>_<id>.worker-<taskId>.jsonl`, and the merge SHALL report `history_conflict`

### Requirement: Dashboard links merged sessions to their task without double listing
Session discovery and the cold-start scan SHALL attach worker provenance to merged sessions, shown as a worker badge with a link to the task. When the server already holds a session with the same id (live or retained remote session), the merged file SHALL be attached to that session and SHALL NOT create a second entry. Conflict copies SHALL NOT be listed as sessions and SHALL appear in the merges review.

#### Scenario: Live remote session and merged file
- **WHEN** a worker session is still listed as a remote session and its merged file is scanned
- **THEN** the dashboard SHALL show one session with that id, carrying the worker badge and task link

### Requirement: Session history budgets
On the reference setup (LAN), the cold history ship SHALL happen at most once per worker until its cache is evicted, and a warm history sync after a typical day of host use SHALL transfer only new and appended bytes and complete within 2 s (p95). Building the host manifest on the sync path SHALL NOT read unchanged files; full re-verification SHALL run only as a rate-limited background sweep.

#### Scenario: Warm history sync measured
- **WHEN** the budget test syncs a warm worker after a day of synthetic host session growth
- **THEN** the bytes transferred SHALL equal the appended bytes (plus framing) and the history phase SHALL be at most 2 s
