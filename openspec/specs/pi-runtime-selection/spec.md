# pi-runtime-selection Specification

## Purpose
TBD - created by archiving change select-pi-runtime-install. Update Purpose after archive.

## Requirements

### Requirement: Candidate pi install discovery
The server SHALL enumerate every discoverable pi install location and report each
one's resolved path and version without spawning the binary.

#### Scenario: Enumerate all locations
- **WHEN** `GET /api/pi/installs` is called
- **THEN** the response SHALL contain one entry per candidate location — the
  `bare-import` anchor, the dashboard-managed install, npm-global / `PATH`, the
  repo-root `node_modules` in a dev checkout, and any active override
- **AND** each entry SHALL carry a stable key, a human label, the package
  directory, and the version read from that location's `package.json`

#### Scenario: Each candidate carries per-consumer entry paths
- **WHEN** a candidate is returned
- **THEN** it SHALL carry a spawn entry path and a module entry path in addition
  to its package directory
- **AND** each entry path SHALL be a file, never a directory

#### Scenario: Managed install is located inside node_modules
- **WHEN** the dashboard-managed candidate is enumerated
- **THEN** its version SHALL be read from the pi package inside the managed
  `node_modules` directory, not from the managed root directory itself

#### Scenario: Resolved install outside every known location is still representable
- **WHEN** the strategy chain resolves pi from a location matching no enumerated
  candidate
- **THEN** that resolution SHALL be returned as an additional read-only candidate
  carrying its own version, so the active selection is never versionless

#### Scenario: Version read without spawning pi
- **WHEN** a candidate's version is determined
- **THEN** it SHALL be read from the location's `package.json`
- **AND** no `pi --version` subprocess SHALL be spawned

#### Scenario: Candidate location not present
- **WHEN** a candidate location does not exist on disk
- **THEN** its entry SHALL report a null path and null version rather than being
  omitted from the response

#### Scenario: Floor evaluation per candidate
- **WHEN** a candidate's version is below `piCompatibility.minimum`
- **THEN** its entry SHALL be flagged as not meeting the floor, naming the
  required minimum version

#### Scenario: Candidate whose version cannot be read
- **WHEN** a candidate resolves to an executable with no readable package version
- **THEN** it SHALL be reported with an unknown version rather than omitted
- **AND** it SHALL NOT be flagged as failing the floor
- **AND** it SHALL remain selectable
- **AND** its row SHALL carry an explicit warning that the version is unknown and
  has not been checked against the compatibility floor

### Requirement: Independent selection per consumer
The dashboard SHALL present ONE list of pi installs (Built-in, found on this computer, added by the user) and a single selection that sets BOTH consumers: the `pi` executor spawned for sessions and the `pi-coding-agent` module imported by the server. A collapsed "Advanced" section SHALL let the user choose the server-imports install separately, and only when they choose to.

#### Scenario: One pick sets both consumers
- **WHEN** the user selects a row
- **THEN** both the spawn consumer and the import consumer SHALL be set to that install's spawn entry and module entry

#### Scenario: Built-in is the default
- **WHEN** no selection has been saved
- **THEN** the Built-in row SHALL be selected
- **AND** no override SHALL be written for either consumer

#### Scenario: Splitting the lanes is explicit
- **WHEN** the user opens Advanced and picks a different install for the server imports
- **THEN** only the import consumer SHALL change and the spawn consumer SHALL keep its selection
- **AND** the picker SHALL show that the two differ

#### Scenario: Saved selection is always a selected row
- **WHEN** the picker opens and an override exists for either consumer
- **THEN** the row for that install SHALL be selected, including an install the user added
- **AND** the picker SHALL NOT show Built-in as selected for a path that is pinned

#### Scenario: Pre-existing single-consumer override opens as split
- **WHEN** an override exists for one consumer only
- **THEN** the picker SHALL open with Advanced expanded and the difference shown
- **AND** no selection SHALL be silently overwritten on open

#### Scenario: Selection persists through the tool-override store
- **WHEN** a selection is saved
- **THEN** the spawn choice SHALL be written as the `pi` tool override with the install's spawn entry path, and the import choice as the `pi-coding-agent` tool override with its module entry path
- **AND** choosing Built-in SHALL delete both overrides

#### Scenario: Both consumers are written in one transaction
- **WHEN** a selection covering both consumers is saved
- **THEN** both overrides SHALL be persisted in a single transaction
- **AND** a failure during the write SHALL leave neither consumer changed

#### Scenario: Entries of one install are treated as the same install
- **WHEN** the spawn consumer resolves to an install's executable entry and the import consumer to the same install's module entry
- **THEN** the picker SHALL treat them as one install, because only the package directory identifies it

#### Scenario: Linked selection sets both consumers
- **WHEN** the user selects a row in the single list
- **THEN** both the spawn consumer and the import consumer SHALL be set to that install

#### Scenario: Sync is enabled by default
- **WHEN** the Pi runtime section is opened, no prior selection exists, and both consumers resolve to the same install
- **THEN** the picker SHALL show one selected row and no divergence

#### Scenario: Unconfigured install whose two chains disagree
- **WHEN** no override exists but the two consumers resolve to different installs
- **THEN** the section SHALL open with Advanced expanded and the divergence surfaced
- **AND** it SHALL NOT report the consumers as agreeing

#### Scenario: Unlinked selection permits a mismatch
- **WHEN** the user picks a different install for the server imports under Advanced
- **THEN** only the import consumer SHALL change and the spawn consumer SHALL retain its selection

#### Scenario: Automatic is a selectable choice
- **WHEN** the list is rendered
- **THEN** it SHALL include the Built-in row, which displays the version and location the strategy chain resolves to
- **AND** selecting it SHALL clear both consumers' overrides rather than pinning a path

#### Scenario: Sync state is derived, not stored
- **WHEN** the Pi runtime section is rendered
- **THEN** whether the two consumers agree SHALL be derived from whether they resolve to the same package directory, compared after resolving symlinks
- **AND** no persisted field SHALL record it

#### Scenario: Consumers resolving to different entries of one install are in sync
- **WHEN** the spawn consumer resolves to an install's executable entry and the import consumer resolves to the same install's module entry
- **THEN** the two SHALL be treated as in sync, because the entry paths differ by design and only the package directory identifies the install

#### Scenario: Pre-existing single-consumer override opens diverged
- **WHEN** an override exists for one consumer only, set before this change
- **THEN** the section SHALL open with Advanced expanded and the divergence surfaced
- **AND** no selection SHALL be silently overwritten on open

### Requirement: Divergence is surfaced and never accidental
The dashboard SHALL make a spawn/import version mismatch visible whenever one
exists, and SHALL require a deliberate action to create one.

#### Scenario: Existing divergence is reported
- **WHEN** the spawn consumer and the import consumer resolve to different
  versions
- **THEN** the Pi runtime section SHALL display a divergence banner naming both
  versions and stating that package installs and model lists derive from the
  import side

#### Scenario: Divergence is computed over the two consumers only
- **WHEN** an enumerated install other than the two selected consumers holds a
  different version
- **THEN** that SHALL NOT be reported as consumer divergence
- **AND** any broader install-set divergence reported by the doctor SHALL be
  labelled distinctly from consumer divergence

#### Scenario: Different installs holding the same version still diverge
- **WHEN** the two consumers resolve to different installs that happen to carry
  the same version
- **THEN** they SHALL be reported as diverged
- **AND** the sync state and the divergence surfaces SHALL agree with each other

#### Scenario: Divergence cannot be created from the single list
- **WHEN** a row is picked in the single list and the selection is saved through
  the page Save bar
- **THEN** no such selection SHALL produce a spawn/import mismatch
- **AND** a failure during the write SHALL leave both consumers unchanged rather
  than applying one of them

#### Scenario: Mismatch created outside the picker is detected, not prevented
- **WHEN** a mismatch is introduced by editing the override file directly or by
  the single-tool override route
- **THEN** the picker SHALL surface it as divergence on next read rather than
  claiming the consumers agree

#### Scenario: Mismatch is restated before it is written
- **WHEN** the user picks a server-imports install under Advanced that differs
  from the new-sessions install
- **THEN** the picker SHALL state that the two differ while the change is still
  pending, before the page Save bar writes it

#### Scenario: Divergence is observable outside the UI
- **WHEN** the two consumers resolve to different versions
- **THEN** the divergence SHALL be reported by `/api/health` and by the doctor
  `pi-resolution` module

### Requirement: Below-floor candidates are shown but not selectable
The dashboard SHALL render candidates that fail the compatibility floor, with
the reason, and SHALL refuse to select them. Because `piCompatibility.minimum`
now tracks the pinned runtime in lockstep, a candidate one patch release behind
the pin is below the floor and SHALL be treated exactly like any other
below-floor candidate — shown, reasoned, and unselectable. The floor SHALL NOT
be softened for near-pin candidates.

#### Scenario: Below-floor candidate is disabled with a reason
- **WHEN** a candidate's version is below `piCompatibility.minimum`
- **THEN** its row SHALL render in a disabled state naming the required minimum
  and stating that the bridge extension will not load
- **AND** selecting it SHALL have no effect on either consumer

#### Scenario: Previously-supported pi becomes unselectable after the lockstep raise
- **GIVEN** a machine with a discoverable pi install in the `0.78.x`–`0.84.x`
  range that was selectable before the floor was raised
- **WHEN** `GET /api/pi/installs` is called after the floor moves to the pinned
  version
- **THEN** that candidate SHALL still be enumerated rather than omitted
- **AND** it SHALL be flagged as not meeting the floor, naming the required
  minimum version
- **AND** it SHALL be unselectable

#### Scenario: Unknown-version candidate is still not floor-failed
- **WHEN** a candidate resolves to an executable with no readable package version
- **THEN** the lockstep floor SHALL NOT cause it to be flagged as failing the
  floor
- **AND** it SHALL remain selectable with its existing unknown-version warning

### Requirement: Apply semantics are stated and honoured
A runtime selection SHALL be saved through the Settings page Save bar, not through a button inside the picker. The dashboard SHALL state when a saved change takes effect, separately for each consumer.

#### Scenario: Selecting does not write
- **WHEN** the user selects a row
- **THEN** nothing SHALL be written until the user presses Save
- **AND** Discard SHALL restore the saved selection

#### Scenario: No picker-local Apply or dialog
- **WHEN** the picker is rendered
- **THEN** it SHALL NOT show its own Apply button or a confirmation dialog

#### Scenario: Spawn change does not affect running sessions
- **WHEN** the spawn selection is saved
- **THEN** sessions started afterwards SHALL use the new binary
- **AND** sessions already running SHALL continue on the binary they were spawned with

#### Scenario: Running sessions on the previous version are counted
- **WHEN** the spawn selection is saved and sessions whose version is known are still running on the previous version
- **THEN** the section SHALL report how many sessions are still on it

#### Scenario: Sessions with an unrecorded runtime are reported separately
- **WHEN** running sessions exist whose pi version was never recorded
- **THEN** they SHALL NOT be counted as running the previous version
- **AND** they SHALL be reported separately as sessions with an unknown runtime

#### Scenario: Import change requires a restart
- **WHEN** the import selection is saved
- **THEN** the dashboard SHALL say a server restart is required and offer to perform it

### Requirement: Every spawn mechanism honours the selected runtime
The selected spawn runtime SHALL be used regardless of which spawn mechanism
starts the session.

#### Scenario: tmux sessions use the resolved invocation
- **WHEN** a session is started through the tmux mechanism
- **THEN** the command SHALL invoke the registry-resolved pi argument vector
- **AND** it SHALL NOT rely on the shell's `PATH` to choose the binary

#### Scenario: Resolved invocation is passed without shell interpretation
- **WHEN** the resolved pi invocation or the workspace path contains shell
  metacharacters or spaces
- **THEN** each value SHALL be passed as a single literal argument
- **AND** no additional command SHALL execute

#### Scenario: Node-wrapped invocations keep their interpreter
- **WHEN** the resolved invocation names an interpreter and a script rather than
  a single executable
- **THEN** both SHALL be carried into the spawn
- **AND** the spawn SHALL NOT depend on the script's shebang resolving an
  interpreter from the session's own environment

#### Scenario: Headless and terminal mechanisms are unchanged
- **WHEN** a session is started through the headless or Windows Terminal
  mechanism
- **THEN** it SHALL continue to resolve pi through the tool registry as it does
  today

#### Scenario: WSL sessions resolve pi inside WSL
- **WHEN** a session is started through the WSL-tmux mechanism
- **THEN** pi SHALL be resolved inside the WSL environment rather than from a
  host-resolved path
- **AND** the runtime selection UI SHALL state that WSL sessions use the
  WSL-side pi

### Requirement: Runtime endpoints are network-guarded
The runtime selection endpoints SHALL be guarded exactly as the existing tool
endpoints are.

#### Scenario: Guard applied to runtime routes
- **WHEN** the runtime discovery or selection endpoint is called
- **THEN** it SHALL pass through the same network guard applied to the existing
  tool routes

### Requirement: A persisted selection takes effect without a rescan
A selection written through the runtime endpoint SHALL be reflected by the next
resolution.

#### Scenario: Resolution reflects the new selection immediately
- **WHEN** a selection is persisted through the runtime endpoint
- **THEN** the next resolution of each affected consumer SHALL return the newly
  selected install
- **AND** it SHALL NOT return a previously cached resolution

### Requirement: Overrides are validated before they are written
The server SHALL reject a runtime override path that does not resolve to a usable pi install. It SHALL accept a package folder or either entry file and derive the entry each consumer needs.

#### Scenario: Non-existent path rejected
- **WHEN** an override path that does not exist on disk is submitted
- **THEN** the server SHALL reject the write and report the reason
- **AND** the previously active selection SHALL remain in effect

#### Scenario: Package folder accepted
- **WHEN** a path to a pi package folder is submitted
- **THEN** the server SHALL derive the spawn entry for the `pi` consumer and the module entry for the `pi-coding-agent` consumer

#### Scenario: Wrong entry file for a lane is corrected
- **WHEN** `dist/cli.js` is submitted for the import consumer or `dist/index.js` for the spawn consumer
- **THEN** the server SHALL use the correct entry from the same package directory

#### Scenario: Folder without a pi package rejected
- **WHEN** a folder with no pi package is submitted
- **THEN** the server SHALL reject the write and report "No pi found there"

#### Scenario: Path without a readable package version rejected
- **WHEN** an override path exists but no pi `package.json` version can be read from it and it is not a runnable `pi` executable
- **THEN** the server SHALL reject the write and report the reason

#### Scenario: Directory path rejected
- **WHEN** a path to a directory that is not a pi package folder is submitted for either pi consumer
- **THEN** the server SHALL reject the write and report the reason

### Requirement: Electron hosts are warned before leaving the bundle
The dashboard SHALL warn when a selection points outside the Electron app
bundle, without forbidding it.

#### Scenario: Non-bundled selection on an Electron host
- **WHEN** the dashboard runs as the Electron desktop app and the user selects a
  candidate outside the app bundle
- **THEN** a warning SHALL state that app updates will no longer update pi
- **AND** the selection SHALL remain permitted

### Requirement: The resolved pi runtime is discoverable from Settings → General
Settings → General SHALL render a permanent, read-only summary of the resolved pi runtime, independent of pi version-skew state. The summary SHALL name both consumers — *Sessions spawn* and *Server imports* — with the version each currently resolves to, and SHALL offer an affordance that navigates to the pi runtime picker on Settings → Developer and brings it into view.

The summary SHALL be strictly read-only. It SHALL NOT write `~/.pi/dashboard/tool-overrides.json`, SHALL NOT issue `POST /api/pi/runtime`, and SHALL NOT issue `PUT`/`DELETE /api/tools/:name`. The picker and the Tools section remain the only writers of runtime overrides, and remain adjacent on Settings → Developer.

The summary SHALL source its values from the `piRuntime` shape on `GET /api/health` and SHALL NOT enumerate installs. The summary SHALL NOT initiate `/api/health` polling of its own: the poll is owned by the host panel, whose single polling instance feeds both the summary and the advisory. Because that shape carries versions and divergence only, the summary SHALL NOT label a consumer as automatic versus pinned; that distinction remains the picker's to render. Consumer versions in that shape are nullable; when a consumer's version is unresolved the summary SHALL render an unknown-version fallback (as the picker already does) and SHALL NOT fabricate a value.

Consumer divergence is defined on the realpath'd package directory, not on version equality. When the summary reports a divergence, it SHALL surface the server's `consumerMessage` verbatim alongside both consumers' resolved versions — which may be equal when two different installs hold the same version.

#### Scenario: Healthy pi, no version skew
- **WHEN** the dashboard is running a pi version at or above the recommended version and both consumers resolve to the same install
- **THEN** Settings → General SHALL still render the runtime summary naming both consumers and their shared version
- **AND** the summary SHALL NOT be suppressed by the absence of a version advisory

#### Scenario: Consumers diverge
- **WHEN** `GET /api/health` reports `piRuntime.consumerDiverged === true` with a non-null `consumerMessage`
- **THEN** the summary SHALL surface that message verbatim as a warning alongside both consumer versions
- **AND** this SHALL hold even when both consumers resolve to the same version, divergence being defined on the resolved install (realpath'd package directory), not on version equality

#### Scenario: A consumer version is unresolved
- **WHEN** `piRuntime.spawnVersion` or `piRuntime.moduleVersion` is null
- **THEN** the summary SHALL render an unknown-version fallback for that consumer
- **AND** SHALL NOT crash and SHALL NOT fabricate a version value

#### Scenario: Navigating to the picker
- **WHEN** the user activates the summary's change affordance
- **THEN** the panel SHALL navigate to Settings → Developer through the same rail navigation helper the Save Bar page chips use
- **AND** the pi runtime picker section SHALL be scrolled into view

#### Scenario: Summary performs no writes
- **WHEN** the runtime summary is rendered and the user interacts with it
- **THEN** no request to `POST /api/pi/runtime`, `PUT /api/tools/:name` or `DELETE /api/tools/:name` SHALL be issued from the summary

#### Scenario: Single health poller
- **WHEN** the summary and the version advisory are both rendered on Settings → General
- **THEN** exactly one `/api/health` polling instance SHALL feed both surfaces, owned by the host panel
- **AND** neither the summary nor the advisory SHALL schedule its own polling loop

#### Scenario: Server does not report piRuntime
- **WHEN** `GET /api/health` omits `piRuntime` or returns it as null — an older server, or a current server whose runtime discovery failed
- **THEN** the summary SHALL render nothing and SHALL NOT surface an error

#### Scenario: Health shape is not widened
- **WHEN** the runtime summary is implemented
- **THEN** the `piRuntime` shape on the unauthenticated `GET /api/health` SHALL continue to carry versions and divergence only
- **AND** SHALL NOT gain a filesystem path or a pinned/override indicator

### Requirement: The version advisory links to the picker
When the pi version advisory on Settings → General is rendered — in either of the alert states defined by the `pi-core-version-check` capability — it SHALL offer the same affordance as the permanent summary: navigation to the pi runtime picker on Settings → Developer through the rail navigation helper, with the picker scrolled into view. This requirement governs the affordance only; it SHALL NOT restate the advisory's triggering condition or copy, so the two capabilities cannot diverge at archive time. The advisory SHALL remain conditional per `pi-core-version-check`; the permanent summary is a separate element.

#### Scenario: Advisory in an alert state
- **WHEN** the advisory renders in either its Soft warning or Hard advisory state, as defined by `pi-core-version-check`
- **THEN** it SHALL offer the navigate-to-picker affordance in addition to its existing content

### Requirement: Every server-side use of pi follows the import selection
Every place the server loads `pi-coding-agent` code to run it (the model runtime, the `models.json` validator, the sign-in device-id reader, package resolution and operations, the global package provider load) SHALL resolve the module through the import consumer's selection. No server code path SHALL resolve the package by bare name in a way that bypasses the selection. As today, an import selection takes effect after a server restart (see "Import change requires a restart").

#### Scenario: Model runtime follows the selected install
- **GIVEN** the user selected install B as the import consumer while the dashboard's own dependency is install A, and the server was restarted
- **WHEN** the server creates its model runtime
- **THEN** the runtime SHALL be created from install B and its reported pi version SHALL be B's

#### Scenario: Validator follows the selected install
- **GIVEN** install B is the selected import consumer
- **WHEN** a `models.json` block write is validated
- **THEN** the validator SHALL be loaded from install B

#### Scenario: Automatic keeps today's resolution
- **GIVEN** the import consumer is `Automatic`
- **WHEN** the server creates its model runtime
- **THEN** it SHALL resolve the module through the same strategy chain the tool registry uses today

### Requirement: The server reports the selected pi's version
Every place the server reports or falls back to its own pi version (version-skew detection, the health version, the sign-in registry's version fallback) SHALL read the version of the install the import consumer resolves to.

#### Scenario: Health reports the selected install
- **GIVEN** install B (version 1.12.0) is the selected import consumer and the dashboard's own dependency is install A (version 1.11.0), and the server was restarted
- **WHEN** a client reads the server's pi version
- **THEN** it SHALL be 1.12.0
