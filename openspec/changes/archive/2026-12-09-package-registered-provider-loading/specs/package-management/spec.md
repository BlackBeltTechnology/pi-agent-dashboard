# Spec Delta

## ADDED Requirements

### Requirement: Package operations reload global package providers
After a package install, remove, update, move or reset succeeds (including a move that reports partial success), the server SHALL request a global package provider load (see `package-provider-loading`) in addition to reloading sessions, so the server's provider list matches the installed packages without a restart.

#### Scenario: Install registers the new provider on the server
- **GIVEN** no session is running
- **WHEN** the user installs a global package that registers provider `acme-llm`
- **THEN** after the triggered load finishes `GET /api/models` SHALL list `acme-llm/*` models
- **AND** `package_providers_changed` SHALL name `acme-llm` as added and carry the install's `operationId`

#### Scenario: Move to project scope removes the server provider
- **GIVEN** a global package registers `acme-llm`
- **WHEN** the package is moved to a folder's project scope
- **THEN** after the triggered load finishes `GET /api/models` SHALL list no `acme-llm/*` model

### Requirement: Operation completion does not wait for the provider load
The `package_operation_complete` event SHALL be sent as today, without waiting for the triggered provider load. The load's result SHALL arrive in `package_providers_changed`, which names the operation ids it covered.

#### Scenario: Completion is not delayed
- **GIVEN** a global package whose factory takes 10 s
- **WHEN** an install of another package completes
- **THEN** `package_operation_complete` SHALL be sent without waiting for the load

## MODIFIED Requirements

### Requirement: Pi module resolution from the earendil package only

`loadPiPackageManager()` SHALL resolve pi's `DefaultPackageManager` and `SettingsManager` from `@earendil-works/pi-coding-agent` through the tool registry: the install selected as the import consumer (see `pi-runtime-selection`) when one is selected, otherwise the following ordered resolution chain. The function SHALL NOT probe `@mariozechner/pi-coding-agent` or `@oh-my-pi/pi-coding-agent`.

1. Direct import of `@earendil-works/pi-coding-agent`.
2. Managed install — `~/.pi-dashboard/node_modules/@earendil-works/pi-coding-agent/dist/index.js`.
3. Global npm root via `npm root -g` — `<root>/@earendil-works/pi-coding-agent`.

The function SHALL return the first successful resolution and cache the result. If all paths fail, it SHALL throw an error with message "pi-coding-agent is not installed."

#### Scenario: Pi found in earendil global install

- **WHEN** `@earendil-works/pi-coding-agent` is installed globally
- **THEN** `loadPiPackageManager()` resolves successfully via the direct-import or managed-install path

#### Scenario: Pi found in managed install directory

- **WHEN** direct import fails
- **AND** pi is installed at `~/.pi-dashboard/node_modules/@earendil-works/pi-coding-agent/dist/index.js`
- **THEN** `loadPiPackageManager()` resolves successfully and returns `DefaultPackageManager` and `SettingsManager`

#### Scenario: Legacy fork alongside earendil is ignored

- **WHEN** both `@earendil-works/pi-coding-agent` and `@mariozechner/pi-coding-agent` are installed under `~/.pi-dashboard/node_modules/`
- **THEN** the resolver SHALL resolve `@earendil-works/pi-coding-agent`
- **AND** SHALL NOT probe the legacy fork, which SHALL remain on disk untouched

#### Scenario: Legacy-fork-only install is not resolved

- **WHEN** only `@mariozechner/pi-coding-agent` is installed (globally or in the managed install)
- **THEN** `loadPiPackageManager()` SHALL throw "pi-coding-agent is not installed"
- **AND** the dashboard SHALL surface the install hint for `@earendil-works/pi-coding-agent`

#### Scenario: Managed install not present falls through to global npm

- **WHEN** direct import fails AND managed install directory does not contain pi
- **THEN** resolution falls through to global npm root check without error

#### Scenario: All resolution paths fail

- **WHEN** direct import, managed install, and global npm all fail
- **THEN** `loadPiPackageManager()` throws an error with message containing "pi-coding-agent is not installed"

#### Scenario: oh-my-pi install ignored

- **WHEN** only `@oh-my-pi/pi-coding-agent` is installed
- **THEN** `loadPiPackageManager()` SHALL throw "pi-coding-agent is not installed"
- **AND** the dashboard SHALL surface the install hint for `@earendil-works/pi-coding-agent`

#### Scenario: Selected import install wins
- **WHEN** the user selected an import install for `pi-coding-agent`
- **THEN** `loadPiPackageManager()` SHALL resolve from that install before any step of the chain
