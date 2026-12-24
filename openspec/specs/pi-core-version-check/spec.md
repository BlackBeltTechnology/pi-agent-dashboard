# pi-core-version-check Specification

## Purpose
Server-side discovery and reporting of installed pi ecosystem core package versions so the dashboard can surface version skew and upgrade hints.

## Requirements

### Requirement: Version comparison against registry
The server SHALL compare each discovered package's installed version against the latest version available. For `@earendil-works/pi-coding-agent` the latest version SHALL come from the pi release feed that `pi update` uses, falling back to the npm registry when that feed is unreachable. Every other package SHALL use the npm registry.

#### Scenario: npm package version check
- **WHEN** a discovered package other than pi is an npm package
- **THEN** the server SHALL fetch its latest version via `fetchPackageMeta()` from the npm registry
- **AND** set `updateAvailable` to `true` when installed version differs from latest

#### Scenario: pi version check uses the pi release feed
- **WHEN** the discovered package is `@earendil-works/pi-coding-agent`
- **THEN** the server SHALL read its latest version from the pi release feed
- **AND** set `updateAvailable` to `true` when the installed version differs from it

#### Scenario: pi release feed unreachable
- **WHEN** the pi release feed cannot be reached
- **THEN** the server SHALL use the npm registry's latest version for pi instead

#### Scenario: Registry unreachable
- **WHEN** neither source can be reached for a package
- **THEN** `latestVersion` SHALL be `null` and `updateAvailable` SHALL be `false`

### Requirement: Version status caching
The server SHALL cache version status results for 5 minutes to avoid excessive registry queries.

#### Scenario: Cached result returned
- **WHEN** a version check was performed less than 5 minutes ago
- **THEN** the cached result SHALL be returned without querying the registry

#### Scenario: Force refresh
- **WHEN** `GET /api/pi-core/versions?refresh=true` is called
- **THEN** the cache SHALL be invalidated and a fresh check SHALL be performed

### Requirement: Version status REST endpoint
The server SHALL expose `GET /api/pi-core/versions` returning `PiCoreStatus` with all discovered packages, their versions, and update availability.

#### Scenario: Successful version check
- **WHEN** a client calls `GET /api/pi-core/versions`
- **THEN** the response SHALL contain `{ success: true, data: PiCoreStatus }` with `packages` array, `updatesAvailable` count, and `lastChecked` ISO timestamp

#### Scenario: No packages found
- **WHEN** no pi ecosystem packages are discovered
- **THEN** the response SHALL return an empty `packages` array with `updatesAvailable: 0`

### Requirement: Session auto-reload after update
The server SHALL NOT reload or respawn sessions inside a core package update. A successful update SHALL mark its queue run for a pi-core respawn; the respawn of every headless session SHALL run when a browser accepts the run's reload offer (see `session-reload-on-package-change`). The completion message SHALL report `sessionsReloaded: 0`.

#### Scenario: Successful update triggers reload
- **WHEN** a core package update completes successfully
- **THEN** no session is respawned yet and the completion message reports `sessionsReloaded: 0`
- **AND** the run's reload offer is open with the pi-core respawn marked
- **WHEN** a browser answers the offer with reload
- **THEN** every headless session is respawned on the new runtime

### Requirement: Bundled Node version meets pi minimum Node

The Electron-bundled Node version (`packages/electron/scripts/_node-version.sh::BUNDLED_NODE_VERSION`) SHALL meet or exceed both pi's minimum Node (the lower bound of pi's `engines.node`) and the dashboard server floor. This invariant SHALL be enforced by a repo-lint test so that a future bundled-Node downgrade cannot silently cross under either floor.

#### Scenario: Bundled Node satisfies floor
- **WHEN** `BUNDLED_NODE_VERSION` is a `v26.x.y` release
- **AND** pi's `engines.node` lower bound is `22.19.0` and the dashboard floor is `26.0.0`
- **THEN** the lint test SHALL pass

#### Scenario: Lint fires on bundled-Node regression
- **WHEN** a hypothetical change sets `BUNDLED_NODE_VERSION` to `"v24.15.0"`
- **AND** the dashboard floor is `26.0.0`
- **THEN** the lint test SHALL fail with a message naming both versions and pointing to `_node-version.sh` as the file to edit

### Requirement: pi-core-updater resolves npm via ToolRegistry and inherits managed Node on PATH

The pi-core-updater SHALL resolve the `npm` binary it spawns through `ToolRegistry.resolve("npm")` rather than invoking a bare `"npm"` command, AND SHALL apply `prependManagedNodeToPath(env)` to the spawned child's environment so that nested `node`/`npm` resolution inside the npm subprocess also picks up the managed runtime.

#### Scenario: Managed-source update uses registry-resolved npm

- **WHEN** `pi-core-updater.ts::defaultRunNpmUpdate` is invoked for a package with `installSource: "managed"`
- **THEN** the spawned binary SHALL be the absolute path returned by `ToolRegistry.resolve("npm")`
- **AND** the spawn SHALL NOT use a bare `"npm"` command name
- **AND** the spawned process's `env.PATH` SHALL contain the managed Node directory as its first entry when `<managedDir>/node/` exists

#### Scenario: Global-source update uses registry-resolved npm

- **WHEN** `pi-core-updater.ts::defaultRunNpmUpdate` is invoked for a package with `installSource: "global"`
- **THEN** the spawned binary SHALL be the absolute path returned by `ToolRegistry.resolve("npm")`
- **AND** the spawned process's `env.PATH` SHALL contain the managed Node directory as its first entry when `<managedDir>/node/` exists

#### Scenario: ToolRegistry resolution failure surfaces a clear error

- **WHEN** `pi-core-updater.ts::defaultRunNpmUpdate` is invoked
- **AND** `ToolRegistry.resolve("npm")` returns no path (no override, no managed runtime, no npm on PATH)
- **THEN** the updater SHALL reject with an error message naming `npm` as unresolved
- **AND** SHALL NOT attempt a bare `spawn("npm", ...)` fallback

#### Scenario: Permission-error hint preserved

- **WHEN** the registry-resolved `npm install -g <pkg>@latest` fails with stderr matching `permission|EACCES|EPERM|EROFS`
- **AND** the package's `installSource` is `"global"`
- **THEN** the rejected error message SHALL include the existing remediation hint suggesting `sudo npm install -g <pkg>@latest`

### Requirement: /api/health surfaces pi-version compatibility

The `/api/health` REST response SHALL include a `compatibility` field of shape `BootstrapCompatibility | null`. The field is computed lazily per request from `pi-version-skew.ts` primitives (`readPiCompatibility` for the declared range + `readCurrentPiVersion` for the running pi + `computeCompatibility` to combine them), and cached for 30 seconds to avoid repeated registry probes and file reads on rapid health polls.

When pi cannot be resolved (no global install, no managed install, no override), `compatibility` SHALL be `null` — NOT an error, since a freshly-installed dashboard may legitimately predate a pi install.

#### Scenario: Health response includes compatibility on a clean install with pi resolvable

- **WHEN** `GET /api/health` is called
- **AND** `readCurrentPiVersion()` returns `"0.75.5"`
- **AND** `piCompatibility.minimum` is `"0.75.0"` and `recommended` is `"0.75.5"`
- **THEN** the response SHALL include `compatibility: { minimum: "0.75.0", recommended: "0.75.5", maximum: null, current: "0.75.5" }`
- **AND** neither `upgradeRecommended` nor `error` SHALL be set

#### Scenario: Health response surfaces upgrade hint when pi is below recommended

- **WHEN** `readCurrentPiVersion()` returns `"0.75.0"`
- **AND** `piCompatibility.recommended` is `"0.75.5"`
- **THEN** `compatibility.upgradeRecommended` SHALL be `true`
- **AND** `compatibility.error` SHALL be absent

#### Scenario: Health response surfaces blocking error when pi is below minimum

- **WHEN** `readCurrentPiVersion()` returns `"0.74.2"`
- **AND** `piCompatibility.minimum` is `"0.75.0"`
- **THEN** `compatibility.error` SHALL be a non-empty string containing both versions
- **AND** the response status SHALL remain `200` (the field signals state; the handler does not refuse the request)

#### Scenario: Health response sets compatibility to null when pi is unresolvable

- **WHEN** `readCurrentPiVersion()` returns `undefined`
- **THEN** `compatibility` SHALL be `null`
- **AND** the response SHALL otherwise be unchanged

#### Scenario: Compatibility result is cached for 30 seconds

- **WHEN** two `/api/health` requests are made within 30 seconds of each other
- **THEN** `readCurrentPiVersion()` SHALL be called at most once during that window
- **AND** the second response SHALL include the cached `compatibility` value

### Requirement: PiVersionAdvisory renders in Settings → General

A small client-side component SHALL surface `compatibility` to users via the Settings panel (NOT a full-app banner). The component receives `compatibility` from its host panel — which polls `/api/health` via the shared polling hook, once per panel instance — and renders one of three states:

- **Hidden**: `compatibility` is `null`, OR `error` is absent AND `upgradeRecommended` is falsy.
- **Soft warning**: `upgradeRecommended` is `true`. Yellow pill with one line: current version + recommended version + a link/disclosure for the upgrade command.
- **Hard advisory**: `error` is set. Red panel with the error message + a "How to upgrade" disclosure containing a copy-paste-able npm command.

#### Scenario: Advisory hidden when pi matches recommended

- **WHEN** `compatibility.current` equals `compatibility.recommended`
- **THEN** `PiVersionAdvisory` SHALL render nothing (no DOM)

#### Scenario: Advisory shows soft warning when below recommended

- **WHEN** `compatibility.upgradeRecommended` is `true`
- **AND** `compatibility.error` is absent
- **THEN** `PiVersionAdvisory` SHALL render a yellow pill including both `current` and `recommended` versions

#### Scenario: Advisory shows hard advisory when below minimum

- **WHEN** `compatibility.error` is a non-empty string
- **THEN** `PiVersionAdvisory` SHALL render a red panel with the error text AND an expandable "How to upgrade" disclosure containing an `npm install -g @earendil-works/pi-coding-agent@<recommended>` command

#### Scenario: Hook polls health every 60 seconds

- **WHEN** `usePiCompatibility` is mounted
- **THEN** it SHALL fetch `/api/health` immediately
- **AND** schedule a refetch every 60 seconds
- **AND** clean up the interval on unmount

### Requirement: The release-deps checker SHALL enforce pi pin coherence

`scripts/verify-release-deps.mjs` SHALL enforce that the pi version is coherent across every pi-version pin it governs, not merely that the server dependency meets a floor. The checker SHALL assert that all of the following resolve to the same normalized version, and SHALL fail the release gate naming any that drifts:
- `packages/server/package.json` `dependencies.@earendil-works/pi-coding-agent`;
- `piCompatibility.recommended` and `piCompatibility.minimum`;
- the `docker/Dockerfile` global-install pin;
- the `pnpm-workspace.yaml` `overrides` for `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `@earendil-works/pi-tui` and `@earendil-works/pi-agent-core`;
- the lower bound of every `@earendil-works` pi peer range in the root and `packages/*` manifests;
- every `@earendil-works` pi `devDependencies` range.

The checker's own `minVersion` constant SHALL equal that same version. The overrides keep a single, deterministic pi copy under `nodeLinker: hoisted`, so `/api/health`'s version probe cannot report a second hoisted copy (the ghost-version defect recorded by `update-pi-core-0-84-adopt-apis`). Comparison SHALL normalize each pin's syntax (stripping `^`/`~`/`>=`/`@` and pre-release suffixes) rather than comparing literal strings. The extension devDep `typebox` is a separate test-fidelity pin and is out of scope for this rule.

#### Scenario: Coherent pins pass

- **GIVEN** every governed pin references `1.11.0`
- **WHEN** `scripts/verify-release-deps.mjs` runs
- **THEN** the pi coherence check SHALL pass

#### Scenario: Drifted pin fails the gate

- **GIVEN** one of the governed pi pins (including a publishable peer lower bound or a pi-tui override) references a different version than the others
- **WHEN** `scripts/verify-release-deps.mjs` runs
- **THEN** the checker SHALL fail and name the drifted location

#### Scenario: A lagging minimum fails the gate

- **GIVEN** `piCompatibility.recommended` is `1.11.0` and `piCompatibility.minimum` is still `1.3.0`
- **WHEN** `scripts/verify-release-deps.mjs` runs
- **THEN** the checker SHALL fail and name `piCompatibility.minimum` as the drifted location

### Requirement: A session running below the floor is flagged
The bridge SHALL report the version of the pi process it runs inside, read by walking up from that process's entry point to the nearest manifest whose name is `pi-coding-agent` under any npm scope, never by resolving the package by name (a hoisted newer copy would mask an older running pi). The server SHALL compare each session's reported version with `piCompatibility.minimum`. A session whose version parses as below the minimum SHALL carry a below-floor flag in its session record, and the session card and chat view SHALL show a warning naming the running version and the required version. This single check replaces per-feature pi version gates in the bridge. An unreported or unparseable version SHALL NOT raise the flag.

#### Scenario: User-launched session on old pi
- **WHEN** a user-launched session reports `piVersion: "0.87.1"` and the minimum is `1.11.0`
- **THEN** its session card SHALL show a warning naming `0.87.1` and `1.11.0`

#### Scenario: Session at the floor
- **WHEN** a session reports `piVersion: "1.11.0"`
- **THEN** no below-floor warning SHALL be shown

#### Scenario: Unknown version
- **WHEN** a session has not reported a pi version
- **THEN** no below-floor warning SHALL be shown

#### Scenario: Hoisted newer copy does not mask an old running pi
- **WHEN** the session's running pi is `0.87.1` and a `1.11.0` copy is resolvable by name from the bridge's location
- **THEN** the session SHALL report `0.87.1` and show the below-floor warning

#### Scenario: Running legacy fork is flagged
- **WHEN** a session runs a `pi` binary from `@mariozechner/pi-coding-agent` (e.g. found on PATH) whose manifest version is `0.73.1` and the minimum is `1.11.0`
- **THEN** the session SHALL report `piVersion: "0.73.1"` and show the below-floor warning
- **AND** the version read SHALL NOT depend on a list of accepted package scopes

### Requirement: Core package discovery without the legacy fork
The server SHALL discover all installed pi ecosystem core packages from both global npm and the managed install directory (`~/.pi-dashboard/node_modules/`) using a strict whitelist of package names. The `pi-*` name-prefix heuristic SHALL NOT be used.

The whitelist consists of:

- `@earendil-works/pi-coding-agent`
- `@blackbelt-technology/pi-agent-dashboard`

The whitelist is static: no runtime-discovered alias SHALL extend it. The whitelist SHALL NOT include `@mariozechner/pi-coding-agent` or `@oh-my-pi/pi-coding-agent`, and SHALL NOT include `@blackbelt-technology/pi-model-proxy` (superseded by the dashboard's built-in model proxy).

#### Scenario: Global npm packages discovered
- **WHEN** the server runs `npm list -g --depth=0 --json`
- **THEN** it SHALL parse the output and identify pi ecosystem packages by matching ONLY the whitelist above
- **AND** each discovered package SHALL include its installed version from the JSON output

#### Scenario: Non-whitelisted pi-prefixed package ignored
- **WHEN** `npm list -g` includes a package whose name starts with `pi-` (e.g., `pi-agent-browser`, `pi-web-access`) but is NOT in the whitelist
- **THEN** the package SHALL NOT appear in the core discovery result
- **AND** SHALL NOT appear in `GET /api/pi-core/versions`

#### Scenario: Installed upstream pi-model-proxy ignored
- **WHEN** `@blackbelt-technology/pi-model-proxy` is present in either global or managed install
- **THEN** it SHALL NOT appear in the discovery result
- **AND** SHALL NOT appear in `GET /api/pi-core/versions` or the Update All set

#### Scenario: Legacy oh-my-pi install ignored
- **WHEN** `@oh-my-pi/pi-coding-agent` is present in either global or managed install
- **THEN** it SHALL NOT appear in the discovery result
- **AND** the user SHALL receive no upgrade hint for it (the dashboard does not support that fork)

#### Scenario: Legacy mariozechner fork ignored
- **WHEN** `@mariozechner/pi-coding-agent` is present in global npm or the managed install, with or without `@earendil-works/pi-coding-agent`
- **THEN** it SHALL NOT appear in the discovery result
- **AND** SHALL NOT appear in `GET /api/pi-core/versions` or the Update All set
- **AND** `@earendil-works/pi-coding-agent`, when present, SHALL be discovered normally

#### Scenario: Managed install packages discovered
- **WHEN** the directory `~/.pi-dashboard/node_modules/` exists
- **THEN** the server SHALL scan it ONLY for packages matching the whitelist by reading each matching `package.json`
- **AND** mark their `installSource` as `"managed"`

#### Scenario: Managed directory does not exist
- **WHEN** `~/.pi-dashboard/node_modules/` does not exist
- **THEN** the server SHALL skip managed scanning without error
- **AND** only return globally installed whitelisted packages

#### Scenario: npm list command fails
- **WHEN** `npm list -g --depth=0 --json` fails or times out (30s)
- **THEN** the server SHALL log a warning and return an empty list for global packages

#### Scenario: Duplicate package in both sources
- **WHEN** a whitelisted package is found in both global npm and managed install
- **THEN** the managed install version SHALL take precedence

### Requirement: Core package update execution for discovered packages only
The server SHALL expose `POST /api/pi-core/update` for discovered core package names only; others, including `@mariozechner/pi-coding-agent`, SHALL be rejected. A globally installed pi SHALL update via `pi update` first, judged by pi's verdict and the installed version, falling back to npm when pi reports it cannot or is offline (never when the user configured pi's update command). Other packages and managed installs use npm. A request arriving while another package job runs SHALL wait for it, never answering 409.

#### Scenario: Update earendil global package
- **WHEN** a client calls `POST /api/pi-core/update` with `{ packages: ["@earendil-works/pi-coding-agent"] }` and the package has `installSource: "global"`
- **THEN** the server SHALL run pi's own `update` command for that installation
- **AND** broadcast its output as progress events via WebSocket
- **AND** report success only when pi reports it updated to the release it targeted, the installed pi version now equals that release, or pi reports it was already up to date

#### Scenario: pi self-update unavailable falls back to npm
- **GIVEN** pi reports that it cannot update this installation (install path not writable, not managed by a global package manager it detects, or a Windows installation run from WSL)
- **WHEN** the pi core update runs
- **THEN** the server SHALL run `npm install -g @earendil-works/pi-coding-agent@latest` as before
- **AND** the progress output SHALL say that pi's own update was unavailable and npm was used

#### Scenario: pi release feed offline falls back to npm
- **GIVEN** pi reports it could not determine the latest pi version
- **WHEN** the pi core update runs
- **THEN** the server SHALL fall back to `npm install -g @earendil-works/pi-coding-agent@latest`

#### Scenario: pi self-update exits 0 without updating
- **GIVEN** `pi update` exits with code 0 but reports neither an update to the targeted release nor being up to date
- **THEN** the server SHALL NOT report success from the exit code
- **AND** SHALL report the update as failed with pi's last output lines

#### Scenario: User-configured update command is never overridden
- **GIVEN** `PI_SELF_UPDATE_COMMAND` or the `selfUpdateCommand` setting is configured
- **WHEN** the pi core update runs and pi's own update does not succeed
- **THEN** the server SHALL report the failure with pi's output
- **AND** SHALL NOT run npm for pi

#### Scenario: Legacy mariozechner fork rejected
- **WHEN** a client calls `POST /api/pi-core/update` with `{ packages: ["@mariozechner/pi-coding-agent"] }`
- **THEN** the server SHALL respond `400` with `error` naming `@mariozechner/pi-coding-agent` as an unknown package
- **AND** SHALL NOT run any npm command

#### Scenario: Update managed package
- **WHEN** a package has `installSource: "managed"`
- **THEN** the server SHALL run `npm update <pkg>` in the `~/.pi-dashboard/` directory using the discovered package name
- **AND** SHALL NOT try `pi update` first

#### Scenario: Update crosses minor-version boundary
- **WHEN** the installed version is in a different minor than the latest release (e.g. installed `0.70.6`, latest `0.73.1`)
- **AND** the consuming `package.json` declares the dependency with a caret range (e.g. `^0.70.0`)
- **THEN** the server SHALL still successfully install the latest version
- **AND** the post-update `installedVersion` reported by `PiCoreChecker` SHALL match it

#### Scenario: Update all packages
- **WHEN** `POST /api/pi-core/update` is called with `{ packages: [] }` or no `packages` field
- **THEN** all packages with `updateAvailable: true` SHALL be updated sequentially
- **AND** pi SHALL use its own update command first, every other package the `npm install <pkg>@latest` argv shape

#### Scenario: Concurrent operation blocked
- **WHEN** a package operation (extension install/update or core update) is already running
- **THEN** the pi core update SHALL wait in the server package queue and run after it
- **AND** SHALL NOT answer 409

#### Scenario: Permission error on global update
- **WHEN** the npm path (direct, or as fallback) fails with a permission error (EACCES / EPERM / EROFS)
- **THEN** the error message SHALL be surfaced to the client
- **AND** SHALL include a remediation hint that references `sudo npm install -g <pkg>@latest` (NOT `sudo npm update -g`)
- **AND** when pi's own update named the exact command for a non-writable path, that command SHALL be shown too

### Requirement: Core package display names
Known core packages SHALL have human-readable display names.

#### Scenario: Earendil pi-coding-agent gets primary display name
- **WHEN** `@earendil-works/pi-coding-agent` is discovered
- **THEN** its `displayName` SHALL be `"pi (core agent)"`

#### Scenario: No legacy fork display name
- **WHEN** the display-name mapping is consulted
- **THEN** it SHALL NOT contain an entry for `@mariozechner/pi-coding-agent`

#### Scenario: Unknown package uses npm name
- **WHEN** a discovered package has no display name mapping
- **THEN** its npm package name SHALL be used as `displayName`

### Requirement: piCompatibility block and earendil pi ranges track pi-coding-agent in lockstep without the legacy fork

The `packages/server/package.json` `piCompatibility` block SHALL declare a `recommended` version that is no more than one minor release behind the latest published `@earendil-works/pi-coding-agent`.

**`minimum` SHALL track `recommended` in lockstep.** A single supported pi removes the class of defect in which version-gated fallback branches cannot be exercised in CI. The cost is an explicit one-release hard break for users on a below-floor pi, which SHALL be accepted deliberately, announced in `CHANGELOG.md`, and paired with an in-product upgrade hint naming the required version.

The `recommended` version SHALL be `1.11.0`; the server dependency `@earendil-works/pi-coding-agent` SHALL be pinned to `^1.11.0`; `minimum` SHALL be `1.11.0` and `maximum` SHALL stay `null`.

A future pin bump SHALL raise `minimum` to the new pinned version together with `recommended`, in the same change. A change that lifts `recommended` while leaving `minimum` behind SHALL be treated as a spec violation, not as a soft-landing option.

**Every `@earendil-works` pi range in the repo is IN the governed pin set.** This supersedes the prior policy that kept publishable peer ranges broad (`>=0.80.10`) and independent of the floor. Every publishable manifest (each `packages/*/package.json` and the root `package.json`) that declares an `@earendil-works/pi-coding-agent`, `@earendil-works/pi-ai`, `@earendil-works/pi-tui` or `@earendil-works/pi-agent-core` peer SHALL declare `>=<minimum>` for it, SHALL keep it optional (`peerDependenciesMeta.optional: true`), and SHALL move in the same change as `minimum`. An upper bound on a pi peer range SHALL NOT be declared. Every `@earendil-works` pi `devDependencies` range SHALL be `^<minimum>`. No manifest SHALL declare an `@mariozechner/pi-coding-agent`, `@mariozechner/pi-ai` or `@mariozechner/pi-tui` peer, peer-meta entry or devDependency; the fork is not a supported pi, and the release-deps checker (`scripts/verify-release-deps.mjs`) SHALL fail on any such declaration. The broad range was the only reason the dashboard kept version gates, dual-generation adapters and hand-copied pi rules; one supported pi for every consumer retires them.

The former `packages/electron/resources/bundled-extensions/` directory no longer exists (removed by change `eliminate-electron-runtime-install`; `packages/electron/forge.config.ts:163-166`). The Electron app ships pi as a dependency of the bundled server tree, which the server pin governs, so no separate Electron manifest is a pin surface or a floor anchor.

Separately, the extension's devDependency `typebox` in `packages/extension/package.json` is a test-fidelity pin matching the TypeBox that pi's extension loader aliases for an extension's `import "typebox"`, not a pi version pin. Since pi 1.5.0, tool arguments are validated by `@earendil-works/pi-schema`, not by TypeBox, so tests that assert pi's argument-validation semantics SHALL drive pi-ai's exported `validateToolArguments` instead of `typebox/value`. The devDependency SHALL match the TypeBox version declared by the *installed* pi 1.11.0 `pi-coding-agent` `package.json` (`1.3.27`, unchanged from 1.3.0 through 1.11.0), verified after the bump lands.

#### Scenario: Floor and recommended move together on a pin bump

- **WHEN** the pinned `@earendil-works/pi-coding-agent` runtime is `1.11.0`
- **THEN** `piCompatibility.recommended` SHALL be `"1.11.0"`
- **AND** `piCompatibility.minimum` SHALL be `"1.11.0"`
- **AND** `piCompatibility.maximum` SHALL be `null`

#### Scenario: Publishable peer ranges follow the floor

- **WHEN** the root `package.json` or any `packages/*/package.json` declares a pi peer
- **THEN** that range SHALL be `>=1.11.0` and optional
- **AND** no pi peer SHALL carry an upper bound

#### Scenario: Broad pi devDependency is rejected

- **WHEN** a manifest declares a pi `devDependencies` range such as `>=0.80.10`
- **THEN** the dependency-declaration check SHALL fail naming that manifest

#### Scenario: Below-floor pi raises the blocking advisory, not a soft hint

- **WHEN** the running pi-coding-agent reports a version below `1.11.0`
- **THEN** `computeCompatibility` SHALL populate `bootstrapState.compatibility.error` with a message naming both the running version and the required `1.11.0`
- **AND** the bootstrap banner SHALL render in the red "below minimum" state
- **AND** the block SHALL be an advisory surfaced through `/api/health` + `PiVersionAdvisory`; no HTTP status change

#### Scenario: Lifting recommended without the floor is rejected

- **WHEN** a change sets `piCompatibility.recommended` to a version newer than `piCompatibility.minimum`
- **THEN** that divergence SHALL be treated as a spec violation requiring the floor to be raised in the same change

#### Scenario: Upgrade-hint band is empty under lockstep

- **WHEN** `piCompatibility.minimum` equals `piCompatibility.recommended`
- **THEN** no running version can be below `recommended` and at or above `minimum`, so the soft-hint band is empty in the shipped configuration
- **AND** `computeCompatibility` SHALL nevertheless retain the hint branch, because the function is range-parameterized and is exercised with synthetic ranges

#### Scenario: Minimum version drives the blocking error

- **WHEN** the running pi-coding-agent version is below `piCompatibility.minimum`
- **THEN** `bootstrapState.compatibility` includes a populated `error` message
- **AND** the bootstrap banner renders in the red "below minimum" state

#### Scenario: Upgrade hint names the required version

- **WHEN** the bootstrap status renders the red "below minimum" banner
- **THEN** the banner SHALL name the exact required version (`1.11.0`)
- **AND** SHALL state that the pi install must be upgraded before the dashboard will operate

#### Scenario: Maximum is unbounded

- **WHEN** `piCompatibility.maximum` is `null`
- **THEN** no upper-bound block is produced regardless of the running pi version

#### Scenario: Recommended tracks earendil only
- **WHEN** `piCompatibility.recommended` is chosen
- **THEN** it SHALL be a published `@earendil-works/pi-coding-agent` version
- **AND** the release-deps checker SHALL fail if any manifest declares an `@mariozechner/pi-*` pi range

### Requirement: Node engines floor is at or above pi minimum supported Node

The dashboard's declared Node engines floor SHALL be greater than or equal to pi's own minimum Node — the lower bound of `engines.node` in the `@earendil-works/pi-coding-agent` package.json resolved by the dashboard (`piCompatibility.minimum` is a pi semver, not a Node version). It is a deliberate dashboard support-policy choice and MAY sit above pi's minimum; today it is `26.0.0` while pi requires `22.19.0`. A repo-lint test SHALL fail if the dashboard floor ever drops below pi's minimum Node, so users do not encounter pi-side Node errors after the dashboard reports "ready".

The floor applies to two manifests:

- Root `package.json::engines.node` (informational; surfaced by `npm install` warnings).
- `packages/server/package.json::engines.node` (enforced for users installing the server package directly via npm).

`assertNodeVersionSupported()` (`packages/server/src/auth/node-guard.ts`) SHALL refuse to start on any Node version below the declared floor, with a clear stderr message naming the required range.

#### Scenario: Root engines.node declares the dashboard floor
- **WHEN** root `package.json` is read
- **THEN** `engines.node` SHALL be `">=26.0.0 <27"`

#### Scenario: Server engines.node declares the dashboard floor
- **WHEN** `packages/server/package.json` is read
- **THEN** `engines.node` SHALL be `">=26.0.0"` (no upper bound; the server consumes its host's Node)

#### Scenario: Dashboard floor at or above pi floor
- **WHEN** pi's `engines.node` lower bound is `22.19.0`
- **AND** the dashboard floor is `26.0.0`
- **THEN** the repo-lint test SHALL pass

#### Scenario: Lint fires when dashboard floor drops below pi floor
- **WHEN** a hypothetical change sets the dashboard floor below pi's `engines.node` lower bound
- **THEN** the repo-lint test SHALL fail naming both versions

#### Scenario: node-guard refuses below floor
- **WHEN** the server starts on Node `v24.15.0`
- **THEN** `assertNodeVersionSupported()` SHALL print the upgrade message and exit with code 1
- **AND** the upgrade message SHALL name `>=26.0.0 <27` as the required range

#### Scenario: node-guard accepts at floor
- **WHEN** the server starts on Node `v26.0.0` exactly
- **THEN** `assertNodeVersionSupported()` SHALL return without exiting
- **AND** the server proceeds to its normal startup path
