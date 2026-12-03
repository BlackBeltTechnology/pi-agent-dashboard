# first-party-plugin-decoupling Specification

## Purpose
Guarantees that the flows and subagents plugins are decoupled from the rest of the monorepo: all flows- and subagents-specific code lives only in `packages/flows-plugin` and `packages/subagents-plugin`; every other package reaches them only through generic seams. The plugins stay in the repository and stay build-time bundled. Core builds, tests and runs with both packages absent, and both packages also load as runtime `pi-package` plugins.

## Requirements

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

### Requirement: The monorepo SHALL build and test without the two plugin packages

The repository SHALL install, type-check, build and pass its unit suites when `packages/flows-plugin` and `packages/subagents-plugin` do not exist. Outside the two packages, only the bundling seams SHALL reference them: client `package.json` dependencies, the generated plugin registry, server `bundledPlugins`, and reasoned allowlist rows. `scripts/make-removal-tree.mjs` SHALL build the absent tree by dropping both packages and exactly those seams.

#### Scenario: Removal check passes
- **WHEN** a CI job builds the removal tree and runs install, type-check, build and the unit suites in it
- **THEN** every step SHALL pass

#### Scenario: Only the bundling seams name the packages
- **WHEN** every `package.json` in the repository is inspected
- **THEN** only `packages/client/package.json` dependencies and `packages/server/package.json#piDashboard.bundledPlugins` SHALL name the flows or subagents plugin package

#### Scenario: Default build still bundles both plugins
- **WHEN** the dashboard is built from the full tree
- **THEN** both plugins SHALL be bundled and loaded with no trust grant, as before this change

### Requirement: The plugins SHALL also load as runtime plugins

Each plugin manifest SHALL declare a prebuilt `clientBundle` and a `hostApi` range, built with the SDK preset. Each plugin SHALL reach host components and host state only through import-mapped modules and the UI primitive registry. Manifest ids stay `flows` / `subagents`. Installed as a `pi-package` on a dashboard built from the removal tree and trusted, each plugin SHALL work as it does bundled.

#### Scenario: Installed package becomes a runtime plugin
- **GIVEN** a dashboard built from the removal tree
- **WHEN** the flows plugin package is installed as a `pi-package`
- **THEN** the flows plugin SHALL be discovered with source `pi-package`
- **AND** its status SHALL report the refusal reason until the operator trusts it

#### Scenario: Host context reaches the runtime plugin
- **GIVEN** the flows plugin is runtime-delivered and trusted
- **WHEN** the session card's action menu opens
- **THEN** the flows menu claim SHALL observe the menu as open

### Requirement: Runtime-delivered plugins SHALL stay default-deny

Delivered as `pi-package` plugins, the flows and subagents plugins SHALL receive no trust exemption for being first-party. Their server entry SHALL load only after the operator grants server trust, and their client only after the operator pins its content hash. Until then the dashboard SHALL behave as if the plugin were absent and SHALL show the refusal reason in the plugin list. The bundled path is unchanged.

#### Scenario: Untrusted plugin is inert
- **GIVEN** the subagents plugin package is installed as a `pi-package` on the removal tree and not trusted
- **WHEN** a session runs an `Agent` tool call
- **THEN** the row SHALL render generically
- **AND** the plugin list SHALL show the subagents plugin as refused with reason `untrusted` or `server-untrusted`

#### Scenario: Trust activates without a page reload
- **WHEN** a local operator grants server trust and pins the client hash for the subagents plugin
- **THEN** the subagents claims SHALL render after the `plugins_changed` broadcast without a page reload
- **AND** its event groups SHALL apply from the next server start

### Requirement: An end-to-end lane SHALL cover runtime and absent delivery

The end-to-end suite SHALL run the flows and subagents scenarios with both plugins delivered as trusted runtime plugins on the removal tree, and SHALL run a smoke scenario with both plugins absent. The default lane keeps both plugins bundled.

#### Scenario: Runtime-delivered lane
- **WHEN** the harness runs a dashboard built from the removal tree, installs both plugins as `pi-package` plugins from packed tarballs and trusts them
- **THEN** the flows and subagents end-to-end specs SHALL pass

#### Scenario: Absent lane
- **WHEN** the harness runs a dashboard built from the removal tree and installs neither
- **THEN** the absent-plugin smoke scenario SHALL pass

### Requirement: No package outside the two plugins SHALL hold flows- or subagents-specific code

Production sources of every package other than `packages/flows-plugin` and `packages/subagents-plugin` (core packages and other plugins such as `automation-plugin`, `roles-plugin`, `mcp-server-plugin`) SHALL NOT contain flows- or subagents-specific code. They SHALL reach the two plugins only through generic seams: slot claims, manifest declarations, `ctx.provide` / `consumeAll` contributions, bus channels and plugin-registered handlers. Tests, generated files and i18n catalogs are exempt.

#### Scenario: Seams replace named branches
- **WHEN** core and the other plugins are searched for branches on a flows or subagents id, route, action kind or prompt type
- **THEN** none SHALL be found outside reasoned allowlist rows

### Requirement: A boundary gate SHALL enforce the plugin boundary

A boundary gate SHALL fail, naming file and line, on each of these shapes in the sources the previous requirement covers: the plugin ids `"flows"` or `"subagents"` as literals in a table, list, switch or comparison; a path under `/api/plugins/flows/` or `/api/plugins/subagents/`; the literals `"flows.run"` and `"architect-prompt"`; the key `toolCalls.agent` or an `agent` key in a core `toolCalls` default. Only reasoned allowlist rows exempt an occurrence; stale rows SHALL be reported.

#### Scenario: Planted plugin-id literal fails
- **WHEN** `packages/shared/src/card-sections.ts` gains `"flows"` in a section-id list
- **THEN** the boundary gate SHALL fail and name the file and line

#### Scenario: Planted plugin route fails
- **WHEN** `packages/shared/src/route-tiers.ts` or `packages/mcp-server-plugin/src/server/tools.denylist.ts` gains a row under `/api/plugins/subagents/`
- **THEN** the boundary gate SHALL fail and name the file and line

#### Scenario: Planted action and prompt literals fail
- **WHEN** `packages/automation-plugin/src/client/AutomationBoard.tsx` compares a kind to `"flows.run"`, or `packages/dashboard-plugin-runtime/src/prompt-component-registry.ts` registers `"architect-prompt"`
- **THEN** the boundary gate SHALL fail and name the file and line

#### Scenario: Planted agent pref key fails
- **WHEN** a core `toolCalls` default or settings toggle names `agent`
- **THEN** the boundary gate SHALL fail and name the file and line

#### Scenario: Catalog data passes with a reason
- **WHEN** a recommended-extensions catalog row names the `pi-flows` package and an allowlist row with a reason covers it
- **THEN** the boundary gate SHALL pass

#### Scenario: Current tree passes
- **WHEN** the boundary gate runs on the tree after phase 7
- **THEN** it SHALL pass with no stale allowlist row

### Requirement: Core prompt registry SHALL pre-register only core prompt types

`packages/dashboard-plugin-runtime/src/prompt-component-registry.ts` SHALL pre-register only prompt types that core renders. A plugin that needs a prompt type SHALL register it from its own package through the registry's public API. A type with no renderer anywhere SHALL be deleted.

#### Scenario: No architect prompt in core
- **WHEN** the prompt component registry is read with no plugin loaded
- **THEN** it SHALL contain no `architect-prompt` entry

### Requirement: Core ask_user normalization SHALL hold no producer-specific alias

The extension's `ask_user` argument normalization SHALL hold no parameter alias that only one producer sends. An alias a producer still needs SHALL be contributed by that producer's plugin bridge through a generic argument-alias registration on the bridge, and SHALL apply only while that bridge is loaded.

#### Scenario: Flows alias applies with the flows bridge
- **GIVEN** the flows plugin bridge is loaded and registered the alias `allowCustom` → `allowOther`
- **WHEN** an `ask_user` call arrives with `allowCustom: "true"` and no `allowOther`
- **THEN** the normalized arguments SHALL have `allowOther: true` and no `allowCustom`

#### Scenario: No alias without the flows bridge
- **GIVEN** no bridge registered an alias
- **WHEN** an `ask_user` call arrives with `allowCustom: true`
- **THEN** `allowCustom` SHALL be ignored and `allowOther` SHALL stay absent
