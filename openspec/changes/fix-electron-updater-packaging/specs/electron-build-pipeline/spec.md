# Spec Delta

## ADDED Requirements

### Requirement: Packaged main bundle is self-contained ES module output

Each chunk of the Electron main-process build SHALL import only Node.js builtins (with or without `node:`), `electron` or an `electron/` subpath, or other chunks of the same build, and SHALL reference no identifier named `require`, except in explicitly allowlisted chunks. Resolution through `createRequire` is outside this rule. The main build SHALL fail, naming each violation, otherwise. That build runs in every packaging leg.

#### Scenario: Externalized third-party module fails the build

- **GIVEN** a main-process chunk imports `electron-updater` as an external module
- **WHEN** the main build runs
- **THEN** the build SHALL fail
- **AND** its output SHALL name `electron-updater` and the chunk

#### Scenario: Free require call fails the build

- **GIVEN** a main-process chunk contains `require("electron")`
- **WHEN** the main build runs
- **THEN** the build SHALL fail
- **AND** its output SHALL name the chunk and the required specifier

#### Scenario: Builtins, electron and own chunks pass

- **GIVEN** the main-process chunks import only `node:fs`, `dgram`, `node:dns/promises`, `electron`, `electron/main` and a sibling chunk via `import("./x.js")`
- **WHEN** the main build runs
- **THEN** the guard SHALL report no violation

#### Scenario: Updater loads in the packaged app

- **GIVEN** a packaged production app
- **WHEN** the main process initialises auto-update
- **THEN** the updater module SHALL load without resolving any module from a `node_modules` directory
