# Spec Delta

## ADDED Requirements

### Requirement: Unconfigured projects index with defaults and show a setup hint
A project without `codegraph.json` SHALL keep indexing exactly as today (lazy background `init` with built-in defaults). The folder row SHALL show a "set up" hint control, rendered outside the pill (a pill root is a button), that opens the wizard directly, and SHALL NOT hold or delay the index. The existing `deriveRowState` order and its tests are kept; `busy` joins the running state (a running or busy job hides a stale error and takes precedence over `rebuildInProgress`), and the hint is shown last.

#### Scenario: No config still auto-indexes
- **GIVEN** a project with no `codegraph.json` and no ready index
- **WHEN** `codegraph_explore` is called
- **THEN** the background `init` is scheduled as before

#### Scenario: Hint does not hide real state
- **GIVEN** an indexed project with no `codegraph.json`
- **THEN** the pill shows the index state and the hint is a separate control

#### Scenario: Hint opens the wizard
- **WHEN** the user activates the hint
- **THEN** the folder panel opens with the wizard shown

### Requirement: All CodeGraph locks are inspected
The driver SHALL inspect `codegraph.lock`, `rebuild.pid` and `writer.pid` in the folder's own CodeGraph directory (`CODEGRAPH_DIR` honoured only when it is a single safe path segment, else `.codegraph`, as CodeGraph does) and report a holder with pid and kind. Kind comes from the `writer.pid` JSON `mode`: `rebuild`, `cleanup`, `handover` are short-lived; `daemon`, `direct`, `fallback` are long-lived. The driver SHALL classify every CodeGraph lock message as `lock-held`. It SHALL NOT clear a live lock; stale lock files SHALL be removed by the driver itself in the folder's own directory after a liveness check, and `codegraph unlock` SHALL be used only when the folder itself is initialized (the CLI walks up to ancestors).

#### Scenario: Rebuild lock live
- **GIVEN** `rebuild.pid` names a live process and `codegraph.lock` is absent
- **THEN** the folder is reported busy with that pid and no unlock is attempted

#### Scenario: Stale locks only
- **GIVEN** all three locks name dead processes
- **THEN** one `codegraph unlock` recovery is allowed

### Requirement: A live writer elsewhere is waiting, not failure
When a background writer (`init`, `index`) meets a live lock held by a short-lived writer, it SHALL retry with backoff (start 250 ms, doubling, cap 4 s) for a bounded time (default 30 s, `CODEGRAPH_LOCK_WAIT_MS`), with the waiting done outside the per-cwd writer lane (each attempt enters the lane briefly), and SHALL NOT report a failure or latch the project. A lock held by a long-lived writer SHALL NOT be waited on: the folder is shown as "owned by another CodeGraph process (pid N)" and writers skip. The foreground paths (`reconcile`, `sync` triggered by `codegraph_explore`) SHALL make one attempt and never wait. When the bound expires, the state is "busy (pid N)" with a retry action and one `busy-timeout` entry is recorded.

#### Scenario: Plugin index meets extension init
- **GIVEN** a session's extension is running `init` for a folder
- **WHEN** the dashboard plugin requests `init` for the same folder
- **THEN** the plugin reports "busy" and retries until the holder finishes, with no failure in the pill or the log

#### Scenario: Lock taken between check and spawn
- **WHEN** the spawn returns `lock-held` after a clear liveness check
- **THEN** the retry loop continues inside the bound

#### Scenario: Concurrent index is short-lived
- **GIVEN** `writer.pid` has `mode: rebuild` and a live pid
- **THEN** it is waited on, not treated as an owner

#### Scenario: Long-lived holder
- **GIVEN** `writer.pid` has mode `daemon`, `direct` or `fallback` and a live pid
- **THEN** no wait starts, the row says another CodeGraph process owns the index, and the client polls that folder every 60 s (a short-lived busy folder keeps the 1 s poll)

#### Scenario: Foreground path never waits
- **WHEN** `codegraph_explore` reconciles while a lock is live
- **THEN** it serves the existing index without waiting

#### Scenario: Holder never finishes
- **WHEN** the bound expires with the lock still live
- **THEN** the state is "busy (pid N)" with a retry action and a `busy-timeout` entry is recorded

### Requirement: Init follows the folder's own index, not an ancestor's
The driver's `init` SHALL choose `init --yes` or `index` from the folder's own initialization (the `status` result's project path equals the folder), because `status` walks up to an initialized ancestor while `index` does not.

#### Scenario: Subproject under an indexed ancestor
- **GIVEN** an uninitialized folder beneath an initialized ancestor
- **WHEN** `init` runs
- **THEN** it runs `init --yes` for the folder, not `index`

### Requirement: Config save during a running job queues a rebuild
When a wizard save arrives while a job for the folder is in flight, the plugin SHALL queue exactly one follow-up `init` after it instead of coalescing onto the running job.

#### Scenario: Save during sync
- **GIVEN** a `sync` is running
- **WHEN** the user saves new patterns
- **THEN** one rebuild with the new config starts after the sync

### Requirement: Extension lifecycle treats busy as not-failed
`codegraph-extension` SHALL NOT count a busy outcome as an init failure and SHALL NOT latch on it.

#### Scenario: Busy does not latch
- **WHEN** `init` ends busy because the bound expired
- **THEN** the failure counter is unchanged and a later call may start `init` again

### Requirement: Corrupt builds self-heal
A writer SHALL start a heal only when ALL hold: no lock of any kind is live, `<cwd>/.codegraph/codegraph.db` exists in that folder itself (never an ancestor's), and either `codegraph status` failed with a corruption signature (malformed) or reports the folder not initialized although its own database file exists and is non-empty (not a SQLite file, schema missing). A timeout, spawn error, missing binary or an interrupted-but-valid index SHALL NOT heal; an interrupted valid index keeps the existing `index` rebuild. A heal SHALL move `codegraph.db`, `-wal` and `-shm` aside, run `init --yes`, and on success verify with `status` before deleting the backup; on failure it SHALL delete the failed build's files, restore the backup and surface the CLI stderr. At most one automatic heal per failure, recorded as a `heal-attempt` entry in the shared failure record.

#### Scenario: Corrupt database
- **GIVEN** no live lock, a `codegraph.db` in the folder and a `status` error `database disk image is malformed`
- **THEN** one heal runs and the old files are deleted only after a verified `status`

#### Scenario: Not a SQLite file
- **GIVEN** the folder's own `codegraph.db` exists and `status` reports not initialized
- **THEN** a heal runs instead of a failing `init`

#### Scenario: Transient status failure
- **GIVEN** `status` timed out
- **THEN** no heal runs

#### Scenario: Ancestor index
- **GIVEN** the folder has no `.codegraph/codegraph.db` and an ancestor does
- **THEN** no heal runs

#### Scenario: Rebuild fails
- **WHEN** the rebuild fails
- **THEN** the failed build's `-wal`/`-shm` are removed, the backup is restored, and the state is "index failed" with the CLI error and a retry action

#### Scenario: Live lock suppresses healing
- **GIVEN** any live lock
- **THEN** no heal starts

### Requirement: Index failures are recorded with their cause across processes
Every writer failure SHALL be logged once with cwd, operation, error code, exit code and the last stderr lines, and appended as one JSON line to a bounded record inside the project's `.codegraph/` directory (honouring `CODEGRAPH_DIR`). The record SHALL be created only when that directory already exists; otherwise the failure is logged only. The directory name is the same validated value everywhere (the driver's `indexActivity` and the extension's exclusions use the shared helper, not a literal). Appends SHALL be single atomic line writes; bounding SHALL rotate at 64 KB keeping one rotated file, never rewriting in place. Writers SHALL also append a `success` entry after a successful build. The panel and the plugin's job registry SHALL show a failure only while it is newer than the latest success or `lastIndexed`, so a success in another process clears a stale in-memory error.

#### Scenario: Cause is visible
- **WHEN** a writer fails in a session's extension process
- **THEN** the dashboard panel shows its operation, code and stderr tail

#### Scenario: Record is bounded
- **GIVEN** the record is 65,535 bytes
- **WHEN** an entry takes it past 65,536 bytes
- **THEN** the file rotates to one `.1` file and the new entry starts a fresh file

#### Scenario: No directory, no record
- **GIVEN** `.codegraph/` does not exist
- **WHEN** a writer fails
- **THEN** the failure is logged and no directory is created

#### Scenario: Cleared by success elsewhere
- **GIVEN** the plugin holds an error from an earlier job
- **WHEN** the extension's build later succeeds
- **THEN** the panel shows no failure

### Requirement: The plugin loads with its driver
The `codegraph` plugin SHALL load in every supported install shape (checkout, worktree, packaged app) with `@blackbelt-technology/pi-dashboard-codegraph-driver` resolvable.

#### Scenario: Startup resolution
- **WHEN** the plugin loader imports the codegraph plugin
- **THEN** the driver package resolves and no `Cannot find package` error is logged
