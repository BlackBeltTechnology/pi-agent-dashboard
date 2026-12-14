# codegraph-project-config Specification

## Purpose
Lets each project decide what its CodeGraph contains, through a committed repo-root `codegraph.json`, created from marker-based presets and shared by `project-init` and the Code graph panel wizard.

## Requirements

### Requirement: Project config is a committed repo-root codegraph.json
The system SHALL store a project's CodeGraph scope only in `<root>/codegraph.json`. The wizard edits CodeGraph's `exclude`, `include` and `deprioritize` arrays and SHALL preserve every other key of an existing file byte-for-meaning on save (`extensions`, `webRoot`, `includeIgnored` and any future key). The system SHALL NOT keep a dashboard-side or uncommitted copy and SHALL NOT add a local override layer.

#### Scenario: Config written to repo root
- **WHEN** a config is saved for a project
- **THEN** exactly `<root>/codegraph.json` is written and no other config store is created

#### Scenario: Unknown keys survive a save
- **GIVEN** `codegraph.json` contains `extensions` and `webRoot`
- **WHEN** the wizard saves new `exclude` entries
- **THEN** `extensions` and `webRoot` are unchanged in the written file

#### Scenario: Missing config keeps defaults
- **GIVEN** a project with no `codegraph.json`
- **WHEN** it is indexed
- **THEN** CodeGraph's built-in skips and `.gitignore` apply and indexing is not blocked

### Requirement: Presets are resolved from marker files
`codegraph-driver` SHALL resolve a preset from marker files at the project root: a workspace marker (`pnpm-workspace.yaml`, `package.json` `workspaces`, Cargo `[workspace]`) gives Monorepo; `package.json` gives Node/TS; `pyproject.toml`, `requirements.txt` or `setup.py` gives Python; anything else gives an empty preset. A preset SHALL only propose conservative entries that exist in the project: `exclude` for conventional generated folders CodeGraph does not already skip by default (for example `playwright-report/`; Python: `htmlcov/`), and `deprioritize` for conventional helper folders it does not already deprioritize (`scripts/`, `tools/`). A test SHALL assert no preset entry duplicates CodeGraph's built-in skips or deprioritizations of the installed version. Nothing is written until validated and saved. The driver SHALL NOT depend on `packages/extension`. Cargo `[workspace]` detection MAY be a line match, with no TOML dependency.

#### Scenario: Monorepo preset
- **GIVEN** `pnpm-workspace.yaml` exists
- **THEN** the Monorepo preset is proposed

#### Scenario: Unknown stack
- **WHEN** no marker matches
- **THEN** an empty preset is proposed and the lists remain editable

### Requirement: Dry scan gives approximate per-folder counts
The driver SHALL provide a dry scan returning candidate file counts per top-level folder and per folder named by a pattern, for the current patterns without writing an index. Counts SHALL be labelled approximate in the UI: they cover tracked and untracked-not-ignored source files after the patterns, and `include` entries (gitignore-style patterns, not paths) are matched against the ignored-file list (`git ls-files -o -i --exclude-standard`); built-in skipped directories are never counted and `exclude` wins over `include`. Exact counts come from `codegraph status` after indexing. The scan SHALL spawn git through the driver's `spawn.ts`, SHALL reject patterns that escape the root (`..`, absolute), SHALL NOT follow symlinks, and SHALL cap the scan at 100,000 entries or 5 s, returning partial counts flagged truncated.

#### Scenario: Counts reflect exclude
- **WHEN** `openspec/changes/` is added to `exclude` and the scan is re-run
- **THEN** that folder's count drops to 0 and other folders are unchanged

#### Scenario: Include counts ignored paths
- **GIVEN** a gitignored folder listed under `include`
- **WHEN** the scan runs
- **THEN** that folder's count is non-zero

### Requirement: Config is validated and written safely
The driver SHALL validate strictly the keys a save changes (`exclude`, `include`, `deprioritize`: arrays of non-empty strings) and SHALL preserve every untouched key verbatim without validating it, so a hand-edited file CodeGraph tolerates is never blocked from a save. It SHALL refuse to write outside the project root. An existing `codegraph.json` SHALL NOT be overwritten without `overwrite: true` in the request, a save SHALL replace the file atomically, and reading SHALL refuse a symlinked file.

#### Scenario: Invalid pattern rejected
- **WHEN** `exclude` contains an empty string
- **THEN** validation fails with a message naming the field and nothing is written

#### Scenario: Path escape refused
- **WHEN** the target root resolves outside the project directory
- **THEN** the write is refused

#### Scenario: Existing file protected
- **GIVEN** `codegraph.json` exists
- **WHEN** a write is requested without overwrite confirmation
- **THEN** the file is left unchanged

### Requirement: Panel wizard for existing projects
The Code graph panel SHALL offer a wizard (first setup or "Reconfigure") showing the preset, approximate counts and editable lists, then saving `codegraph.json` (PUT) and starting the folder's `init` job (`POST /api/codegraph/init`) (which picks `init` or `index` from the folder's status) through the job registry, so status and errors are polled as for any job. When no binary resolves, the existing blocker stays the only content and the wizard is not offered.

#### Scenario: Save starts a build
- **WHEN** the user saves in the wizard on a never-indexed folder
- **THEN** `codegraph.json` is written and an `init` job is queued, not a bare `index`

#### Scenario: Reconfigure re-indexes
- **GIVEN** an indexed folder
- **WHEN** the user saves changed lists
- **THEN** a full rebuild job is queued

#### Scenario: Index owned by another process
- **GIVEN** a long-lived CodeGraph writer owns the index
- **WHEN** the user saves
- **THEN** the config is written, no job starts, and the panel says the rebuild must wait for that process

#### Scenario: Binary missing
- **GIVEN** no binary resolves
- **THEN** the folder dialog shows the install blocker and no wizard

#### Scenario: Existing file
- **GIVEN** `codegraph.json` exists and `overwrite` is absent
- **WHEN** PUT is called
- **THEN** it answers 409 `exists` and the file is unchanged

### Requirement: Config routes are registered in the route-tier table
Every new config route SHALL be declared in `packages/shared/src/route-tiers.ts`: `GET /api/codegraph/config` and `GET /api/codegraph/config/preset` at `observe`, `POST /api/codegraph/config/scan` and `PUT /api/codegraph/config` at `operate`. `PUT` writes the file only and never starts a job. `cwd` SHALL pass the same admission check as the existing codegraph routes; Like the existing routes, every route takes `cwd` in the query (URL-encoded); PUT and scan carry only data in the JSON body.

#### Scenario: Read-only token cannot scan
- **WHEN** a token with only `observe` calls the scan route
- **THEN** it is refused

#### Scenario: Tier completeness
- **WHEN** the route-tier completeness test runs
- **THEN** every `/api/codegraph/config*` route has a declared tier
