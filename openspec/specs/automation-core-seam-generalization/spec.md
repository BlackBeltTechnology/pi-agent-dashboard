# automation-core-seam-generalization Specification

## Purpose
TBD - created by archiving change decouple-automation-plugin-core-hooks. Update Purpose after archive.

## Requirements

### Requirement: Core event seam and session grouping carry zero automation literals
Core `plugin-event-seam.ts`, `server.ts`, `session-meta.ts`, `types.ts`, `session-grouping.ts`, and `dashboard-plugin/slot-{types,props}.ts` SHALL use generic plugin seams instead of naming `automation`.

#### Scenario: Action-provider plugin events remain deliverable to automation-plugin
- **WHEN** a plugin registers an action provider service and emits an event declared in its manifest
- **THEN** `plugin-event-seam.ts` SHALL authorize delivery through the generic service-prefix seam without hardcoding `"automation"`.

#### Scenario: Hidden background sessions stay hidden in session grouping
- **WHEN** `automation-plugin` spawns a background run session with default hidden visibility
- **THEN** `session-grouping.ts` SHALL hide it unless the user toggles show-hidden, without checking `s.kind === "automation"`.

#### Scenario: Plugin boundary gate sees zero automation fix rows
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** zero `automation` `disposition: "fix"` rows SHALL remain in `scripts/plugin-boundary-allowlist.json`.
