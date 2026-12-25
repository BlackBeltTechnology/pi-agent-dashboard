# electron-launch-source — delta

## MODIFIED Requirements

### Requirement: Discriminated launch-source resolution

The Electron app SHALL resolve a single `LaunchSource` per launch via a pure resolver `selectLaunchSource()`. The resolver SHALL classify the launch as exactly one of `attach`, `devMonorepo`, `localLink`, `overlay`, or `bundled`, with each non-`attach` kind carrying a resolved `cliPath` and `cwd`. If the chain is exhausted or pinned `bundled` fails and the bundle manifest records `installMode: "source-only"`, it SHALL throw `SourceOnlyBundleError`, a `BundledServerMissingError` subclass.

#### Scenario: Server already running

- **WHEN** `selectLaunchSource()` is invoked AND the health probe returns 200 within 1 second
- **THEN** the resolver SHALL return `{ kind: "attach", url, starter }` populated from the health response
- **AND** SHALL NOT spawn a new server

#### Scenario: Default precedence with no override

- **WHEN** `DASHBOARD_PREFER_SOURCE` is unset AND the health probe fails
- **THEN** the resolver SHALL evaluate sources in order `devMonorepo > localLink > overlay > bundled`
- **AND** SHALL return the first source whose probe succeeds
- **AND** when no source succeeds it SHALL throw a typed `BundledServerMissingError` carrying the expected bundled server entry path, or its subclass `SourceOnlyBundleError` when the bundle is source-only

#### Scenario: Pinned override succeeds

- **WHEN** `DASHBOARD_PREFER_SOURCE` is set to a valid source name AND that source's probe succeeds
- **THEN** the resolver SHALL return that source
- **AND** SHALL NOT evaluate other sources

#### Scenario: Pinned override unavailable

- **WHEN** `DASHBOARD_PREFER_SOURCE` is set to a valid source name AND that source's probe fails
- **THEN** the resolver SHALL throw a typed `PinnedSourceUnavailableError` carrying the requested source kind, except for a pinned `bundled` source-only bundle (see "Pinned bundled source on a source-only bundle")
- **AND** SHALL NOT silently fall back to default precedence

#### Scenario: Invalid override value

- **WHEN** `DASHBOARD_PREFER_SOURCE` is set to a value outside the source-kind enum (including the retired names `piExtension`, `npmGlobal` and `extracted`)
- **THEN** the resolver SHALL log a warning AND ignore the override AND proceed with default precedence

#### Scenario: Source-only bundle reports its real cause

- **GIVEN** `<resourcesPath>/server/runtime-manifest.json` records `installMode: "source-only"` and `bundledAt: "2026-12-07T10:00:00.000Z"`
- **AND** the bundled server entry `server/node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` is absent
- **WHEN** `DASHBOARD_PREFER_SOURCE` is unset and every chain candidate (`devMonorepo`, `localLink`, `overlay`, `bundled`) returns null
- **THEN** the resolver SHALL throw `SourceOnlyBundleError` carrying `bundledAt` and the expected `cliPath`
- **AND** the error SHALL also be an instance of `BundledServerMissingError`

#### Scenario: Installed bundle with a missing entry stays a corruption error

- **WHEN** the chain is exhausted AND the bundle manifest records `installMode` `"floating"` or `"release-lock"`
- **THEN** the resolver SHALL throw `BundledServerMissingError` (not the subclass) with the "installation may be corrupted; reinstall" message

#### Scenario: Missing or unreadable manifest keeps today's error

- **WHEN** the chain is exhausted AND the bundle manifest is absent, malformed, or has no `installMode` (bundles built before this change)
- **THEN** the resolver SHALL throw `BundledServerMissingError` exactly as before

#### Scenario: Pinned bundled source on a source-only bundle

- **WHEN** `DASHBOARD_PREFER_SOURCE=bundled` AND the bundled probe fails AND the bundle manifest records `installMode: "source-only"`
- **THEN** the resolver SHALL throw `SourceOnlyBundleError`, not `PinnedSourceUnavailableError`
- **AND** a pinned source other than `bundled` SHALL keep throwing `PinnedSourceUnavailableError` regardless of the manifest

#### Scenario: Manifest is read only on the failure path

- **WHEN** any source resolves (`attach`, `devMonorepo`, `localLink`, `overlay`, or a present bundled `cli.ts`)
- **THEN** the resolver SHALL NOT read the bundle's runtime manifest

#### Scenario: Failure-path manifest read is injectable

- **WHEN** the default chain is exhausted, or a pinned `bundled` source fails, AND `resourcesPath` is set
- **THEN** the resolver SHALL read `<resourcesPath>/server/runtime-manifest.json` only through the injectable `LaunchSourceProbes.readRuntimeManifest` probe, so tests stub it without touching disk
- **AND** when `resourcesPath` is empty the probe SHALL NOT be called

## ADDED Requirements

### Requirement: Source-only bundle launch dialog

The Electron main process SHALL handle `SourceOnlyBundleError` before `BundledServerMissingError` and show a dialog titled "PI Dashboard — Source-Only Build" that states the cause and offers "Open Releases Page" and "Close". The first button SHALL open the existing `RELEASES_URL` through the same scheme allowlist as `safeOpenExternal`. After the dialog closes, and after any browser hand-off has settled or 5 seconds have passed, the app SHALL quit.

#### Scenario: Dialog content

- **WHEN** startup fails with `SourceOnlyBundleError`
- **THEN** the dialog SHALL be shown with `type: "error"`, title "PI Dashboard — Source-Only Build", `message` "This build cannot start the dashboard", and a `detail` naming the cause (packaged with `--source-only`, dependencies missing), the fix (download a release, or rebuild without `--source-only`) and `RELEASES_URL`
- **AND** `detail` SHALL end with `Bundled: <bundledAt>` when `bundledAt` is known, and SHALL omit that line when it is `null`
- **AND** buttons SHALL be `["Open Releases Page", "Close"]` with `defaultId: 0` and `cancelId: 1`
- **AND** the "Bundled Server Missing / Reinstall" dialog SHALL NOT be shown
- **AND** the error message SHALL be appended to the dashboard log with the `[launch-source]` prefix

#### Scenario: Open Releases Page

- **WHEN** the user picks "Open Releases Page"
- **THEN** `RELEASES_URL` from `packages/electron/src/lib/update-dialogs.ts` SHALL be opened through the scheme allowlist
- **AND** the app SHALL quit only after the open request has settled, whether it succeeded or failed, or after 5 seconds if it has not settled

#### Scenario: Close

- **WHEN** the user picks "Close" or dismisses the dialog
- **THEN** no URL SHALL be opened AND the app SHALL quit

#### Scenario: Launch outside startup

- **WHEN** the loading page's "Start server" action fails with `SourceOnlyBundleError`
- **THEN** the reason shown on the loading page SHALL be the error message, which SHALL name the cause and the fix (download a release, or rebuild without `--source-only`)
- **AND** the startup dialog SHALL NOT be shown and the app SHALL keep running
