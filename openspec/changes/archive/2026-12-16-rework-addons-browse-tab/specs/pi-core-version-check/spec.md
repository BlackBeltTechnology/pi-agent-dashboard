# Spec Delta

## MODIFIED Requirements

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
