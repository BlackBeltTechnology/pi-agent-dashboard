## ADDED Requirements

### Requirement: The nightly SHALL build every release runtime asset against its own loopback registry

`nightly.yml` SHALL have a job `runtime-asset` that calls `.github/workflows/_runtime-asset.yml` with `ref: ${{ github.sha }}`, the `resolve` version and `registry_url: http://localhost:4873`. Each leg SHALL resolve the server package, its runtime lock and every `@blackbelt-technology/*` package from its own loopback Verdaccio, never from the public registry (third-party packages may be proxied), and SHALL fail (never skip, never `continue-on-error`) when the asset cannot be built.

#### Scenario: All five targets are rehearsed
- **WHEN** the scheduled nightly runs
- **THEN** the run SHALL contain one `runtime-asset` leg per `RUNTIME_ASSET_TARGETS` entry, each on the runner the release uses for that target

#### Scenario: Windows leg runs the archive path without bash
- **WHEN** the win32-x64 leg runs
- **THEN** it SHALL execute `scripts/build-runtime-asset.mjs` in the default Windows shell and log the asset name, size and sha512

#### Scenario: Asset resolves only from the loopback registry
- **WHEN** a leg builds its asset
- **THEN** `npm_config_registry` SHALL be a loopback URL during the asset build, and `npm view @blackbelt-technology/pi-dashboard-server@<nightly> --registry https://registry.npmjs.org` SHALL return `E404` afterwards

### Requirement: The nightly runtime-asset job SHALL be reported and independent of the npm canary

The nightly `runtime-asset` job SHALL be listed in `report.needs`, SHALL NOT list `verify-publish` in `needs`, and SHALL NOT upload any artifact.

#### Scenario: Rehearsal asset is never shipped
- **WHEN** the nightly `runtime-asset` job completes
- **THEN** no artifact named `electron-runtime-*` SHALL exist on the run

#### Scenario: A failing asset leg reddens the night
- **WHEN** any `runtime-asset` leg fails
- **THEN** the `report` job SHALL list that leg by name in the `nightly` issue on a scheduled run

#### Scenario: An npm@latest failure does not skip the asset legs
- **WHEN** `verify-publish` fails
- **THEN** every `runtime-asset` leg SHALL still run
