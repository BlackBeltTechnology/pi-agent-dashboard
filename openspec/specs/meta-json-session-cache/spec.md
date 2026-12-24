## Purpose

Persist dashboard-owned per-session state and cached stats in a `.meta.json` sidecar next to each session's `.jsonl`, so the dashboard restores sessions on cold start without re-parsing `.jsonl`. All fields optional and backward-compatible.

## Requirements

### Requirement: Per-session sidecar stores dashboard state
The system SHALL store all dashboard-owned per-session state in a `.meta.json` sidecar file next to the session's `.jsonl` file. The `.meta.json` filename SHALL match the `.jsonl` filename with the extension replaced.

#### Scenario: Dashboard-owned fields persisted
- **WHEN** a session has dashboard-set properties (name, attachedProposal, hidden, source)
- **THEN** those properties SHALL be written to the session's `.meta.json` file

#### Scenario: Cached stats persisted
- **WHEN** a session accumulates stats (tokens, cost, model, status, timestamps, context usage)
- **THEN** those stats SHALL be cached in the session's `.meta.json` file

#### Scenario: Meta file co-located with session file
- **WHEN** a session file exists at `~/.pi/agent/sessions/<cwd>/<ts>_<uuid>.jsonl`
- **THEN** the meta file SHALL be at `~/.pi/agent/sessions/<cwd>/<ts>_<uuid>.meta.json`

### Requirement: All meta fields are optional
The system SHALL treat all fields in `.meta.json` as optional. A minimal file with only `{ "source": "dashboard" }` SHALL be valid and backward-compatible with existing sidecar files.

#### Scenario: Minimal meta file
- **WHEN** a `.meta.json` contains only `{ "source": "dashboard" }`
- **THEN** the system SHALL read it without error and use defaults for missing fields

#### Scenario: Empty or missing meta file
- **WHEN** a `.jsonl` file has no corresponding `.meta.json`
- **THEN** the system SHALL treat the session as having no dashboard-owned state

### Requirement: Independent debounced writes per session
The system SHALL debounce `.meta.json` writes independently per session. A change to session A SHALL NOT trigger a write for session B. Pending writes SHALL be flushed on server shutdown.

#### Scenario: Single session update
- **WHEN** session A receives a token update
- **THEN** only session A's `.meta.json` SHALL be written (after debounce)

#### Scenario: Multiple sessions update concurrently
- **WHEN** sessions A and B both receive updates within the debounce window
- **THEN** each session's `.meta.json` SHALL be written independently

#### Scenario: Server shutdown flushes pending writes
- **WHEN** the server shuts down with pending `.meta.json` writes
- **THEN** all pending writes SHALL be flushed before exit

### Requirement: Atomic meta file writes
The system SHALL use atomic write operations (write-to-temp + rename) for `.meta.json` files to prevent corruption on crash.

#### Scenario: Crash during write
- **WHEN** the server crashes while writing a `.meta.json` file
- **THEN** the previous valid version SHALL remain intact

### Requirement: Session discovery by filesystem scan
The system SHALL discover sessions at startup by scanning all subdirectories under `~/.pi/agent/sessions/`. For each `.meta.json` file with a corresponding `.jsonl` file, the system SHALL restore the session from cached data — unless the meta carries `archived: true`, in which case the system SHALL only add the session to the in-memory archive index (keyed by its resolved group path) and SHALL NOT restore it into the live set nor read its `.jsonl`. Folder history discovery from `.jsonl` headers (distinct from the startup scan) — after the startup scan, when a folder is pinned, and when the first resident session registers in a folder — SHALL skip any id that is resident, present in the archive index, or already backed by a `.meta.json`, and SHALL NOT write a `.meta.json` for a session it seeds.

#### Scenario: Startup with cached meta files
- **WHEN** the server starts and `.meta.json` files exist with cached stats
- **THEN** sessions SHALL be restored from `.meta.json` without parsing `.jsonl` files

#### Scenario: Archived meta is counted, not restored
- **WHEN** the server starts and a `.meta.json` has `archived: true`
- **THEN** the session SHALL NOT be restored into the live set, its `.jsonl` SHALL NOT be opened, and it SHALL be present in the archive index under its group path

#### Scenario: Pinned-dir discovery does not resurrect archived sessions
- **WHEN** a pinned directory's `.jsonl` header scan finds a session id that is in the archive index
- **THEN** that session SHALL NOT be restored into the live set

#### Scenario: First session in a folder does not resurrect archived sessions
- **GIVEN** a folder whose sessions are all archived, so no session with that cwd is resident
- **WHEN** a new session registers with that cwd
- **THEN** no archived session of that folder SHALL be restored into the live set, no `session_added` SHALL be broadcast for it, and the folder's archived count SHALL be unchanged

#### Scenario: Discovery never rewrites a discovered session's sidecar
- **GIVEN** a non-resident, non-archived session whose `.meta.json` exists
- **WHEN** its folder is pinned or a first session registers in that folder
- **THEN** it SHALL NOT be seeded into the live set from its `.jsonl` header and its `.meta.json` SHALL be byte-identical before and after

#### Scenario: Pinning a folder does not resurrect archived sessions
- **GIVEN** a folder with an archived session and no resident session
- **WHEN** the folder is pinned
- **THEN** the archived session SHALL NOT be restored into the live set and no `session_added` SHALL be broadcast for it

#### Scenario: Session file without meta file
- **WHEN** the server starts and a `.jsonl` file exists without a corresponding `.meta.json`
- **THEN** the system SHALL read the `.jsonl` header for session identity (id, cwd) and optionally extract stats, then write a `.meta.json` for future startups

#### Scenario: Orphaned meta file without session file
- **WHEN** a `.meta.json` file exists without a corresponding `.jsonl` file
- **THEN** the system SHALL ignore the orphaned `.meta.json`

#### Scenario: All directories scanned regardless of pin status
- **WHEN** the server starts
- **THEN** the system SHALL scan all directories under `~/.pi/agent/sessions/`, not just pinned directories

#### Scenario: Bridge reconnects after restart
- **WHEN** a session is restored from `.meta.json` and the bridge later reconnects with the same session ID
- **THEN** the bridge registration SHALL overwrite the stale cached entry with live data

### Requirement: Real cwd from meta cache
The system SHALL cache the real `cwd` in `.meta.json` (sourced from the `.jsonl` header) because the directory encoding is lossy (dashes are ambiguous).

#### Scenario: Cwd resolved from meta
- **WHEN** a `.meta.json` contains a `cwd` field
- **THEN** the system SHALL use that cwd value instead of attempting to decode the directory name

#### Scenario: Cwd fallback to jsonl header
- **WHEN** a `.meta.json` does not contain a `cwd` field
- **THEN** the system SHALL read the `.jsonl` header to determine the real cwd

### Requirement: Persisted contextWindow is authoritative on stale-cache re-extract
The system SHALL preserve the previously persisted `contextWindow` in `.meta.json` whenever a re-extraction would otherwise overwrite it with a lower-ranked value. Re-extraction is triggered by a stale cache (JSONL newer than `cachedAt`) or by an absent or older stats extractor version. Ranks are bridge (live `turn_end` or bridge report) > server registry > model-id heuristic, and a persisted value without a source marker ranks as registry and is bound to the meta's `model` before any comparison. The persisted value MAY be replaced by re-extraction only when the active model differs from the model the value applies to, when no value was persisted, or when the re-extracted candidate's rank is at least the persisted rank.

When re-extraction must supply a window, it SHALL use the server model-registry window for the session's model when known (excluding fallback-synthesized metadata), and `inferContextWindow(model)` otherwise. It SHALL persist the value's source and model alongside it.

Rationale: pi's persisted `.jsonl` contains no `turn_end` or `contextUsage` entries, so re-extraction cannot observe the live window. Persisted values from a live `turn_end` or bridge report are the most reliable source. The server registry beats the model-id heuristic, which pins Claude to `200_000` and ignores 1M variants.

#### Scenario: Stale cache re-extract preserves persisted contextWindow when model unchanged
- **GIVEN** a `.meta.json` with `model: "anthropic/claude-sonnet-4-20250514"` and bridge-sourced `contextWindow: 1_000_000`
- **AND** the `.jsonl` mtime is newer than `meta.cachedAt` (forcing re-extract)
- **AND** `extractSessionStats` returns the same model with an inferred `contextWindow: 200_000`
- **WHEN** the scanner merges stats into meta
- **THEN** the resulting `contextWindow` SHALL be `1_000_000`
- **AND** the persisted `.meta.json` SHALL still report `contextWindow: 1_000_000`

#### Scenario: Version-triggered re-extract preserves persisted contextWindow
- **GIVEN** a `.meta.json` with no stats extractor version, `model: "anthropic/claude-sonnet-4-20250514"` and `contextWindow: 1_000_000`
- **AND** the `.jsonl` is not newer than `meta.cachedAt`
- **AND** the server registry is not settled or does not know the model
- **WHEN** the scanner re-extracts and merges stats into meta
- **THEN** the resulting `contextWindow` SHALL be `1_000_000`

#### Scenario: Stale cache re-extract adopts inferred contextWindow when model changes
- **GIVEN** a `.meta.json` with `model: "openai/gpt-4o"` and `contextWindow: 128_000`
- **AND** the `.jsonl` mtime is newer than `meta.cachedAt`
- **AND** `extractSessionStats` returns a different model `"anthropic/claude-sonnet-4-20250514"`, and the server registry does not know that model
- **WHEN** the scanner merges stats into meta
- **THEN** the resulting `model` SHALL be `"anthropic/claude-sonnet-4-20250514"`
- **AND** the resulting `contextWindow` SHALL be `200_000` (heuristic)

#### Scenario: First-extract path prefers the server registry
- **GIVEN** a `.jsonl` file with no corresponding `.meta.json` whose model the server registry reports with `contextWindow: 1_000_000`
- **WHEN** the scanner falls back to `.jsonl` parsing and writes a fresh `.meta.json`
- **THEN** `contextWindow` SHALL be `1_000_000`

#### Scenario: First-extract path infers contextWindow when no meta exists
- **GIVEN** a `.jsonl` file with no corresponding `.meta.json` whose model the server registry does not know (or the registry is not ready)
- **WHEN** the scanner writes a fresh `.meta.json`
- **THEN** `contextWindow` SHALL be `inferContextWindow(model)`

#### Scenario: Heuristic-marked value is upgraded on re-extract
- **GIVEN** a `.meta.json` whose `contextWindow: 200_000` is marked heuristic-sourced, for a model the registry reports at `1_000_000`
- **WHEN** the scanner re-extracts
- **THEN** the resulting `contextWindow` SHALL be `1_000_000`

### Requirement: Worktree parentage persisted
The system SHALL persist a session's worktree parentage to `.meta.json` so cold-start session grouping reproduces the grouping a live bridge produces. When the in-memory session carries `gitWorktree`, the system SHALL persist `gitWorktree.mainPath` and `gitWorktree.name`. Both fields SHALL remain optional and SHALL be backward-compatible with existing sidecar files that omit them.

#### Scenario: Worktree parentage written
- **WHEN** a session has `gitWorktree = { mainPath: "/repo", name: "feat-x" }`
- **THEN** its `.meta.json` SHALL contain `gitWorktree.mainPath = "/repo"` and `gitWorktree.name = "feat-x"`

#### Scenario: Plain checkout omits parentage
- **WHEN** a session has no `gitWorktree`
- **THEN** its `.meta.json` SHALL omit both parentage fields and remain valid

#### Scenario: Legacy meta without parentage stays valid
- **WHEN** a `.meta.json` predates this change and omits the parentage fields
- **THEN** the system SHALL read it without error and treat the session as having no persisted parentage

### Requirement: Sidecar SHALL persist optional liveness and close-reason fields

The `.meta.json` sidecar SHALL support three additional optional fields: `live` (boolean), `liveEpoch` (number), and `closedReason` (string, e.g. `"manual"`). While `live` is `true`, `liveEpoch` SHALL be the server boot id under which the session was last seen running. While `live` is not `true`, a present `liveEpoch` SHALL be the server boot id in which the session ended through its bridge's explicit unregister (shutdown-window evidence); it SHALL be absent otherwise. As with all sidecar fields, these SHALL be optional and backward-compatible; a sidecar lacking them SHALL read without error.

#### Scenario: New fields persisted when set

- **WHEN** the server sets liveness state on a session (`live`, `liveEpoch`, or `closedReason`)
- **THEN** those fields SHALL be written to the session's `.meta.json`

#### Scenario: Ended sidecar carries the ending boot

- **GIVEN** a session whose bridge sent `session_unregister` during boot `B`
- **WHEN** its `.meta.json` is read afterwards
- **THEN** it SHALL carry `live: false` and `liveEpoch = B`

#### Scenario: Absent fields are backward-compatible

- **GIVEN** a `.meta.json` written before this change with no `live` / `liveEpoch` / `closedReason`
- **WHEN** the server reads it
- **THEN** it SHALL read without error and treat the liveness fields as absent

### Requirement: Liveness marker SHALL use an eager write path bypassing the debounce

The liveness marker (`live` / `liveEpoch`) and any concurrent `closedReason` update SHALL be persisted via an immediate atomic write (tmp + rename) rather than the existing per-session debounced write queue, so the marker is durable on disk before an unclean shutdown. The eager write SHALL first merge any pending debounced snapshot for that session so a queued stats update is not clobbered, and SHALL clear liveness fields absent from the current payload rather than carry stale values forward. The debounced path SHALL remain in use for all other dashboard-owned fields.

The eager write SHALL additionally accept an optional `endedAt`. When present it SHALL be persisted in the same atomic write. `endedAt` is NOT a liveness field: when absent from the payload, the `endedAt` of the write's base (the pending debounced snapshot when one exists, otherwise the on-disk sidecar) SHALL be retained, not cleared. A later debounced full-sidecar write SHALL NOT drop a persisted `liveEpoch`.

#### Scenario: Liveness write is immediate

- **WHEN** the server stamps `live: true` on session activation
- **THEN** the write SHALL be flushed to `.meta.json` immediately, not deferred to the debounce window

#### Scenario: Eager write merges pending debounced fields

- **GIVEN** a queued (not-yet-flushed) debounced stats update for a session
- **WHEN** an eager liveness write occurs for that session
- **THEN** the queued fields SHALL be merged into the atomic write and not lost

#### Scenario: Omitted liveness fields are cleared, not carried forward

- **GIVEN** a sidecar carrying `closedReason: "manual"` from a prior close
- **WHEN** an eager write stamps `{ live: true, liveEpoch }` without a `closedReason`
- **THEN** the persisted `closedReason` SHALL be removed, not retained

#### Scenario: Eager end write persists endedAt

- **WHEN** an eager write stamps `{ live: false, liveEpoch, endedAt }`
- **THEN** `.meta.json` SHALL contain that `endedAt` immediately, without waiting for the debounce window

#### Scenario: Omitted endedAt is retained

- **GIVEN** a sidecar carrying `endedAt`
- **WHEN** an eager write stamps `{ live: false }` without `endedAt`
- **THEN** the persisted `endedAt` SHALL be unchanged

#### Scenario: Debounced overwrite keeps liveEpoch

- **GIVEN** a sidecar carrying `live: false` and `liveEpoch`
- **WHEN** a debounced stats write for that session is flushed
- **THEN** the persisted `liveEpoch` SHALL be unchanged

#### Scenario: Non-liveness fields still debounced

- **WHEN** a session receives a token/stats update (a non-liveness field)
- **THEN** that field SHALL still be written via the existing debounced path

#### Scenario: Eager write remains atomic

- **GIVEN** the server crashes mid-write of the liveness marker
- **WHEN** the sidecar is next read
- **THEN** the previous valid `.meta.json` SHALL remain intact (write-to-temp + rename)

### Requirement: Session name provenance in meta
`SessionMeta` SHALL include an optional `nameSource?: "auto" | "user" | "system"` field recording how the current session name was set, and an optional `nameSourceFor?: string` field recording the name an `auto` or `system` provenance was recorded for (its witness). Absent `nameSource` means no name has been set by any path. `"system"` means the dashboard set the name programmatically (attach auto-rename, trusted-plugin rename). `nameSourceFor` SHALL be absent whenever `nameSource` is absent or `"user"`. Both fields are dashboard-owned and drive the auto-naming lockout.

#### Scenario: Auto-named session records provenance
- **WHEN** the bridge auto-generates a session name
- **THEN** `nameSource` in the session's `.meta.json` SHALL be `"auto"` and `nameSourceFor` SHALL be that name

#### Scenario: User-named session records provenance
- **WHEN** a session name is set by a user-initiated dashboard rename or an in-pi rename
- **THEN** `nameSource` in the session's `.meta.json` SHALL be `"user"` and `nameSourceFor` SHALL be absent

#### Scenario: System-named session records provenance
- **WHEN** a session name is set programmatically by the dashboard
- **THEN** `nameSource` in the session's `.meta.json` SHALL be `"system"` and `nameSourceFor` SHALL be that name

#### Scenario: Field absent by default
- **WHEN** a session has never been named
- **THEN** `nameSource` and `nameSourceFor` SHALL be absent from `.meta.json`

#### Scenario: Provenance survives a restart
- **GIVEN** a session persisted with `nameSource = "auto"`
- **WHEN** the pi process restarts and the session reconnects without being renamed
- **THEN** `nameSource` in `.meta.json` SHALL still be `"auto"`

#### Scenario: Witness survives a full-overwrite save
- **GIVEN** a session with `nameSource = "system"` and `nameSourceFor = "add-x"`
- **WHEN** an unrelated field change triggers a full `.meta.json` save
- **THEN** `nameSourceFor` SHALL still be `"add-x"`

#### Scenario: Plain name update keeps the witness
- **GIVEN** a session with `nameSource = "auto"` and `nameSourceFor = "Fix login"`
- **WHEN** a name update without provenance arrives
- **THEN** `nameSourceFor` SHALL remain `"Fix login"`

#### Scenario: Row without a witness
- **GIVEN** a `.meta.json` with `nameSource = "auto"` and no `nameSourceFor`
- **WHEN** the session registers
- **THEN** no witness SHALL be assumed

### Requirement: Sidecar persists archive fields
The sidecar SHALL accept optional `archived: boolean`, `archivedAt: number` and `restoredAt: number` fields, written through the eager, synchronous atomic write path (the one the liveness marker uses), bypassing the debounced meta cache so the sidecar is durable before the session leaves the live set.

#### Scenario: Archive fields round-trip
- **WHEN** a session is archived and the server restarts
- **THEN** the sidecar read at boot SHALL contain `archived: true` and the original `archivedAt`

### Requirement: Session classification and run identity are durable

A session's plugin classification, its plugin run identity, and its
disposability declaration SHALL be durable: once stored, they SHALL survive any
subsequent save of any unrelated field, and they SHALL be restored when the
session is read back on cold start.

Storing a value when the session is created is not sufficient. The durability
obligation is on the routine save path, because that path replaces the stored
record wholesale rather than merging into it, and on the restore path, because
a stored value that is never read back is indistinguishable from a lost one.

All three SHALL remain optional: a session carrying none of them SHALL produce
a stored record byte-identical to one produced before this requirement existed.
The disposability declaration SHALL be stored only when a session is declared
disposable.

The disposability declaration SHALL be stored from the session's registration
onward, even when its owning plugin contributes no other stored field.

#### Scenario: Classification survives an unrelated save

- **WHEN** a session carrying a plugin classification and a run identity has an
  unrelated field changed and its record is saved
- **THEN** the stored record SHALL still carry the classification and the run
  identity with their original values

#### Scenario: Run identity is restored on cold start

- **WHEN** a session carrying a run identity is read back after a restart
- **THEN** the restored session SHALL carry that run identity

#### Scenario: Restored classification keeps a hidden run off the board

- **WHEN** a classified run whose effective board visibility is hidden is
  restored after a restart
- **THEN** it SHALL be filtered off the session board, as it was before the
  restart

#### Scenario: Disposability declaration is durable

- **WHEN** a session declared disposable-on-end has an unrelated field changed,
  its record saved, and is later read back after a restart
- **THEN** the restored session SHALL still be declared disposable-on-end

#### Scenario: Declaration-only spawn is durable

- **WHEN** a plugin spawns a session declaring it disposable and contributing no
  other stored field, and the server restarts before any routine save
- **THEN** the stored record SHALL carry the disposability declaration

#### Scenario: Unclassified session gains no bytes

- **WHEN** a plain user session's record is written
- **THEN** it SHALL carry no classification, no run identity, and no
  disposability declaration

### Requirement: Cached stats carry an extractor version

The per-session sidecar SHALL record the version of the stats extractor that produced its cached totals. On discovery of a non-archived session, cached totals whose extractor version is absent or older than the current one SHALL be re-extracted from the session JSONL even when the JSONL is not newer than the cache. Archived sessions SHALL keep the existing rule that discovery does not open their JSONL; they are corrected at their first discovery or hydration after unarchive.

#### Scenario: Pre-upgrade cache is re-extracted
- **WHEN** a non-archived sidecar written before non-message usage was counted is loaded
- **THEN** the session's totals SHALL be re-extracted from its JSONL and the sidecar updated with the current extractor version

#### Scenario: Current cache is reused
- **WHEN** a sidecar carries the current extractor version and the JSONL is not newer
- **THEN** its cached totals SHALL be used without re-parsing

#### Scenario: Archived sidecar is not opened
- **WHEN** an archived sidecar without an extractor version is discovered
- **THEN** its JSONL SHALL NOT be opened

#### Scenario: Version survives a routine save
- **WHEN** a session whose sidecar carries the current extractor version is saved through the full-overwrite path
- **THEN** the rewritten sidecar SHALL still carry that extractor version

### Requirement: A failed sidecar write SHALL be retained and retried
When a debounced or liveness write of a `.meta.json` sidecar fails, the server SHALL keep the latest unwritten state and retry it with a delay that doubles up to 60 seconds, until it succeeds. A later update SHALL replace the retained snapshot but SHALL NOT discard unwritten liveness fields or shorten the delay.

#### Scenario: Disk full, then space returns
- **WHEN** a write fails with `ENOSPC` and a later retry succeeds
- **THEN** the sidecar SHALL contain the latest saved state

#### Scenario: Backoff is capped
- **WHEN** writes keep failing
- **THEN** the delay between attempts SHALL grow and SHALL NOT exceed 60 seconds

#### Scenario: Liveness survives a later stats update
- **WHEN** a `live:false` write fails and a stats update is saved before the retry
- **THEN** the successful retry SHALL write both `live:false` and the new stats

### Requirement: Sidecar write failures SHALL be contained
A failed debounced or liveness write SHALL NOT raise an uncaught exception, and a failure for one session SHALL NOT prevent other sessions' pending writes from being flushed. An explicit single-session flush SHALL report its failure to the caller and keep the state for retry. The server SHALL log once when a session's writes start failing and once when they recover.

#### Scenario: One failing session during shutdown flush
- **WHEN** all pending writes are flushed and one of them fails
- **THEN** every other pending sidecar SHALL still be written
- **AND** the number of unwritten sidecars SHALL be logged

#### Scenario: Archive while the disk is full
- **WHEN** archiving flushes a pending write that fails
- **THEN** the archive SHALL report an error and the pending state SHALL be retried

#### Scenario: Repeated failures do not flood the log
- **WHEN** a session's write fails on many consecutive attempts
- **THEN** only one failure line SHALL be logged for that episode
