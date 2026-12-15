# Proposal: Decouple Automation-Plugin Core Hooks

## Why

**8 plugin-boundary `fix` rows across 7 core files** hardcode `automation`, `automation.action.`, and `automation-action-editor`:
- `packages/server/src/plugin-event-seam.ts` (2: `automation`, `automation.action.`)
- `packages/server/src/server.ts` (1: `automation.action.`)
- `packages/shared/src/dashboard-plugin/slot-props.ts` (1: `automation-action-editor`)
- `packages/shared/src/dashboard-plugin/slot-types.ts` (1: `automation-action-editor`)
- `packages/shared/src/session-meta.ts` (1: `kind?: "automation"`)
- `packages/shared/src/types.ts` (1: `"automation"`)
- `packages/client/src/lib/session/session-grouping.ts` (1: `s.kind === "automation"`)

Core event-seam routing, session visibility filtering, and plugin slot definitions should not single out `automation-plugin` by ID.

## What Changes

- Generalize `plugin-event-seam.ts` + `server.ts` so any plugin can declare a service-prefix allowlist (replacing the hardcoded `automation` / `automation.action.` special case with a generic manifest/host capability).
- Generalize session background-run visibility (`session-meta.ts`, `types.ts`, `session-grouping.ts`) using a plugin-agnostic session metadata flag (e.g. `backgroundRun?: { visibility?: "hidden" | "shown" }` or `session.pluginKind`) while keeping backward compatibility when reading existing `.meta.json` files containing `kind: "automation"`.
- Replace the hardcoded `"automation-action-editor"` core slot in `slot-props.ts` / `slot-types.ts` with a generic plugin-defined extension slot (or plugin-scoped slot namespace `"plugin:..."`).
- Remove all 8 automation `fix` rows from `scripts/plugin-boundary-allowlist.json`.

## Capabilities

### Modified Capabilities
- `plugin-core-boundary`: Zero `automation`-specific literals remain in core `server`, `shared`, or `client`.

## Impact

- `packages/server/src/{plugin-event-seam.ts,server.ts}`
- `packages/shared/src/{session-meta.ts,types.ts,dashboard-plugin/slot-props.ts,dashboard-plugin/slot-types.ts}`
- `packages/client/src/lib/session/session-grouping.ts`
- `packages/automation-plugin/src/` and action-provider plugins (e.g. `flows-plugin`)
- `scripts/plugin-boundary-allowlist.json` (-8 `fix` rows)
- Compatibility: existing persisted `.meta.json` sessions remain readable without manual migration. Rollback restores the 8 hardcoded checks.

## Discipline Skills

- `doubt-driven-review`: Verify backward compatibility with persisted `.meta.json` files and existing action-editor slot consumers before renaming slot/meta fields.
- `review-code`: Touches core event seam, session metadata persistence, and plugin slot types.
