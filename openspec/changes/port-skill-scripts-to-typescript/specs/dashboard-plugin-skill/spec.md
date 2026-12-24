# Spec Delta

## MODIFIED Requirements

### Requirement: Mode `new` scaffolds a monorepo plugin package

When mode is `new`, the skill SHALL render its templates into `packages/<id>-plugin/` inside the dashboard monorepo, where `<id>` is the user-supplied kebab-case id. The output layout SHALL match `packages/demo-plugin/` (the existing fixture). The skill SHALL register the new package in the root `package.json#workspaces` array using the idempotent helper `scripts/register-workspace.ts`. The helper SHALL need neither bash nor Python, SHALL replace `package.json` atomically, and SHALL leave every other field's value and order unchanged.

#### Scenario: Output mirrors the demo plugin layout

- **GIVEN** the user picks id `acme`, slots `["settings-section", "tool-renderer"]`, `server: true`, `bridge: false`, `configSchema: true`
- **WHEN** the skill finishes
- **THEN** `packages/acme-plugin/package.json`, `packages/acme-plugin/src/client.tsx`, `packages/acme-plugin/src/server/index.ts`, `packages/acme-plugin/configSchema.json`, `packages/acme-plugin/tsconfig.json`, `packages/acme-plugin/vitest.config.ts`, `packages/acme-plugin/README.md`, and `packages/acme-plugin/test/index.test.ts` SHALL exist, and `packages/acme-plugin/src/bridge/index.ts` SHALL NOT exist.

#### Scenario: Idempotent workspace registration

- **GIVEN** the root `package.json#workspaces` array already contains `packages/acme-plugin`
- **WHEN** the skill runs `scripts/register-workspace.ts acme-plugin`
- **THEN** the array SHALL remain unchanged and the script SHALL exit with success.

#### Scenario: Id collision aborts before any write

- **GIVEN** `packages/acme-plugin/` already exists
- **WHEN** the user picks id `acme`
- **THEN** the skill SHALL abort with a clear error and SHALL NOT write any file.

#### Scenario: Registration preserves other content

- **GIVEN** a root `package.json` whose `workspaces` array does not cover `packages/acme-plugin` and whose description contains an em dash
- **WHEN** the skill registers `acme-plugin`
- **THEN** `packages/acme-plugin` SHALL be appended to the array and the description SHALL be unchanged.

#### Scenario: Registration outside the monorepo

- **WHEN** the helper runs in a directory that is not inside the dashboard monorepo
- **THEN** it SHALL exit non-zero with an error and SHALL NOT write any file.

### Requirement: Augment-mode grep prelude

The skill SHALL run a deterministic grep prelude via `scripts/grep-tui-surface.ts` that emits a JSON list of callsites for: `ctx.ui.{select,input,confirm,editor,custom,multiselect}`, `pi.registerTool`, `registerExtensionUI`, `pi.events.emit("ui:list-modules")`, and the session-replacement banned calls (`ctx.fork`, `pi.newSession`, `ctx.switchSession`). The prelude SHALL be stable: a re-run on the same source tree produces identical JSON. It SHALL need neither bash nor Python.

#### Scenario: Empty project produces empty list

- **GIVEN** a pi-extension project with no TUI calls
- **WHEN** the prelude runs
- **THEN** the JSON output SHALL be `{ "callsites": [] }`.

#### Scenario: Session-replacement calls are flagged

- **GIVEN** the project contains a `ctx.fork(...)` call
- **WHEN** the prelude runs
- **THEN** the JSON output SHALL include that callsite with `category: "banned"` and the skill SHALL surface the bridge invariant warning to the user.

#### Scenario: Host without Python

- **WHEN** the prelude runs from an installed package with no `python3` on `PATH`
- **THEN** it SHALL print the callsite JSON and exit with success.
