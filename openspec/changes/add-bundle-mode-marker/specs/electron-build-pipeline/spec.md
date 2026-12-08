# electron-build-pipeline — delta

## ADDED Requirements

### Requirement: Bundle install mode recorded in the runtime manifest

Every successful `bundle-server.mjs` run SHALL record in `resources/server/runtime-manifest.json` how the bundle's dependencies were installed (`installMode`: `"release-lock"`, `"floating"` or `"source-only"`) and when it was bundled (`bundledAt`). A build that installs dependencies after a source-only step SHALL verify the installed tree, then restamp `installMode` before packaging. The fields are diagnostic hints, never a trust boundary.

#### Scenario: Source-only bundle is marked

- **WHEN** `node packages/electron/scripts/bundle-server.mjs --source-only` completes
- **THEN** `resources/server/runtime-manifest.json` SHALL parse via `parseRuntimeManifest` with `origin: "bundled"`, `installMode: "source-only"`, no `lockVersion`, and a `bundledAt` ISO-8601 timestamp (`new Date().toISOString()`, captured once at run start)

#### Scenario: Full bundle is marked with its install path

- **WHEN** `bundle-server.mjs` runs without `--source-only` AND exits successfully
- **THEN** the manifest SHALL record `installMode: "floating"` for a range-based `npm install`, or `installMode: "release-lock"` plus `lockVersion` for a `--release-lock=<X>` `npm ci` install
- **AND** it SHALL record a `bundledAt` ISO-8601 timestamp

#### Scenario: Failed bundle runs carry no stamp obligation

- **WHEN** `bundle-server.mjs` exits non-zero (e.g. a misused release-lock input)
- **THEN** the run SHALL NOT be required to write or update `runtime-manifest.json`
- **AND** a misused release-lock input SHALL still exit before installing or stamping anything

#### Scenario: Docker cross-build restamps after its in-container install

- **WHEN** `packages/electron/scripts/docker-make.sh` runs `bundle-server.mjs --source-only`, installs dependencies in the container and finalizes the layout
- **AND** the finalized tree contains the canonical server entry `node_modules/@blackbelt-technology/pi-dashboard-server/src/cli.ts` and a readable installed pi version (`node_modules/@earendil-works/pi-coding-agent/package.json`)
- **THEN** it SHALL rewrite the manifest to `installMode: "floating"`, setting `piVersion` from the installed pi and keeping `bundledAt`
- **AND** the restamp SHALL fail the build when the manifest is missing, invalid, or not `installMode: "source-only"`

#### Scenario: Docker restamp refuses an incomplete tree

- **WHEN** the in-container install left the tree without the canonical server entry or without a readable installed pi version (the install step's own exit status stays ignored)
- **THEN** the restamp SHALL exit non-zero, failing the `set -e` Docker build
- **AND** it SHALL NOT rewrite the manifest

#### Scenario: Manifest schema accepts the new values only in valid combinations

- **WHEN** `parseRuntimeManifest` reads a manifest
- **THEN** it SHALL accept `installMode: "source-only"` and any non-empty string `bundledAt` (producers write ISO-8601; the reader deliberately does not parse the date)
- **AND** it SHALL reject a non-string or empty `bundledAt`, an unknown `installMode`, and `lockVersion` with any `installMode` other than `"release-lock"`

#### Scenario: Marker is not a security boundary

- **WHEN** the Electron app or server reads `installMode` or `bundledAt` at runtime
- **THEN** it SHALL use them only for diagnostics and user-facing messages, never for trust or update decisions
- **AND** build-time gates (`assert-release-lock-bundle.mjs`) SHALL keep their existing `installMode`/`lockVersion` checks
