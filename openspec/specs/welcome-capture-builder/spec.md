# welcome-capture-builder Specification

## Purpose
TBD - created by archiving change add-welcome-tutorial. Update Purpose after archive.

## Requirements

### Requirement: Stable tour anchors in the client
Client components referenced by the tutorial SHALL carry `data-tour="<id>"` attributes. Every anchor referenced by the shot manifest or anatomy SHALL exist in client source; a missing anchor SHALL fail the lint gate.

#### Scenario: Renamed anchor breaks the gate
- **GIVEN** the manifest references `data-tour="E-directory-card"`
- **WHEN** that attribute is removed from the client
- **THEN** the welcome lint test SHALL fail

### Requirement: Live specimens
The tutorial SHALL render self-contained client components as specimens using typed fixtures inside a `SpecimenProvider` that supplies a mock store, mock API, in-memory storage, theme and language. Specimens SHALL NOT perform network requests to the dashboard. The welcome bundle SHALL NOT import `monaco-editor`, `xterm` or `mermaid`.

#### Scenario: Specimen follows component changes
- **WHEN** a specimen's component changes its props in a type-incompatible way
- **THEN** the welcome build SHALL fail type checking

#### Scenario: Forbidden import
- **WHEN** a welcome module imports `monaco-editor`
- **THEN** the lint gate SHALL fail

### Requirement: Reproducible screenshot builder
The tutorial's screenshots SHALL be produced by the docs-site capture pipeline (`packages/docs-site/capture`, `run.mjs --set welcome`): the same docker harness, docs fixture HOME (synthetic sessions, git repo with uncommitted changes, OpenSpec board, goals, automations, faux provider), `Step` language and recorder as the end-user docs frames. The shot manifest (`packages/welcome/capture/shots.manifest.ts`) SHALL declare, per `<Shot id>`, a docs-site target with route, one viewport, setup steps, a readiness locator, an optional crop and optional network stubs. The pipeline SHALL write `shots/en/{light|dark}/{id}.webp` (light and dark from one page state) into `packages/server/welcome/shots`, with the clock frozen and animations disabled, and SHALL replace that directory only when every manifest id exists in both themes as a WebP within the size budget. Password inputs SHALL be masked in every capture.

#### Scenario: A failed shot keeps the shipped set
- **WHEN** one manifest entry cannot reach its readiness locator
- **THEN** the run SHALL fail, name the entry, and leave `packages/server/welcome/shots/en` untouched

#### Scenario: Both themes from one state
- **WHEN** an entry is captured
- **THEN** the light and dark files SHALL come from the same page state and SHALL differ

#### Scenario: Secret regions masked
- **WHEN** a page shows a password input
- **THEN** the input SHALL be masked in the output

### Requirement: Screenshots ship with the dashboard
The tutorial's screenshots SHALL ship in the server package (`en` only) and SHALL be replaced together with the rest of the tutorial on every upgrade. There SHALL be no runtime "Refresh screenshots" or "Reset to shipped": the capture needs the docs harness (a seeded docker instance) and cannot run against a user's own server. The first-party bridge verb `refreshShots` SHALL stay in the protocol and SHALL answer with a "not available" notice without any request or change.

#### Scenario: Refresh verb is a no-op notice
- **WHEN** the first-party frame sends `refreshShots`
- **THEN** the host SHALL show that refreshing screenshots is not available and SHALL make no request

#### Scenario: Upgrade replaces shots
- **WHEN** the installed tutorial version differs from the shipped one
- **THEN** the boot copy SHALL replace `shots/` together with the rest of the directory

### Requirement: Drift detection
The build SHALL fail when a figure id is missing from the manifest or unused, when i18n keys differ between languages, or when a referenced anchor is missing. The committed shots SHALL match the manifest (exactly `{light|dark}/{id}.webp` per id, real WebP, within budget), and the manifest's test ids and plugin ownership SHALL pass the docs-site drift check.

#### Scenario: Stale or partial shot set blocks
- **WHEN** a committed shot is missing for a manifest id, or a file is not in the manifest
- **THEN** the welcome test suite SHALL fail

#### Scenario: Missing translation blocks the build
- **WHEN** a key exists in `en` but not in `hu`
- **THEN** the welcome build SHALL fail
