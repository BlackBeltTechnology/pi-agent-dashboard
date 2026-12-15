# Proposal: Plugin-Declared Route Tiers

## Why

`packages/shared/src/route-tiers.ts` currently hardcodes **84 `/api/plugins/<id>/…` route-tier entries** across 11 plugins (`team` 18, `google` 15, `automation` 12, `gmail` 12, `agent-teams` 10, `obs-studio` 6, `blackhole` 4, `craft-web` 4, `context-mode-settings` 1, `hermes-memory` 1, `skill-atlas` 1). That single file accounts for **49% of the remaining plugin-boundary `fix` debt** (`scripts/plugin-boundary-allowlist.json`), keeps `develop` CI and `nightly-tests` red under `PLUGIN_BOUNDARY_STRICT=1`, and forces every new or modified plugin route to edit core `packages/shared`.

## What Changes

- Add an optional `routeTiers` declaration to `DashboardPluginManifest` (`packages/shared/src/dashboard-plugin/manifest-types.ts`), using plugin-relative subpaths (resolved strictly under `/api/plugins/<pluginId>`).
- Extend the server route-tier resolver (`packages/shared/src/route-tiers.ts` + `packages/server/src/auth/route-tier-gate.ts`) to merge manifest-declared plugin route tiers dynamically at plugin discovery/load time, failing closed to `operate` for any undeclared `/api/plugins/<id>/*` route.
- Migrate all 84 plugin route-tier entries from `packages/shared/src/route-tiers.ts` into the 11 respective plugin manifests (`package.json#pi-dashboard-plugin.routeTiers`).
- Remove all 84 `packages/shared/src/route-tiers.ts` `fix` rows from `scripts/plugin-boundary-allowlist.json`.

## Capabilities

### New Capabilities
- `plugin-declared-route-tiers`: Manifest-declared per-route tier classification (`observe` | `control` | `operate`) scoped strictly to a plugin's own `/api/plugins/<id>/…` namespace, with fail-closed `operate` default.

### Modified Capabilities
- `bearer-device-auth`: `routeTier()` consults core `ROUTE_TIERS` plus registered plugin route tiers when enforcing off-host bearer tiers.

## Impact

- `packages/shared/src/dashboard-plugin/manifest-types.ts`, `packages/shared/src/route-tiers.ts`
- `packages/server/src/auth/route-tier-gate.ts`, `packages/server/src/server.ts`
- 11 plugin `package.json` manifests (`agent-teams`, `automation`, `blackhole`, `context-mode-settings`, `craft-web`, `gmail`, `google`, `hermes-memory`, `obs-studio`, `skill-atlas`, `team`)
- `scripts/plugin-boundary-allowlist.json` (-84 `fix` rows)
- Compatibility: fail-closed `operate` default ensures an unmigrated or third-party plugin never accidentally downgrades an endpoint to `observe` or `control`. Rollback restores the static entries in `route-tiers.ts`.

## Discipline Skills

- `security-hardening`: Route-tier enforcement is an off-host authorization boundary; plugin manifests must be confined strictly to `/api/plugins/<own-id>/…`, reject path traversal/wildcards, and fail closed to `operate`.
- `doubt-driven-review`: Verify fail-closed semantics, static-vs-dynamic lookup parity, and whether any client/MCP consumer reads `ROUTE_TIERS` statically before removing entries from `packages/shared/src/route-tiers.ts`.
- `review-code`: Non-trivial multi-package change touching auth middleware and 11 plugin manifests.
