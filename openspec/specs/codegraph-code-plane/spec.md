# codegraph-code-plane Specification

## Purpose
TBD - created by archiving change add-codegraph-code-plane. Update Purpose after archive.

## Requirements

### Requirement: Standalone package family, kb untouched

The code plane SHALL ship as its own package family — `codegraph-driver` (pure
CLI adapter, no pi imports), `codegraph-extension` (pi extension), and
`codegraph-plugin` (dashboard UI) — mirroring kb's core/extension/plugin shape.
Neither `packages/kb` nor `packages/kb-extension` is modified, and the family
has no dependency on the kb packages.

#### Scenario: kb packages are not modified

- **WHEN** this change is implemented
- **THEN** `packages/kb` and `packages/kb-extension` gain no new code, no new
  dependency, and no new tool or hook
- **AND** the new `codegraph-*` packages do not depend on `packages/kb` or
  `packages/kb-extension`

#### Scenario: Pure driver is testable without pi

- **WHEN** the `codegraph-driver` package is tested
- **THEN** its spawn/parse/presence logic runs with no pi runtime imports, and
  is consumed by both `codegraph-extension` and the `codegraph-plugin` server
  API

### Requirement: Code-plane passthrough tool

`codegraph-extension` SHALL register a native tool `codegraph_explore` that
answers code-structure queries by shelling out to the local CodeGraph CLI (via
`codegraph-driver`) and passing its result through.

#### Scenario: Code-structure query returns CodeGraph result

- **WHEN** an agent calls `codegraph_explore` with a query and the `codegraph`
  binary resolves on any ladder rung and the cwd has a ready `.codegraph/` index
- **THEN** the driver spawns the CodeGraph CLI (`explore` emits plain text —
  there is no JSON mode; only `status` is parsed as JSON), and the tool returns
  its code-plane result (verbatim source, call flow, blast radius) as text
- **AND** the kb store and kb tools are not invoked

#### Scenario: Query text cannot inject shell

- **WHEN** a query contains shell metacharacters
- **THEN** the CLI is spawned with an argument vector (no shell interpolation)
  so the query text cannot alter the executed command

### Requirement: Lazy per-worktree lifecycle, no daemon

`codegraph-extension` SHALL manage a per-cwd CodeGraph index in pull mode with
CodeGraph's watcher daemon disabled, mirroring kb's lazy reindex model rather
than running a background process.

#### Scenario: Cold-start starts a background index build

- **WHEN** `codegraph_explore` is called in a cwd with no ready `.codegraph/`
  index (absent, or left incomplete by an interrupted build) and the binary
  resolves
- **THEN** the tool returns built-in-tools guidance immediately AND schedules
  `codegraph init <cwd>` once as a background job
- **AND** the tool call never blocks on the full-repo parse

#### Scenario: Concurrent explores do not start duplicate builds

- **WHEN** `codegraph_explore` is called again in a cwd whose background `init`
  is still running
- **THEN** no second `init` is spawned for that cwd and the call returns
  guidance, so two builds can never race the same SQLite index

#### Scenario: Source-file write triggers a debounced sync

- **WHEN** a source file (non-`.md`) is written in the cwd
- **THEN** `codegraph-extension`'s own `tool_result` write-hook schedules a
  debounced `codegraph sync <cwd>` for that cwd
- **AND** `packages/kb-extension`'s markdown reindex hook is unchanged

#### Scenario: Index and machine-generated writes never retrigger a sync

- **WHEN** a write lands under `.codegraph/`, `.git/`, `node_modules/`, or a
  build-output directory in the cwd
- **THEN** the write-hook ignores it and schedules no `sync`, so CodeGraph's own
  database writes cannot feed back into the hook that produced them

#### Scenario: Watcher daemon is not spawned

- **WHEN** the extension invokes CodeGraph
- **THEN** it runs with the watcher disabled (`CODEGRAPH_NO_DAEMON=1`) so no
  background process is created; freshness comes from cold-start init,
  write-hook sync, and per-query reconciliation

#### Scenario: Each worktree owns its index

- **WHEN** two worktrees of the same repo are used
- **THEN** each has its own `.codegraph/` index keyed by its path, and
  `.codegraph/` is gitignored

#### Scenario: Writers for one worktree are serialized

- **WHEN** a `sync` or freshness reconcile is requested for a cwd whose `init`
  is still running
- **THEN** it waits or coalesces rather than spawning a second concurrent
  writer, because the no-daemon mode permits only one writer per project
- **AND** writers for different cwds still proceed concurrently

#### Scenario: A stale writer lock is recovered, not fatal

- **WHEN** an operation finds a writer lock left behind by an interrupted run
- **THEN** the driver detects it and recovers, so the worktree is usable again
  instead of failing every later operation

#### Scenario: An interrupted build is not served as a complete index

- **WHEN** `init` is interrupted, leaving `.codegraph/` present but incomplete
- **THEN** readiness is judged by `codegraph status` rather than directory
  existence, and the partial index is reported not-ready

### Requirement: Binary resolution ladder and fallback install

`codegraph-driver` SHALL resolve the `codegraph` binary through an ordered
ladder so one driver works on PATH or self-installed (no binary is bundled in
Electron — the per-arch prebuilts are ~300 MB unpacked each, see design D9).
The ladder is: (1) `CODEGRAPH_BIN` override, (2) `PATH`, (3) the npm global
prefix, (4) none. When no binary is resolved, the plugin SHALL offer an
actionable install.

#### Scenario: Override preferred over PATH

- **WHEN** `CODEGRAPH_BIN` names a valid CodeGraph binary and another
  `codegraph` is on `PATH`
- **THEN** the driver resolves the override

#### Scenario: PATH binary used

- **WHEN** no override exists but `codegraph` is on `PATH`
- **THEN** the driver resolves the PATH binary

#### Scenario: A resolved binary is validated before it is trusted

- **WHEN** the ladder resolves a candidate on any rung
- **THEN** the driver verifies it is really CodeGraph (a bounded `version`
  probe) before use, and a candidate that fails the probe is skipped in favour
  of the next rung rather than executed for queries

#### Scenario: Install action when no binary resolves

- **WHEN** the resolution ladder finds no binary and the user triggers the
  global settings surface's install action
- **THEN** the server runs `npm install -g @colbymchenry/codegraph@<pin>` and
  re-probes presence, and the surface reflects the new state

#### Scenario: A failed install reports why, and never half-succeeds

- **WHEN** the install cannot complete — npm is absent, the global prefix is not
  writable (`EACCES`), or the newly installed bin directory is not on the
  expected npm-prefix location, so the npm-prefix re-probe still fails
- **THEN** the action surfaces the specific reason and the state stays
  "not installed"; it never reports success on an unresolvable binary

#### Scenario: Packaged app does not mutate its own bundle

- **WHEN** the install action runs inside a packaged Electron app
- **THEN** it installs to a writable user-scoped prefix and never writes inside
  the signed application bundle

### Requirement: A failed run is reported as failure, not absence

The driver SHALL distinguish "no binary resolved" from "the binary ran and
failed", so a real failure is never reported as CodeGraph being uninstalled.

#### Scenario: A ran-and-failed command is not reported as absence

- **WHEN** a resolved binary exits non-zero (malformed query, writer lock held,
  corrupt index)
- **THEN** the driver returns a typed error distinct from "unavailable", and the
  agent is not told to fall back as though CodeGraph were not installed
- **AND** it still does not throw into agent context

### Requirement: Graceful degradation when CodeGraph is absent

The family SHALL never introduce a hard dependency. When CodeGraph is
unavailable the passthrough tool returns guidance to use built-in tools and
performs no code-plane lookup.

#### Scenario: Binary not installed

- **WHEN** `codegraph_explore` is called and no binary resolves on any ladder
  rung (not merely absent from `PATH` — an overridden or self-installed
  binary resolves with `PATH` empty)
- **THEN** the tool returns a clean message telling the agent to use built-in
  tools (grep/Read), and does not error

#### Scenario: No index for this cwd

- **WHEN** `codegraph_explore` is called and the cwd has no ready `.codegraph/`
  index
- **THEN** the tool returns guidance to use built-in tools and does not error
- **AND** once the background `init` for that cwd completes, a later query is
  served from the index

### Requirement: Opt-in Docker carry with telemetry disabled

The Docker image SHALL default to no CodeGraph and carry a pinned binary only
when built with the opt-in build-arg, with telemetry disabled.

#### Scenario: Default image carries no CodeGraph

- **WHEN** the image is built without the opt-in build-arg
- **THEN** no `codegraph` binary is installed and the plane is a clean no-op

#### Scenario: Opt-in image carries a pinned binary with telemetry off

- **WHEN** the image is built with the opt-in build-arg
- **THEN** a pinned `codegraph` version is installed, resolves on the ladder's
  PATH rung, and emits no outbound telemetry

### Requirement: Docs-first routing guidance

The root `AGENTS.md` docs-first gate SHALL carry a row routing code-structure
questions to `codegraph_explore`, symmetric with the existing `kb_search` rows,
so the "one surface" is guidance rather than a routing classifier.

#### Scenario: Guidance row present

- **WHEN** the docs-first gate table is read
- **THEN** it contains a row directing code-structure / "who calls X" / blast
  radius questions to `codegraph_explore`, and docs / "where is X documented"
  questions to `kb_search`

### Requirement: Dashboard settings and health UI, split by scope

`codegraph-plugin` SHALL render host-global binary facts on the global plugin
settings surface and per-worktree index facts on the folder surface, backed by
the shared `codegraph-driver` through a server API. The folder surface MAY state
the binary *outcome* read-only — it has to explain why its own actions are
disabled — but MUST NOT render the ladder, the resolved path/version, or the
install action; those are global-only. The global surface renders no
per-worktree state.

#### Scenario: Global surface owns the binary

- **WHEN** `/settings/plugins/codegraph` is opened
- **THEN** it shows the resolution ladder, the resolved binary path and version,
  and the install action
- **AND** it shows no per-worktree index state

#### Scenario: Folder surface owns the index

- **WHEN** the folder CodeGraph dialog is opened for a worktree
- **THEN** it shows that worktree's index health/freshness (from `codegraph
  status`), a force-reindex control, a ONE-LINE binary outcome, and a
  `Manage in Settings →` deep link
- **AND** it does not render the resolution ladder

#### Scenario: Folder surface blocks when no binary resolves

- **WHEN** the folder dialog is opened and no binary resolves on any rung
- **THEN** the index section is replaced by a blocker whose only action is the
  global one, the folder's own actions are disabled, and no install action is
  offered on the folder surface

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
