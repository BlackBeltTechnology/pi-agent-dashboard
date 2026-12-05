## MODIFIED Requirements

### Requirement: Recommended-extension external requirements are declared and probed
`RecommendedExtension` SHALL support an optional `requires` declaration (`piExtensions` / `binaries` / `services`), and the recommended route SHALL surface a live probe result per requirement.

#### Scenario: requires declared and probed
- **WHEN** a recommended entry declares `requires` (e.g. `@blackbelt-technology/pi-dashboard-video-transcription` binaries `ffmpeg` and `ffprobe`)
- **THEN** `GET /api/packages/recommended` SHALL return a structured probe (`{ name, satisfied }` per category) computed with the same probe used for dashboard-plugin `requires`, and `RecommendedExtensions.tsx` SHALL render satisfied/missing state

#### Scenario: native npm deps are NOT declared as requires
- **WHEN** an extension's only external dependency is a native npm module it bundles (e.g. hermes → `better-sqlite3`)
- **THEN** it SHALL NOT declare that module under `requires.binaries` — a bundled native dep is not a user-provided system requirement

#### Scenario: unknown service names are not declared
- **WHEN** an extension's external requirement is a service absent from the closed probe registry (e.g. a self-hosted analytics server)
- **THEN** it SHALL NOT declare that name under `requires.services` (it would always report unsatisfied); the need is surfaced via the companion dashboard plugin instead
