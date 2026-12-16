# Spec Delta

## MODIFIED Requirements

### Requirement: Settings panel version section
The Settings panel SHALL include a unified section, headed **Add-ons**, whose Installed tab renders one row per catalog feature (see `addons-feature-catalog`). By default rows SHALL be grouped as **Core**, **Agent + dashboard features**, **Dashboard-only features** and **Agent-only features**; each feature SHALL appear in exactly one group. Rows flagged `dashboardManaged` SHALL NOT render as rows of their own; they appear only as the bridge part of their feature. While no installed-list filter is active every group SHALL render (an empty one shows its empty hint); while a filter is active a group with no matching row SHALL be hidden.

A feature's pi package part installed from a local/git source has a **resolvable published variant** when the server exposes `publishedVariantSource` (the canonical `npm:<name>` or git spec) for it — resolved via `RECOMMENDED_EXTENSIONS` for recommended packages, or an npm-registry lookup by `package.json name` otherwise. Each such package part SHALL render ONE source line in the row details (the installed `local`/`git` path) and a `local` badge whose accessible description names the published target and its available version (`publishedVariantVersion`). The row's `⋮` menu SHALL include one **Reset to published version** item per such part, naming the part when the feature has more than one package; the item's visible label SHALL include the published version when known and omit it (no empty brackets, no placeholder text) when unknown; the badge description likewise omits an unknown version. The row SHALL NOT render a second source line or an inline "Reset to npm" link. The menu item SHALL stay disabled only while that package part's own operation is running or queued; another running or queued job SHALL NOT disable it: confirming it queues the reset in the server package queue.

The reset action SHALL be gated behind a confirmation dialog whose copy states that the local checkout *link* (not the on-disk files) is discarded and the published version installed, naming the exact published target. When `publishedVariantSource` is absent the part SHALL render a single source line, no `local`-override description and NO reset action.

The reset action SHALL NOT alter the existing Update, Uninstall, or Move affordances on any row, and plain npm-installed parts SHALL be unchanged.

#### Scenario: Dual source lines + reset on a row with a published variant
- **WHEN** a feature's local/git package has a `publishedVariantSource`
- **THEN** the row details SHALL show the installed path as that part's only source line
- **AND** the row SHALL render a `local` badge whose description names the published target and its available version
- **AND** SHALL offer a "Reset to published version" `⋮`-menu item
- **AND** SHALL NOT render an inline "Reset to npm" link

#### Scenario: Non-recommended local row resolved by npm-name lookup
- **WHEN** a non-recommended local package's `package.json name` resolves to a published npm package (surfaced as `publishedVariantSource`)
- **THEN** the row SHALL surface the `local` badge description and the menu reset action, identically to a recommended override

#### Scenario: Two local parts in one feature
- **WHEN** a feature has two local package parts, each with a `publishedVariantSource`
- **THEN** the `⋮` menu SHALL offer two reset items, each naming its package

#### Scenario: No reset without a resolvable published variant
- **WHEN** a local/git package has no `publishedVariantSource` on the wire
- **THEN** the part SHALL render a single source line and SHALL NOT render a reset action

#### Scenario: Plain npm rows unchanged
- **WHEN** a feature's package is installed from an `npm:` source
- **THEN** it SHALL render a single source line with no `local` badge and no reset action

#### Scenario: Confirmation required before reset
- **WHEN** the user selects the "Reset to published version" menu item
- **THEN** a confirmation dialog SHALL appear naming the discarded local/git link and the exact published target
- **AND** the reset SHALL run only after explicit confirmation

#### Scenario: Reset disabled while another operation runs
- **WHEN** another package job or a pi-core update is running
- **THEN** the "Reset to published version" menu item SHALL stay enabled
- **AND** confirming it SHALL queue the reset, and the part SHALL show it as Queued

#### Scenario: Dashboard-managed rows are excluded
- **WHEN** an installed row carries `dashboardManaged: true`
- **THEN** it SHALL NOT render as a row of its own in any group

#### Scenario: Default grouping by kind
- **WHEN** the Installed tab renders with default grouping
- **THEN** rows SHALL appear under Core, Agent + dashboard features, Dashboard-only features and Agent-only features, each feature once

### Requirement: Pi-core update state survives component unmount

The Core sub-group of `UnifiedPackagesSection` SHALL render the in-flight state of pi-core updates by reading the client mirror of the server package queue (`usePackageOperations`), not from component-local React state. Navigation away from `Settings → Pi Ecosystem` (causing `UnifiedPackagesSection` to unmount) followed by navigation back (causing it to remount) SHALL NOT reset the in-flight state.

This requirement closes a UX bug in which an update started on a core package would render a working spinner for several seconds, then revert to an enabled "Update" button after the user navigated away and back. Clicking the apparently-idle button produced a 409 `PackageOperationBusyError` (red error text directly under the button) because the original update was still running on the server. The fix is to route pi-core operations through the existing `packageQueue` singleton instead of keeping the state in `useState`.

#### Scenario: Update spinner survives unmount/remount

- **GIVEN** the user clicked Update on the `pi (core agent)` row (display name for `@earendil-works/pi-coding-agent`) in `Settings → Pi Ecosystem`
- **AND** the row is rendering its busy state (spinner + progress message)
- **WHEN** the user navigates to a different sidebar entry, causing `UnifiedPackagesSection` to unmount
- **AND** later navigates back to Settings, causing `UnifiedPackagesSection` to remount
- **THEN** the pi row SHALL render its busy state again (spinner + the most-recent progress message)
- **AND** the row's Update button SHALL NOT be clickable

#### Scenario: Progress events received while component is unmounted are visible on remount

- **GIVEN** the user has started a pi-core update for `@earendil-works/pi-coding-agent` and unmounted the component
- **WHEN** a `pi_core_update_progress` event arrives via WebSocket while the component is unmounted
- **THEN** the mirror SHALL update the running job's message
- **AND** when the component remounts, the row SHALL display the most-recent message via `operations.operation.message` (when `runningSource === "pi-core:" + pkg.name`, e.g. `"pi-core:@earendil-works/pi-coding-agent"`)

#### Scenario: Completion finalizes state regardless of mount status

- **WHEN** a pi-core update's POST resolves with success while the component is unmounted
- **THEN** the mirror records the pi-core job's terminal success for `"pi-core:" + name`
- **AND** the next mount of `UnifiedPackagesSection` renders the row in its post-completion state (typically idle, possibly with a transient success indicator)

### Requirement: Core sub-group rows read from `usePackageOperations`

The Core sub-group of `UnifiedPackagesSection` SHALL NOT maintain `coreUpdating`, `coreProgress`, or `coreErrors` in component-local `useState`. The Core sub-group SHALL NOT register its own `pi-core-event` `addEventListener` for in-flight tracking. The component SHALL read state via `usePackageOperations(scope: "global")` and render `<PackageRow>` props using the hook's `runningSource`, `operation.message`, `statusFor("pi-core:" + name)`, and `messageFor("pi-core:" + name)` accessors — identical to how the Recommended-Extensions and Other-Packages sub-groups already work for their rows.

The Core sub-group's "Update Individual" `onUpdate` SHALL call `operations.coreUpdate(name)`. The Core sub-group's "Update All" `onClick` SHALL invoke `operations.coreUpdate` once with every updatable name, so all core packages update in one pi-core job with one runtime swap.

The version-list refresh after completion (currently the inline `refresh(true)` call) is independently driven by `usePiCoreVersions`'s existing `pi-core-event` listener and SHALL remain in place — it is not affected by this change.

#### Scenario: Core row Update button calls coreUpdate

- **WHEN** the user clicks Update on the `pi (core agent)` Core row (whose `pkg.name` is `@earendil-works/pi-coding-agent`)
- **THEN** the component invokes `operations.coreUpdate("@earendil-works/pi-coding-agent")`
- **AND** the client POSTs `/api/pi-core/update` with `{packages: ["@earendil-works/pi-coding-agent"]}`

#### Scenario: Core row reads busy from runningSource

- **WHEN** the mirrored server queue's running job has source `"pi-core:@earendil-works/pi-coding-agent"`
- **THEN** the `pi (core agent)` row renders `busy = true` and shows the in-flight progress message

#### Scenario: Core row reads error from queue's per-source map

- **WHEN** a pi-core update for `@earendil-works/pi-coding-agent` fails and the mirror records its error for `"pi-core:@earendil-works/pi-coding-agent"`
- **THEN** the `pi (core agent)` row renders the error text underneath
- **AND** the row's Update button is enabled again (the error is sticky until the next enqueue, matching today's behavior)

#### Scenario: Update All produces serialized per-row state

- **GIVEN** the user clicks Update All with 2 updatable Core packages
- **THEN** one pi-core job updates both packages in order
- **AND** each row shows running while its package updates and queued before that
- **AND** headless sessions are swapped once, after both
