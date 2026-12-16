# Spec Delta

## MODIFIED Requirements

### Requirement: Server serializes package operations
The server SHALL run at most one package-manager job at a time. A package operation request that arrives while a job runs SHALL be queued and answered `202` with its `operationId` and queue position, never `409` for a busy lock. Queue order, dedupe, cancel and reload rules are in `package-operation-queue`.

#### Scenario: Second operation during active operation
- **WHEN** an install is in progress and another install request arrives
- **THEN** the second request receives `202` with `position: 1` and runs after the first finishes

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
- **WHEN** the user clicked Install on A, then clicks "Install N suggested" or "Install all missing", which also includes A
- **THEN** A runs exactly once

#### Scenario: Same source, different action is accepted
- **GIVEN** an update of `npm:foo` is queued
- **WHEN** a remove of `npm:foo` is enqueued
- **THEN** both jobs are queued

### Requirement: Recommended Extensions exposes Install-all-missing action
The Recommended section SHALL offer "Install N suggested", which queues every strongly-suggested entry that is not active in pi, in manifest order, using each entry's installed scope if present, else the section's scope. "Show all" SHALL also offer installing every missing entry. Each button SHALL be disabled when nothing it covers is missing or every missing entry is already queued or running.

#### Scenario: Button enqueues all missing entries
- **GIVEN** 5 strongly-suggested entries, 3 of them inactive, and 10 inactive optional entries
- **WHEN** the user clicks "Install 3 suggested"
- **THEN** 3 installs are queued in manifest order
- **AND** under "Show all", "Install all missing" queues all 13 in manifest order

#### Scenario: Button respects per-entry installed scope
- **WHEN** an entry with `installed.scope === "global"` is queued from a folder-scoped section
- **THEN** its install uses scope `global`

#### Scenario: Button disabled when nothing to do
- **WHEN** every strongly-suggested entry is active
- **THEN** "Install N suggested" is hidden or disabled with a tooltip saying nothing is missing

#### Scenario: Button disabled while batch in flight
- **WHEN** "Install N suggested" was clicked and every entry it covers is queued or running
- **THEN** the button is disabled until a covered entry becomes missing again

### Requirement: PackageBrowser banner reports queue depth
Browse SHALL NOT show a page-level install banner. Each row SHALL show its own job state. When jobs are queued, the Browse tab SHALL show a one-line summary near the search box ("Installing <name> · N queued"). When the queue drains it SHALL briefly report how many sessions reloaded and how many will reload after their turn.

#### Scenario: Single in-flight operation, empty queue
- **WHEN** one install runs and none is queued
- **THEN** the summary reads "Installing <name>" with no queue suffix

#### Scenario: Operation running with queued items
- **WHEN** one install runs and 2 are queued
- **THEN** the summary reads "Installing <name> · 2 queued" and each row shows its own state

#### Scenario: Banner clears when queue empties
- **WHEN** the queue drains with 2 sessions reloaded and 1 deferred
- **THEN** a short notice says 2 sessions reloaded and 1 reloads after its turn, then hides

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

## ADDED Requirements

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

## REMOVED Requirements

### Requirement: Queue retries once on 409 PackageOperationBusy
**Reason**: The server queues instead of answering 409 for a busy lock, so there is nothing to retry.
**Migration**: None for callers. Scripts that handled 409 now receive 202 with a queue position.

### Requirement: Queue matches completion regardless of POST/WS arrival order
**Reason**: The client no longer holds an in-flight operation to match. Rows read the server queue state and `package_operation_complete` keyed by job id and source.
**Migration**: Completion and progress are matched by `operationId` or `source` against the mirrored server state; the race window disappears because the state does not depend on the POST response.

### Requirement: Package queue dispatches by operation kind
**Reason**: The client no longer dispatches or holds operations back; it POSTs each request at once and mirrors the server queue.
**Migration**: `coreUpdate` still POSTs `/api/pi-core/update` with `{packages: [name]}`; its completion still comes from the POST response (`pi-core-version-ui`), and the server queue shows it as `pi-core:<name>` while it waits or runs.

### Requirement: Only the busy lock produces a 409; other failures keep their own message
**Reason**: There is no busy-lock 409 any more, so the busy row of the table is gone.
**Migration**: The non-busy rules carry over unchanged in the pi-core POST response: an unknown package name is still `400` with its own message and no retry, an empty result is still a no-op success, and a per-package failure still reaches the row with its own error text from `results[].error`.

### Requirement: Package queue subscribes to both `pi-package-event` and `pi-core-event`
**Reason**: Rows follow the server queue state; progress is no longer matched against a client-held running op.
**Migration**: `pi_core_update_progress` and `package_progress` still update the running job's message in the mirror; `usePiCoreVersions` keeps listening to `pi_core_update_complete` for its version refresh.

### Requirement: Cross-kind ops are serialized by the queue
**Reason**: Superseded by `package-operation-queue` "The server SHALL queue package jobs instead of refusing them" (order across job kinds).
**Migration**: None.

### Requirement: Enqueue dedupes on the (source, action) pair
**Reason**: Merged into "Duplicate enqueue is a no-op", which now states the identity rule (action, source, scope, folder, move destination).
**Migration**: None.

### Requirement: The queue drains strictly FIFO in enqueue order
**Reason**: Order is a server guarantee, stated in `package-operation-queue`.
**Migration**: None.

### Requirement: Move and Reset-to-npm are the only controls disabled while busy
**Reason**: Move and Reset-to-npm now queue like every other package job, so they need not be disabled on package rows.
**Migration**: The `locked` state and its tooltip are removed; Move, Reset-to-npm and "Reset to published version" show Queued.
