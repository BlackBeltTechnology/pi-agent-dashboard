# plugin-declared-route-tiers Specification

## Purpose
TBD - created by archiving change plugin-declared-route-tiers. Update Purpose after archive.

## Requirements

### Requirement: Plugins declare HTTP route tiers in their manifest
The dashboard plugin manifest (`pi-dashboard-plugin.routeTiers`) SHALL support declaring `{ method, path, tier }` entries for routes under the plugin's own `/api/plugins/<pluginId>` namespace.

#### Scenario: Declared plugin route resolves to its manifest tier
- **WHEN** plugin `demo` declares `{ method: "GET", path: "/api/plugins/demo/items/:id", tier: "observe" }` in `pi-dashboard-plugin.routeTiers` and is registered at server boot
- **THEN** `routeTier("GET", "/api/plugins/demo/items/:id")` SHALL return `"observe"` (lookup is by route pattern, not concrete URL).

#### Scenario: Undeclared plugin route fails closed to operate
- **WHEN** a request targets `/api/plugins/demo/secret-action` with no matching `routeTiers` entry
- **THEN** `routeTier("POST", "/api/plugins/demo/secret-action")` SHALL return `"operate"`.

#### Scenario: Cross-namespace or traversal path is rejected
- **WHEN** plugin `demo` declares a path containing `..` or not under `/api/plugins/demo/` (the bare root `/api/plugins/demo` is allowed)
- **THEN** registration SHALL reject that entry and SHALL NOT alter tiers outside `/api/plugins/demo/*`.

### Requirement: Core route-tiers table names zero plugins
`packages/shared/src/route-tiers.ts` SHALL NOT contain `/api/plugins/<id>` string literals.

#### Scenario: Plugin boundary gate sees zero route-tiers fix rows
- **WHEN** `node scripts/check-plugin-boundary.mjs` runs on the repository
- **THEN** `packages/shared/src/route-tiers.ts` SHALL have zero `pluginLiteralRows` entries.
