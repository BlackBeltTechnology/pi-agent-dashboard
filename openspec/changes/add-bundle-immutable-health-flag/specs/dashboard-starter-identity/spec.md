# dashboard-starter-identity — delta

## ADDED Requirements

### Requirement: `bundleImmutable` derived property on /api/health

`GET /api/health` SHALL include `bundleImmutable: boolean`. Contract: `true` iff the running install has no supported in-place per-package install/update target for pi-core packages. It is descriptive: it SHALL NOT by itself make an update route refuse a request. The value SHALL be `computeBundleImmutable(parseLaunchSource(process.env))`. It is orthogonal to `runtime.updatable` (runtime-overlay updates) and SHALL NOT be derived from it.

#### Scenario: Electron starter yields immutable bundle

- **WHEN** a client requests `GET /api/health` against a server whose `DASHBOARD_STARTER === "Electron"`
- **THEN** the response body SHALL include `bundleImmutable: true`
- **AND** SHALL include `launchSource: "electron"`
- **AND** SHALL NOT include a `starter` field

#### Scenario: Electron with an updatable runtime stays immutable

- **WHEN** the Electron starter runs AND `runtime.updatable === true` (bundled or overlay origin)
- **THEN** `bundleImmutable` SHALL be `true`
- **AND** per-package pi-core update controls SHALL remain hidden

#### Scenario: Bridge starter yields mutable bundle

- **WHEN** a client requests `GET /api/health` against a server whose `DASHBOARD_STARTER === "Bridge"`
- **THEN** the response body SHALL include `bundleImmutable: false`
- **AND** SHALL include `launchSource: "bridge"`

#### Scenario: Standalone starter yields mutable bundle

- **WHEN** a client requests `GET /api/health` against a server whose `DASHBOARD_STARTER === "Standalone"` or unset
- **THEN** the response body SHALL include `bundleImmutable: false`
- **AND** SHALL include `launchSource: "standalone"`

#### Scenario: Field is additive — older clients unaffected

- **WHEN** a client that does not read `bundleImmutable` requests `GET /api/health`
- **THEN** all pre-existing fields SHALL be present with their existing semantics

### Requirement: `computeBundleImmutable` pure helper

`packages/shared/src/dashboard-starter.ts` SHALL export `computeBundleImmutable(launchSource: LaunchSource): boolean` over the flat-string `LaunchSource`. It SHALL be pure and deterministic. A new immutable transport adds a `LaunchSource` value plus a case here. It is the single derivation point for `bundleImmutable`; server code SHALL NOT inline the equality to decide per-package mutability. Electron-orchestration code MAY keep comparing `launchSource`.

#### Scenario: Helper maps every launch source

- **WHEN** `computeBundleImmutable` is called with `"electron"`, `"bridge"` or `"standalone"`
- **THEN** it SHALL return `true`, `false`, `false` respectively without throwing

#### Scenario: Helper ignores ambient state

- **WHEN** `computeBundleImmutable` is called with the same argument under different `DASHBOARD_STARTER` values or filesystem state
- **THEN** it SHALL return the same result
- **AND** SHALL NOT read environment variables, the filesystem, or process state

#### Scenario: Health handler uses the helper

- **WHEN** the `/api/health` handler computes `bundleImmutable`
- **THEN** it SHALL call `computeBundleImmutable(...)` rather than compare `launchSource === "electron"` inline

#### Scenario: Pi self-updater gate uses the helper

- **WHEN** the pi-core updater decides whether to run pi's own self-updater for a global pi install
- **THEN** it SHALL skip the self-updater when `computeBundleImmutable(launchSource)` is `true`
- **AND** SHALL NOT compare the launch source inline

### Requirement: Client gates on per-package immutability use `bundleImmutable`

Client UI that shows or hides per-package pi-core mutation controls SHALL gate on `bundleImmutable` read via `useBundleImmutable()` (`boolean | null`), NOT on `launchSource`. Such UI SHALL render only when the value is `false`; `null` (loading, failed probe, older server) and `true` SHALL hide it. Electron-orchestration UI MAY keep gating on `launchSource`.

#### Scenario: Update badge hidden on immutable bundle

- **WHEN** the client receives `bundleImmutable: true`
- **THEN** the pi-core update badge SHALL NOT render (neither the `App.tsx` header gate nor the `PiUpdateBadge` self-gate)
- **AND** the decision SHALL NOT consult `launchSource`

#### Scenario: Update badge visible on mutable bundle

- **WHEN** the client receives `bundleImmutable: false` AND pi-core updates are available
- **THEN** the pi-core update badge SHALL render

#### Scenario: Core pi rows follow bundleImmutable

- **WHEN** the Add-ons section (`UnifiedPackagesSection`) renders without an active filter
- **THEN** the Core pi rows SHALL be hidden when `bundleImmutable` is `true` or `null`
- **AND** SHALL be shown when `bundleImmutable` is `false`

#### Scenario: Updates count excludes hidden Core updates

- **WHEN** a Core pi update is available AND `bundleImmutable` is `true` or `null`
- **THEN** the Updates tab count SHALL NOT include that update

#### Scenario: Unknown value is fail-closed

- **WHEN** `useBundleImmutable()` returns `null` (first probe in flight, probe failed, or field absent on an older server)
- **THEN** the pi-core update badge and the Core pi rows SHALL be hidden
- **AND** when the first probe is still in flight, the correct state SHALL render once it resolves with a boolean
- **AND** after a failed probe, components already mounted MAY stay hidden until they mount again

#### Scenario: Failed probe is retried on a later mount

- **WHEN** a probe settles without a boolean `bundleImmutable` AND a component using `useBundleImmutable()` mounts afterwards
- **THEN** the hook SHALL request `/api/health` again
- **AND** a boolean result, including `false`, SHALL be cached per dashboard server for the page lifetime

#### Scenario: Switching servers re-reads the flag

- **GIVEN** the page is connected to a server that reported `bundleImmutable: false`
- **WHEN** the user switches to another dashboard server without a reload
- **THEN** the value SHALL be `null` until the new server answers, and SHALL then be the new server's value

#### Scenario: Electron-orchestration gates stay on launchSource

- **WHEN** the client renders `RuntimeUpdateBadge`, the Electron runtime-updates section, or the `PiRuntimeSection` "outside the immutable Electron bundle" warning
- **THEN** those elements SHALL continue to gate on `launchSource === "electron"`
- **AND** SHALL NOT read `bundleImmutable`
