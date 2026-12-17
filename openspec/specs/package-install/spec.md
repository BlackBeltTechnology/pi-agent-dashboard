## Purpose

Install, remove, and update pi packages (extensions, skills, themes, prompts) via REST + WebSocket. Surfaces a single-flight server contract with an FIFO client-side queue so multiple rapid clicks survive without orphaned spinners.

## Requirements

### Requirement: Server installs pi packages via PackageManager
The server SHALL expose `POST /api/packages/install` accepting `{ source, scope, cwd? }`. It SHALL use pi's `DefaultPackageManager` to install the package. For `scope: "global"` it installs to `~/.pi/agent/settings.json`. For `scope: "local"` it installs to `<cwd>/.pi/settings.json`. The endpoint SHALL return immediately with an `operationId` and stream progress via WebSocket.

#### Scenario: Install npm package globally
- **WHEN** client sends `POST /api/packages/install` with `{ source: "npm:pi-doom", scope: "global" }`
- **THEN** server calls `packageManager.installAndPersist("npm:pi-doom")` and returns `{ operationId }` with status 202

#### Scenario: Install npm package locally
- **WHEN** client sends `POST /api/packages/install` with `{ source: "npm:pi-tools", scope: "local", cwd: "/path/to/project" }`
- **THEN** server calls `packageManager.installAndPersist("npm:pi-tools", { local: true })` scoped to the given cwd

#### Scenario: Install git package
- **WHEN** client sends `POST /api/packages/install` with `{ source: "git:github.com/user/repo", scope: "global" }`
- **THEN** server installs via git clone and persists to settings

#### Scenario: Concurrent install rejected
- **WHEN** an install/remove/update operation is already running
- **THEN** the server queues the new request and answers `202` with its queue position, never `409`

### Requirement: Server serializes package operations
The server SHALL run at most one package-manager job at a time. A package operation request that arrives while a job runs SHALL be queued and answered `202` with its `operationId` and queue position, never `409` for a busy lock. Queue order, dedupe, cancel and reload rules are in `package-operation-queue`.

#### Scenario: Second operation during active operation
- **WHEN** an install is in progress and another install request arrives
- **THEN** the second request receives `202` with `position: 1` and runs after the first finishes

### Requirement: Package card reflects install state immediately
After a package install, remove, or update operation completes successfully, ALL instances of the installed packages list SHALL refresh automatically. The `useInstalledPackages` hook SHALL listen for `pi-package-event` DOM events and re-fetch the installed packages list when any operation completes with `success: true`.

#### Scenario: Install from browse updates card to installed state
- **WHEN** a package is installed via the Browse Packages section
- **THEN** the PackageCard for that package immediately shows "Installed" status while the success state is shown
- **AND** after the success state clears and the installed list has refreshed, the card is no longer listed on Browse (see `package-browse` "Browse SHALL hide installed packages")
- **AND** no manual page refresh is required

#### Scenario: Uninstall updates card to uninstalled state
- **WHEN** a package is uninstalled from the Installed Packages section
- **THEN** the PackageCard in Browse Packages immediately shows the Install button
- **AND** no manual page refresh is required

#### Scenario: Cross-component state sync
- **WHEN** an install operation is triggered by one component (e.g., GlobalPackagesSection)
- **THEN** other components using `useInstalledPackages` (e.g., PackageBrowser) also update

### Requirement: Client queues package operations FIFO
The client SHALL mirror the server queue. It SHALL POST every operation at once and show it as queued until the server's queue state says otherwise. It SHALL NOT hold operations back, reorder them or retry them. Order is decided by the server only.

#### Scenario: Spinner survives a second click during an active install
- **WHEN** the user clicks Install on package A and, before A completes, clicks Install on package B
- **THEN** A's row keeps its Installing… state until A completes
- **AND** B's row shows Queued until the server starts B

#### Scenario: FIFO order across components
- **WHEN** the user clicks Install on A in the Recommended section and then on B in a folder Packages tab before A completes
- **THEN** the server runs A first, then B, whichever component started each

#### Scenario: Completion advances the queue
- **WHEN** the running job completes, successfully or not
- **THEN** the server starts the next queued job and every browser shows it as Installing…

#### Scenario: Idle queue accepts immediately
- **WHEN** the user clicks Install with nothing running or queued
- **THEN** the row shows Installing… as soon as the server reports the job running

#### Scenario: Reconnect resyncs
- **WHEN** the browser's WebSocket reconnects
- **THEN** the client reads the server queue state and replaces its own pending states with it

### Requirement: Per-source state is shared across components
The client SHALL expose per-source operation state (`idle | queued | running | success | error`) from one source of truth fed by the server queue. Every mounted component, and every browser tab, SHALL show the same state for the same `source`.

#### Scenario: Recommended panel reflects an op started in Packages tab
- **WHEN** an install for `npm:pi-flows` is started from the Packages tab
- **THEN** the matching recommended row shows the same state

#### Scenario: Component unmount does not orphan an op
- **WHEN** the component that started an install unmounts before completion
- **THEN** the job still runs on the server and its completion still refreshes installed lists

#### Scenario: Another browser tab
- **WHEN** an install is started in browser tab A
- **THEN** tab B shows the same row as Queued or Installing…

### Requirement: Duplicate enqueue is a no-op
Enqueueing a package operation identical to one already queued or running (same action, source, scope, folder and, for a move, destination) SHALL NOT create a second job, from any component or browser tab. A different action, scope or folder for the same source SHALL be accepted.

#### Scenario: Double-click on Install button
- **WHEN** the user clicks Install twice in rapid succession
- **THEN** the package is installed exactly once

#### Scenario: Install all overlapping with manual click
- **WHEN** the user clicked Install on A, then picks "Install suggested" or "Install all missing" from the Install menu, which also includes A
- **THEN** A runs exactly once

#### Scenario: Same source, different action is accepted
- **GIVEN** an update of `npm:foo` is queued
- **WHEN** a remove of `npm:foo` is enqueued
- **THEN** both jobs are queued

### Requirement: Recommended Extensions exposes Install-all-missing action
The Recommended section SHALL offer one "Install" menu button in its header whenever any entry is missing. An entry is missing when it is not installed on the current surface (`package-browse` "Browse SHALL hide installed packages"), and it SHALL NOT count as missing while it is listed only for its queue state. The menu SHALL hold two items, each showing its count: "Install suggested" queues every missing required or strongly-suggested entry; "Install all missing" queues every missing entry. Both SHALL queue in manifest order, using each entry's installed scope if present, else the section's scope. Both items SHALL be reachable without expanding "Show all". The header SHALL NOT show a separate "N suggested missing" text. An item SHALL be disabled when nothing it covers is missing or every entry it covers is already queued or running; a disabled item SHALL be `aria-disabled` and show its reason on its own line, referenced by `aria-describedby` (never tooltip-only). The menu button SHALL be hidden when nothing is missing.

#### Scenario: Button enqueues all missing entries
- **GIVEN** 5 strongly-suggested entries, 3 of them not installed on the surface, and 10 optional entries not installed on the surface
- **WHEN** the user opens the Install menu and picks "Install suggested"
- **THEN** 3 installs are queued in manifest order
- **AND** picking "Install all missing" queues all 13 in manifest order

#### Scenario: Install all missing reachable without Show all
- **GIVEN** more recommended entries than the compact list shows
- **WHEN** the list is collapsed
- **THEN** the Install menu still offers "Install all missing" with its count

#### Scenario: Button respects per-entry installed scope
- **WHEN** an entry with `installed.scope === "global"` is queued from a folder-scoped section
- **THEN** its install uses scope `global`

#### Scenario: Button disabled when nothing to do
- **WHEN** every recommended entry is installed on the current surface
- **THEN** the Install menu button is not shown

#### Scenario: Button disabled while batch in flight
- **WHEN** "Install suggested" was picked and every entry it covers is queued or running
- **THEN** the "Install suggested" item is disabled, with a reason line saying its installs are already queued, until a covered entry becomes missing again

#### Scenario: No separate missing-count text
- **WHEN** suggested entries are missing
- **THEN** the section header shows the Install menu button and no "N suggested missing" text

### Requirement: PackageBrowser banner reports queue depth
Browse SHALL NOT show a page-level install banner, a queue summary line or a drain notice. Each row SHALL show its own job state. The run's progress, failures and result SHALL show in the Add-ons strip (see `addons-queue-strip`) and, outside Settings, in the run banner.

#### Scenario: Single in-flight operation, empty queue
- **WHEN** one install runs and none is queued
- **THEN** its row shows Installing, Browse shows no summary line, and the strip reads "Installing <name> · 1 of 1"

#### Scenario: Operation running with queued items
- **WHEN** one install runs and 2 are queued
- **THEN** each row shows its own state (Installing, Queued)
- **AND** Browse shows no `queue-summary` line; the Add-ons strip reads "Installing <name> · 1 of 3 · 2 queued"

#### Scenario: Banner clears when queue empties
- **WHEN** the queue drains
- **THEN** Browse shows no `queue-drain-notice`; the strip asks "Reload all sessions?"

### Requirement: Install confirmation dialog supports scope selection
The `PackageInstallConfirmDialog` SHALL accept the following props in addition to its existing props:

- `scope: "global" | "local"` — currently selected scope (controlled by caller).
- `onScopeChange?: (scope: "global" | "local") => void` — change handler; required when `lockScope` is undefined.
- `lockScope?: "global" | "local"` — when set, the dialog SHALL hide the scope radio and use the locked scope unconditionally.

When `lockScope` is undefined AND `onScopeChange` is provided, the dialog SHALL render a `Local | Global` radio group above the confirm button. Both options SHALL be selectable; the dialog SHALL NOT preflight whether the source is installable in either scope.

When `lockScope` is set OR when `onScopeChange` is not provided, the dialog SHALL NOT render the radio. The dialog SHALL pass the locked-or-static scope to the install action verbatim.

The default selection follows the caller's `scope` prop value.

#### Scenario: Settings caller locks scope to global
- **GIVEN** the dialog is opened from `SettingsPanel` with `lockScope="global"`
- **THEN** the scope radio SHALL NOT be visible
- **AND** confirming SHALL pass `scope: "global"` to the install action

#### Scenario: Pi Resources caller offers radio
- **GIVEN** the dialog is opened from `PiResourcesView` with `onScopeChange` provided and no `lockScope`
- **THEN** the scope radio SHALL be visible with both Local and Global options
- **AND** the default selection SHALL be the value of the `scope` prop
- **AND** the user SHALL be able to switch the selection before confirming

#### Scenario: Confirming with selected scope
- **WHEN** the user picks `Global` and confirms
- **THEN** the install action SHALL receive `scope: "global"` and `cwd: undefined`

- **WHEN** the user picks `Local` and confirms
- **THEN** the install action SHALL receive `scope: "local"` and `cwd: <current cwd>`

### Requirement: The queue carries no package-manager knowledge

The client SHALL NOT encode which package manager performs an install. Its pi-core request body SHALL contain only `{packages: [name]}` — no package-manager field, flag, or hint. The server owns that decision: `detectPackageManager(repoRoot)` resolves `pnpm` when `pnpm-workspace.yaml` or `pnpm-lock.yaml` is present and `npm` otherwise, and the pi-core updater updates a globally installed pi through pi's own `pi update` (npm fallback) and every other target through npm at a resolved install location (npm global prefix, or `~/.pi-dashboard/` for managed installs), never the repo tree.

This keeps the queue correct without modification when the server's package-manager selection changes. The queue's contract is transport plus state: it POSTs a package name and renders whatever the server reports.

#### Scenario: Pi-core request body carries only the package name

- **WHEN** the client requests a pi-core update for `@earendil-works/pi-coding-agent`
- **THEN** the POST body is exactly `{packages: ["@earendil-works/pi-coding-agent"]}`
- **AND** it contains no package-manager field, flag, or hint

#### Scenario: Package-manager choice changing server-side needs no queue change

- **GIVEN** the server switches the install it performs from `npm` to the repo's own package manager
- **WHEN** a pi-core update is requested
- **THEN** the client's request shape and completion handling are unchanged
- **AND** any resulting error text is surfaced verbatim from `results[].error`

### Requirement: Pi-core source key uses a `pi-core:` prefix convention

Pi-core operations SHALL use a `source` string of the form `"pi-core:" + packageName`, where `packageName` is the full scoped npm name from `CORE_PACKAGE_NAMES` in `packages/server/src/pi/pi-core-checker.ts` — e.g. `"pi-core:@earendil-works/pi-coding-agent"`, `"pi-core:@blackbelt-technology/pi-agent-dashboard"`. The prefix is a self-documenting convention; the server queue routes a pi-core update by its endpoint, never by source-string prefix matching.

The prefix SHALL appear as the `source` of the pi-core job in the server queue state and as the per-source key of the client mirror for pi-core operations. Components rendering pi-core rows SHALL look up state using the prefixed source.

#### Scenario: Per-row state lookup uses the prefixed source

- **GIVEN** a pi-core update is running for `@earendil-works/pi-coding-agent`
- **WHEN** the Core sub-group of `UnifiedPackagesSection` calls `operations.statusFor("pi-core:@earendil-works/pi-coding-agent")`
- **THEN** the result is `"running"`

#### Scenario: Source prefix does not collide with extension dispatch

- **GIVEN** an extension whose source string starts with the literal characters `pi-core` exists in the npm registry (hypothetical — actual core package names are scoped, e.g. `@earendil-works/pi-coding-agent`)
- **WHEN** a user installs it via the recommended-extensions panel using `enqueue({source: "npm:pi-core-helper", action: "install", scope: "global"})`
- **THEN** the client POSTs to `/api/packages/install` and the job is a package job
- **AND** the source string `"npm:pi-core-helper"` does NOT match any pi-core op's source string (which always begins with the literal `"pi-core:"`, including the colon), so per-source state lookups stay correct

### Requirement: A click during a running operation enqueues and is visibly queued
No package control SHALL be disabled because some other job runs, including Move, Reset-to-npm and "Reset to published version". A click while a job runs SHALL queue the work, and the row SHALL show Queued with Cancel, then Installing…, then the result. A row whose own job is pending MAY disable its own action button.

#### Scenario: Enqueue while running renders queued, not an error
- **GIVEN** a pi-core update is running
- **WHEN** the user clicks Update on an extension row and Move on another row
- **THEN** neither control was disabled at click time, both rows show Queued, and no busy error is shown

#### Scenario: A queued row reports itself as queued
- **GIVEN** a row's job is queued
- **THEN** the row shows Queued with a Cancel action and a tooltip saying it waits for the running job

#### Scenario: A queued row can be cancelled
- **GIVEN** a row's job is queued
- **WHEN** the user clicks Cancel on it
- **THEN** the job is removed from the server queue and the row returns to its previous state

### Requirement: Queue exposes `isAnyRunning()` for cross-domain UI primitives
`usePackageOperations` SHALL expose `isAnyRunning`, true while the server queue has a running job of any kind, and `cancel(source, action?)`, which cancels the queued package job for that source (and action, when one source has several). No package-row control SHALL be disabled on `isAnyRunning` alone.

#### Scenario: isAnyRunning during pi-core update
- **WHEN** a pi-core update is the running job
- **THEN** `isAnyRunning` is true

#### Scenario: isAnyRunning during extension op
- **WHEN** an extension install, remove, update, move or reset is the running job
- **THEN** `isAnyRunning` is true

#### Scenario: isAnyRunning when idle
- **WHEN** the server queue has no running job
- **THEN** `isAnyRunning` is false

### Requirement: `usePackageOperations` exposes a typed `coreUpdate` helper
`usePackageOperations` SHALL expose `coreUpdate(names)` taking one or more full scoped npm names; it queues one pi-core update job (source `pi-core:<name>` per package). "Update All" SHALL call it once with every updatable name, so headless sessions are swapped once.

#### Scenario: coreUpdate enqueues a pi-core op
- **WHEN** a component calls `coreUpdate("@earendil-works/pi-coding-agent")`
- **THEN** the server queue holds a pi-core update job with source `pi-core:@earendil-works/pi-coding-agent`

#### Scenario: Update All splits into N enqueues
- **WHEN** the user clicks "Update All" with 2 updatable core packages
- **THEN** one pi-core job is queued for both packages and updates them in order
- **AND** headless sessions are swapped once, after both

### Requirement: Successful package operations refresh plugin discovery

When a package operation (`install`, `remove`, `update`) completes with `success: true` and a non-local scope, the server's package-operation completion listener SHALL invoke `refreshPluginDiscovery()` after broadcasting `package_operation_complete`. The HTTP routes SHALL NOT trigger the refresh, because they return before the operation completes.

The refresh SHALL run even when the package has no plugin manifest. In that case the resulting snapshot is unchanged.

#### Scenario: Plugin install triggers refresh and broadcast
- **WHEN** a global install of a package declaring `pi-dashboard-plugin` completes successfully
- **THEN** discovery SHALL be refreshed, the plugin's enabled server entry SHALL be loaded unless its `pi-package` source still lacks a server-trust grant (`dashboard-plugin-loader`), and one `plugins_changed` SHALL be broadcast

#### Scenario: Failed operation does not refresh
- **WHEN** an operation completes with `success: false`
- **THEN** plugin discovery SHALL NOT be refreshed and no `plugins_changed` SHALL be broadcast

### Requirement: Successful local-scope operations rerun local plugin detection

When an operation with `scope: "local"` completes with `success: true`, the listener SHALL NOT refresh discovery; it SHALL rerun local-scope plugin detection only and broadcast one `plugins_changed`.

#### Scenario: Local-scope operation reruns local detection only
- **WHEN** an operation with `scope: "local"` installing a manifest-bearing package into an active session's cwd completes successfully
- **THEN** plugin discovery SHALL NOT be refreshed and no server entry SHALL load
- **AND** one `plugins_changed` SHALL carry the package's `local-detected` row

### Requirement: Updating or removing a loaded plugin reports restartRequired

When a refresh follows a successful `update` or `remove` of a package whose plugin server entry is already loaded, that plugin's status SHALL carry `restartRequired: true` until the server restarts. A plugin installed for the first time SHALL NOT be marked restart-required.

#### Scenario: Update of a loaded plugin
- **WHEN** a loaded plugin is updated through `POST /api/packages/update` and the operation succeeds
- **THEN** the next `plugins_changed` snapshot SHALL contain the plugin with `restartRequired: true`

#### Scenario: First install
- **WHEN** a plugin is installed for the first time
- **THEN** its status SHALL NOT carry `restartRequired: true`

### Requirement: Pi-core update failures keep their own message
The client SHALL read a pi-core update's outcome from its POST response. An unknown package name (`400`) SHALL show the server's message with no retry. An empty `results` array SHALL count as a no-op success. A per-package failure SHALL show that package's `results[].error` verbatim, with no retry.

#### Scenario: Unknown package name
- **WHEN** the POST answers `400` with `{success: false, error: "Unknown package(s): …"}`
- **THEN** the row shows that message and no second POST is made

#### Scenario: Nothing to update
- **WHEN** the POST answers `200` with `results: []`
- **THEN** the row shows no error

#### Scenario: Per-package failure
- **WHEN** the POST answers `200` with `results: [{name, success: false, error: "ERR_PNPM_NO_OFFLINE_TARBALL …"}]`
- **THEN** the row shows that exact error text and no retry is made

### Requirement: Install from a name or URL SHALL confirm before clearing
The install-from-URL field SHALL submit on Enter and on its Install button. Submitting a non-empty value SHALL open the install confirmation dialog. The field SHALL keep its value until the user confirms; Cancel SHALL leave the value in the field.

#### Scenario: Enter opens the confirmation
- **WHEN** the user types `npm:pi-simplify` and presses Enter
- **THEN** the install confirmation dialog opens showing source `npm:pi-simplify`
- **AND** the field still holds `npm:pi-simplify`

#### Scenario: Cancel keeps the text
- **WHEN** the user cancels the confirmation
- **THEN** the dialog closes and the field still holds `npm:pi-simplify`

#### Scenario: Confirm queues and clears
- **WHEN** the user confirms
- **THEN** an install job is queued and the field is cleared
