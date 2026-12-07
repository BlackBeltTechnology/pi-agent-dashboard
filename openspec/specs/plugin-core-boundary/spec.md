# plugin-core-boundary Specification

## Purpose
TBD - created by archiving change decouple-plugins-from-core. Update Purpose after archive.

## Requirements

### Requirement: Plugin set is derived from manifests

The boundary gate SHALL classify a workspace package as a plugin if and only if its `package.json` declares a `pi-dashboard-plugin` field or an adjacent `dashboard-plugin.json` exists. Every other workspace package SHALL be classified as core. The gate SHALL NOT use package-name patterns to classify packages.

#### Scenario: Suffix-less plugin is classified as a plugin
- **WHEN** `packages/apple-tools/package.json` declares `pi-dashboard-plugin` and its name has no `-plugin` suffix
- **THEN** the gate SHALL treat `apple-tools` as a plugin, and an import of it from `packages/server/src` SHALL be reported

#### Scenario: Non-plugin library is core
- **WHEN** `packages/mcp-core/package.json` declares no plugin manifest
- **THEN** the gate SHALL treat it as core, and plugins MAY import it

### Requirement: Core and plugins SHALL NOT import plugin packages

The gate SHALL report every edge from a core package to a plugin package, and every edge from one plugin to a different plugin. The edge forms are:
- module specifiers in any import, export or `require` form;
- `vi.mock`/`jest.mock` literals;
- `package.json` dependency fields;
- CSS `@source`;
- relative paths into another package.

Comments, plain strings and self-imports SHALL NOT be reported.

#### Scenario: New core import fails the gate
- **WHEN** a change adds `import { x } from "@blackbelt-technology/pi-dashboard-roles-plugin"` to `packages/shared/src/foo.ts`
- **THEN** `npm run check:plugin-boundary` SHALL exit non-zero and print `NEW [prod] packages/shared/src/foo.ts → roles-plugin`

#### Scenario: Every import form is an edge
- **WHEN** a core file references a plugin by `import type`, `export * from`, `import("…")` with a template literal, `require("…")`, `type T = import("…").X`, or `vi.mock("…")`
- **THEN** the gate SHALL report each as an edge

#### Scenario: Dependency and stylesheet edges
- **WHEN** a core `package.json` other than the exempt client dependencies lists a plugin in `dependencies`, `devDependencies`, `peerDependencies` or `optionalDependencies`, or a hand-written core CSS file has `@source "../../goal-plugin/src/client"`
- **THEN** the gate SHALL report the edge with kind `pkg` or `css`

#### Scenario: Plugin-to-plugin import fails the gate
- **WHEN** `packages/chat-gateway/src/server/team/tier.ts` imports `@blackbelt-technology/pi-dashboard-mcp-server-plugin/manifest` and no allowlist row covers it
- **THEN** the gate SHALL report the edge as a violation

#### Scenario: Comment mention is not an edge
- **WHEN** a core file mentions `roles-plugin` only inside a comment
- **THEN** the gate SHALL report nothing for that file

### Requirement: Exemptions are explicit, narrow and manifest-derived

The gate SHALL exempt exactly: `packages/client/src/generated/plugin-registry.tsx`; `packages/client/src/generated/plugin-sources.css`; `packages/client/package.json` `dependencies` on plugins in the manifest-derived bundle set (non-fixture, declares `client`, under `<repo>/packages`); and fixture-plugin (`fixture: true`) imports from tests or `devDependencies`. Exemptions SHALL be computed from manifests on every run, never stored as rows. Anything outside them SHALL be reported.

#### Scenario: Generated registry is exempt
- **WHEN** `plugin-registry.tsx` imports every bundled plugin
- **THEN** the gate SHALL report no edge for that file

#### Scenario: New bundled plugin needs no allowlist row
- **WHEN** a change adds a new plugin package under `packages/` with a `client` entry, adds it to `packages/client/package.json` dependencies, and the vite plugin emits its `@source` line
- **THEN** the gate SHALL report no edge for the client dependency or the generated stylesheet, and the allowlist SHALL NOT change

#### Scenario: Client dependency on a client-less plugin is reported
- **WHEN** `packages/client/package.json` lists a plugin that declares no `client` entry
- **THEN** the gate SHALL report the edge with kind `pkg`

#### Scenario: Fixture plugin in production code is reported
- **WHEN** `packages/client/src/App.tsx` imports `demo-plugin`
- **THEN** the gate SHALL report the edge even though `demo-plugin` is a fixture

### Requirement: Ratcheting allowlist

Known edges SHALL be listed in `scripts/plugin-boundary-allowlist.json`, one row per `(from, to)` pair, each carrying `kind`, `reason`, `disposition` and `removedBy`. The gate SHALL fail on an edge with no row (NEW) and on a row matching no current edge (STALE). Edge-row `disposition` SHALL be `integration-keep` or `fix`, and the gate SHALL reject any other value. Permanent edge rows (disposition `integration-keep`) SHALL be limited to core integration tests and test setup files that need a plugin plus core internals, and their `devDependencies` entry; the gate SHALL reject an `integration-keep` row on any edge whose kind is not `test` or a `devDependencies` `pkg` edge; `reason` SHALL name the guarded core contract. This limit applies to edge rows only; plugin-literal `keep` rows are governed by their own requirement.

#### Scenario: Removing an edge without deleting its row fails
- **WHEN** an inversion removes the import in `packages/client/src/lib/package/anthropic-peer.ts` but leaves its allowlist row
- **THEN** the gate SHALL exit non-zero with `STALE allowlist entry … delete it`

#### Scenario: Current tree is green
- **WHEN** the gate runs on a tree whose every edge has exactly one row
- **THEN** it SHALL exit zero

#### Scenario: Re-seeding preserves annotations
- **WHEN** a maintainer runs the gate with `--write-baseline`
- **THEN** the allowlist SHALL be rewritten from current edges, keeping `reason`, `disposition` and `removedBy` for rows that still match

#### Scenario: Line churn does not invalidate rows
- **WHEN** a file with an allowlisted edge gains lines above the import
- **THEN** the gate SHALL still match the row

#### Scenario: Server integration tests stay allowlisted
- **WHEN** `packages/server/src/__tests__/mcp-manifest-completeness.test.ts` imports `mcp-server-plugin` to check core `ROUTE_TIERS` coverage
- **THEN** its row SHALL carry disposition `integration-keep`, and the gate SHALL accept it together with the server's `mcp-server-plugin` devDependency row

#### Scenario: Replay setup file that registers a plugin slice
- **WHEN** the server vitest setup imports the subagents plugin's reducer slice so core replay suites keep asserting subagent state
- **THEN** the PR that adds the import SHALL add its `integration-keep` row naming the replay contract, and the gate SHALL accept it

#### Scenario: Production edge marked integration-keep is rejected
- **WHEN** a row for a `prod` edge from `packages/server/src/server.ts`, or a `css` edge from a core stylesheet, carries disposition `integration-keep`
- **THEN** the gate SHALL exit non-zero naming the row

#### Scenario: Unknown edge disposition is rejected
- **WHEN** an edge row carries disposition `keep`
- **THEN** the gate SHALL exit with a script error naming the row

### Requirement: Gate runs in the standard test and ship paths

The gate SHALL run:

- from vitest wrappers in the `scripts` vitest project that are not on the slow-tier manifest and that the affected-test selector selects only for diffs touching `packages/**` or `scripts/**` (never for a diff confined to `docs/`, `openspec/` or `.github/`);
- on pull requests in default mode with the base-branch debt comparison;
- in `--strict` mode on pushes to `develop` whose selection includes the wrapper, and in the nightly test run;
- as `npm run check:plugin-boundary`;
- in the ship gate next to `scripts/check-conventions.mjs`.

It SHALL add no new dependency.

#### Scenario: npm test catches a new edge
- **WHEN** a contributor adds a core→plugin import and runs `npm test`
- **THEN** the run SHALL fail with the gate's NEW report

#### Scenario: Pull request with a new core→plugin import fails CI
- **WHEN** a pull request adds `import "@blackbelt-technology/pi-dashboard-goal-plugin"` to `packages/server/src/server.ts`
- **THEN** the affected-test selection SHALL include the boundary wrapper and the CI unit job SHALL fail

#### Scenario: Docs-only pull request skips the gate
- **WHEN** a pull request touches only files under `docs/` and `openspec/changes/`
- **THEN** the affected-test selection SHALL NOT include any boundary wrapper

#### Scenario: Develop push runs strict
- **WHEN** a push to `develop` touches `packages/server/src/server.ts` and `fix` rows still match
- **THEN** the boundary wrapper SHALL run the gate with `--strict` and the CI unit job SHALL fail

### Requirement: Core MCP configuration uses the mcp-core library

Core packages and plugins that need MCP configuration behaviour SHALL import it from the non-plugin library `@blackbelt-technology/pi-dashboard-mcp-core`. Core SHALL NOT depend on the mcp-client plugin being enabled or loaded for MCP configuration features it owns.

#### Scenario: Radius MCP without mcp-client
- **WHEN** the mcp-client plugin is disabled and a Radius MCP configuration route is called
- **THEN** the route SHALL behave as it did before this change, using the `mcp-core` service factory

#### Scenario: mcp-server legacy migration
- **WHEN** the mcp-server plugin runs its legacy `mcp.json` migration
- **THEN** it SHALL obtain `createRealConfigIO` from `mcp-core`, and its `package.json` SHALL list no mcp-client plugin dependency of any kind

### Requirement: Core sources SHALL NOT contain flow string literals
The gate SHALL fail on a string literal that starts with `flow:`, `flow_` or `flow-`, or that contains `pi-flows`, in non-test core sources under `packages/{extension,server,shared,client}/src`, unless the occurrence is allowlisted in `scripts/plugin-boundary-allowlist.json` (for example catalog data in `recommended-extensions.ts`). Comments SHALL be ignored. Test files SHALL NOT be checked. The generated `packages/client/src/generated/plugin-registry.tsx` SHALL be exempt.

#### Scenario: New flow channel literal fails the gate
- **WHEN** a change adds `pi.events.on("flow:complete", ...)` to `packages/extension/src/bridge.ts`
- **THEN** `npm run check:plugin-boundary` SHALL exit non-zero and report the literal

#### Scenario: Flow message type literal fails the gate
- **WHEN** a change adds `case "flow_control":` to `packages/server/src/pairing/browser-gateway.ts`
- **THEN** the gate SHALL report the literal as a violation

#### Scenario: Allowlisted catalog data passes
- **WHEN** `recommended-extensions.ts` contains the literal `"pi-flows"` and an allowlist row covers it
- **THEN** the gate SHALL report nothing for that literal

#### Scenario: Comment mention is ignored
- **WHEN** a core file mentions `flow:complete` only inside a comment
- **THEN** the gate SHALL report nothing for that file

#### Scenario: Test files are not checked
- **WHEN** `packages/shared/src/__tests__/state-replay.test.ts` contains `"flow-event"`
- **THEN** the gate SHALL report nothing for that file

#### Scenario: Planted flow-event literal fails the gate
- **WHEN** a change adds the literal `"flow-event"` to a non-test file in `packages/shared/src`
- **THEN** `npm run check:plugin-boundary` SHALL exit non-zero and report the literal

#### Scenario: Generated plugin registry is exempt
- **WHEN** `packages/client/src/generated/plugin-registry.tsx` contains a literal naming the flows plugin
- **THEN** the gate SHALL report nothing for that file

### Requirement: Core sources SHALL NOT name plugins
The gate SHALL report every non-test core literal (string, or any template part, under `packages/{client,server,extension,shared}/src`) that names a plugin, using the forms in the scenarios. Ids, customTypes and package names SHALL be read from manifests and `package.json` on every run. Comments, test files, `*.d.ts` files and `packages/client/src/generated/**` SHALL NOT be checked.

#### Scenario: Bare common-word id is reported
- **WHEN** a non-test core file contains the literal `"browser"` and a plugin manifest declares id `browser`
- **THEN** the gate SHALL report the file, line and literal

#### Scenario: Dot and colon namespaces are reported
- **WHEN** a change adds the key `"grammar.checking"` to `packages/client/src/lib/i18n/i18n-hu.ts`, or the literal `"team:skill"` to an extension file
- **THEN** the gate SHALL report each literal as NEW

#### Scenario: Hyphen and underscore prefixes are reported
- **WHEN** a core file contains `"kb-panel"` or `"grammar_check"`
- **THEN** the gate SHALL report both literals

#### Scenario: Plugin i18n namespace is reported
- **WHEN** a core file contains `"plugin.kb.title"`
- **THEN** the gate SHALL report the literal

#### Scenario: Plugin route anywhere in a literal is reported
- **WHEN** a core file contains `"/api/plugins/gmail/accounts/:sub"`, or the template `` `${origin}/api/plugins/gmail` ``
- **THEN** the gate SHALL report both

#### Scenario: Route prefix needs a path boundary
- **WHEN** a core file contains `"/api/plugins/goalkeeper"` or `"goals-panel"` and the only matching plugin id is `goal`
- **THEN** the gate SHALL NOT report either literal

#### Scenario: Plugin customType is reported
- **WHEN** a manifest claim declares `customType: "web-search-results"` and a non-test core file contains that literal
- **THEN** the gate SHALL report the literal

#### Scenario: Plugin package name is reported
- **WHEN** a non-test core file contains the plugin's `package.json` name, e.g. `"@blackbelt-technology/pi-dashboard-mcp-client-plugin"`
- **THEN** the gate SHALL report the literal

#### Scenario: Id derived from manifests, not hardcoded
- **WHEN** a new plugin package with manifest id `zeta` is added and a core file contains `"zeta.title"`
- **THEN** the gate SHALL report the literal without any change to the gate script

#### Scenario: Excluded files are not checked
- **WHEN** the id `kb` appears only in a comment in a core file, in `packages/client/src/__tests__/x.test.tsx`, in a `*.d.ts` file and in `packages/client/src/generated/plugin-registry.tsx`
- **THEN** the gate SHALL report nothing for those occurrences

### Requirement: Plugin ids SHALL be unique
The gate SHALL fail when two workspace plugin packages declare the same manifest id, naming both packages. The check SHALL run in every mode, including `--write-baseline`, and SHALL NOT be allowlistable.

#### Scenario: Duplicate id fails
- **WHEN** `packages/a-plugin` and `packages/b-plugin` both declare manifest id `notes`
- **THEN** the gate SHALL exit non-zero naming both package directories and the id

#### Scenario: Unique ids pass
- **WHEN** every workspace plugin declares a distinct id
- **THEN** the gate SHALL report no id violation

### Requirement: Plugin-literal allowlist ratchets with a count and a disposition
Known plugin-literal hits SHALL be listed in the allowlist's `pluginLiteralRows`, one row per `(file, literal)` (no line numbers), carrying `count`, a non-placeholder `reason` and a `disposition` of `keep` or `fix`. Default mode SHALL fail on a hit with no row or above its `count` (NEW), and on a row with fewer occurrences (STALE).

#### Scenario: Existing debt passes in default mode
- **WHEN** `route-tiers.ts` contains `"/api/plugins/gmail/accounts/:sub"` once and a `fix` row with `count: 1` covers it
- **THEN** the default-mode gate SHALL report nothing for it and exit zero

#### Scenario: Another occurrence in an allowlisted file is NEW
- **WHEN** a second `"browser"` literal is added to a file whose row has `count: 1`
- **THEN** the gate SHALL exit non-zero and report the literal as NEW

#### Scenario: Paid-down debt leaves a stale row
- **WHEN** the literal is removed from `route-tiers.ts` but its row remains
- **THEN** the gate SHALL exit non-zero reporting the row as STALE

#### Scenario: Baseline seeds new hits as fix debt
- **WHEN** a maintainer runs the gate with `--write-baseline` on a tree with an unlisted hit
- **THEN** the allowlist SHALL gain a row for it with disposition `fix`, its `count` and a non-placeholder seed reason

#### Scenario: Invalid row is rejected
- **WHEN** a plugin-literal row has an empty or placeholder `reason`, a missing `count`, or a disposition other than `keep` or `fix`
- **THEN** the gate SHALL exit with a script error naming the row

### Requirement: Strict mode fails on remaining fix debt
Run with `--strict`, the gate SHALL apply every default-mode check and SHALL additionally fail on every edge or plugin-literal row whose disposition is `fix` and that still matches. Rows with disposition `keep` or `integration-keep` SHALL pass in strict mode.

#### Scenario: Seeded debt is red in strict mode
- **WHEN** the gate runs with `--strict` and a `fix` row still matches a literal
- **THEN** it SHALL exit non-zero and list the row as remaining debt

#### Scenario: Strict mode passes with only keep rows
- **WHEN** every matching row has disposition `keep` or `integration-keep`
- **THEN** the gate run with `--strict` SHALL exit zero

### Requirement: Allowlist debt SHALL only shrink on pull requests
Given a base allowlist (`--debt-base <file>`), the gate SHALL fail on any `fix` row (plugin-literal or edge) absent from the base and on any `fix` plugin-literal row whose `count` exceeds its base `count`. `keep` and `integration-keep` rows SHALL NOT be compared. A base without a `pluginLiteralRows` key SHALL skip the literal comparison; `--write-baseline` SHALL always write that key. When a configured base cannot be read, the run SHALL fail.

#### Scenario: Self-seeded fix row fails
- **WHEN** a pull request adds a core literal `"kb"` and a matching `fix` row
- **THEN** the PR run SHALL fail naming the added row

#### Scenario: Grown count fails
- **WHEN** a pull request raises a `fix` row's `count` from 1 to 2
- **THEN** the PR run SHALL fail naming the literal

#### Scenario: Trading debt between files fails
- **WHEN** a pull request removes one `"browser"` occurrence from file A and adds a new `fix` row for `"browser"` in file B
- **THEN** the PR run SHALL fail naming the file B row

#### Scenario: Moving a file with debt fails
- **WHEN** a pull request renames a core file whose `fix` rows move to the new path
- **THEN** the PR run SHALL fail naming the moved rows

#### Scenario: Added fix edge row fails
- **WHEN** a pull request adds a core→plugin import and a matching edge row with disposition `fix`
- **THEN** the PR run SHALL fail naming the row

#### Scenario: Empty plugin-literal list keeps the comparison on
- **WHEN** every plugin-literal row has been paid down and `--write-baseline` rewrites the allowlist
- **THEN** the file SHALL contain `"pluginLiteralRows": []`, and a later PR adding a `fix` row SHALL fail

#### Scenario: Bootstrap from a base without plugin-literal rows
- **WHEN** the base allowlist has no `pluginLiteralRows` key and the PR seeds them
- **THEN** the literal comparison SHALL be skipped and the edge comparison SHALL still run

#### Scenario: Justified keep row passes
- **WHEN** a pull request adds a `keep` row with a reason
- **THEN** the debt comparison SHALL NOT report it

#### Scenario: Removed debt passes
- **WHEN** a pull request deletes a literal and its row
- **THEN** the debt comparison SHALL NOT report it

#### Scenario: Unreadable base fails closed
- **WHEN** the base ref is configured but `git show` of the base allowlist fails
- **THEN** the wrapper SHALL fail rather than skip the comparison
