# Spec Delta

## Purpose

Guarantees that the dashboard builds, tests and runs without the flows and subagents plugins, and accepts them as runtime-delivered `pi-package` plugins shipped by their producer packages.

## ADDED Requirements

### Requirement: The dashboard SHALL run with the flows and subagents plugins absent

With neither plugin loaded, the dashboard SHALL start, list and open sessions, and replay transcripts that contain flow and subagent activity. Their tool calls SHALL render generically. Event and entry types that only the absent plugin owns SHALL be treated as unowned. The absence SHALL cause no error card, console error or failed request.

#### Scenario: Transcript with subagent and flow activity replays
- **GIVEN** a session transcript containing `Agent`, `AgentControl`, `flow_run` and `flow_write` tool calls and `subagent_*` / `flow_*` events
- **WHEN** it is opened on a dashboard with neither plugin loaded
- **THEN** the tool calls SHALL render as generic tool rows that settle (no spinner left running)
- **AND** every other transcript row SHALL render as it does with the plugins loaded

#### Scenario: Flow entries without the flows plugin
- **GIVEN** a transcript with `flow-event` custom entries and no flows plugin loaded
- **WHEN** the transcript is opened
- **THEN** those entries SHALL render through the generic custom-entry fallback
- **AND** a group in the user's `custom-event-groups.json` whose pattern matches them SHALL still decide their visibility

#### Scenario: Session card has no empty flows section
- **WHEN** a session card renders with no plugin claiming `session-card-flows`
- **THEN** no FLOWS subcard and no empty placeholder SHALL render

### Requirement: The monorepo SHALL build and test without the two plugins

The repository SHALL install, type-check, build and pass its unit suites when `packages/flows-plugin` and `packages/subagents-plugin` do not exist and the plugin registry has been regenerated. No other package's manifest, source, test, fixture, build script, lint baseline or docker image SHALL reference either package by import, by path or by package name. Producer catalog data and allowlisted registry rows are exempt.

#### Scenario: Removal check passes
- **WHEN** a CI job deletes both plugin directories, regenerates the plugin registry, and runs install, type-check, build and the unit suites
- **THEN** every step SHALL pass

#### Scenario: No package depends on them
- **WHEN** every `package.json` in the repository is inspected
- **THEN** none SHALL list the flows or subagents plugin package in any dependency field

### Requirement: The plugins SHALL be deliverable as runtime plugins

Each plugin SHALL have a `pi-dashboard-plugin` manifest that declares a prebuilt `clientBundle` and a `hostApi` range, built with the SDK preset, and SHALL reach host components and host state only through import-mapped modules and the UI primitive registry. Its manifest `id` SHALL stay `flows` / `subagents`, so existing plugin config and enablement carry over. On a dashboard whose repository has no copy of the plugin, installed as a `pi-package` and trusted, it SHALL work as it does bundled.

#### Scenario: Installed package becomes a runtime plugin
- **GIVEN** a dashboard built from a tree without `packages/flows-plugin`
- **WHEN** the flows plugin package is installed as a `pi-package`
- **THEN** the flows plugin SHALL be discovered with source `pi-package`
- **AND** its status SHALL report the refusal reason until the operator trusts it

#### Scenario: Host context reaches the runtime plugin
- **GIVEN** the flows plugin is runtime-delivered and trusted
- **WHEN** the session card's action menu opens
- **THEN** the flows menu claim SHALL observe the menu as open

### Requirement: Trust for the externalized plugins SHALL stay default-deny

Delivered as `pi-package` plugins, the flows and subagents plugins SHALL receive no trust exemption for being first-party. Their server entry SHALL load only after the operator grants server trust, and their client only after the operator pins its content hash. Until then the dashboard SHALL behave as if the plugin were absent and SHALL show the refusal reason in the plugin list.

#### Scenario: Untrusted plugin is inert
- **GIVEN** the subagents plugin package is installed and not trusted
- **WHEN** a session runs an `Agent` tool call
- **THEN** the row SHALL render generically
- **AND** the plugin list SHALL show the subagents plugin as refused with reason `untrusted` or `server-untrusted`

#### Scenario: Trust activates without a page reload
- **WHEN** a local operator grants server trust and pins the client hash for the subagents plugin
- **THEN** the subagents claims SHALL render after the `plugins_changed` broadcast without a page reload
- **AND** its event groups SHALL apply from the next server start

### Requirement: An end-to-end lane SHALL cover both delivery modes

The end-to-end suite SHALL run the flows and subagents scenarios with both plugins delivered as trusted runtime plugins, and SHALL run a smoke scenario with both plugins absent.

#### Scenario: Runtime-delivered lane
- **WHEN** the harness runs a dashboard built from a tree without both plugin packages, installs both as `pi-package` plugins from packed tarballs and trusts them
- **THEN** the flows and subagents end-to-end specs SHALL pass

#### Scenario: Absent lane
- **WHEN** the harness runs a dashboard built from a tree without both plugin packages and installs neither
- **THEN** the absent-plugin smoke scenario SHALL pass
