# Design: Plugin-Declared Route Tiers

## Context

`packages/shared/src/route-tiers.ts` holds `ROUTE_TIERS` and `routeTier(method, path)`. Every core and plugin HTTP endpoint is classified as `observe` | `control` | `operate` (defaulting to `operate` on miss). Today 84 entries in `ROUTE_TIERS` hardcode `/api/plugins/<id>/…` routes for 11 bundled plugins.

## Goals / Non-Goals

- **Goals:** Zero plugin paths hardcoded in `packages/shared/src/route-tiers.ts`; strict confinement of each plugin's declarations to `/api/plugins/<pluginId>/…`; identical runtime tier verdicts for all 84 migrated routes; fail-closed `operate` default on unknown/malformed entries.
- **Non-Goals:** Changing the 3-tier security model (`observe`/`control`/`operate`); changing core route tiers; allowing a plugin to classify core routes or another plugin's routes.

## Architecture

```mermaid
flowchart LR
  M["plugin package.json<br/>pi-dashboard-plugin.routeTiers"] --> V["validate + prefix<br/>/api/plugins/&lt;id&gt;&lt;subpath&gt;"]
  V --> R["registerPluginRouteTiers()"]
  R --> G["routeTier(method, path)"]
  C["Core ROUTE_TIERS"] --> G
  G -->|no match| F["fail closed: operate"]
```

### Key Decisions

1. **Declarative manifest field (`pi-dashboard-plugin.routeTiers`)**: Array of `{ method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", path: string, tier: "observe" | "control" | "operate" }` where `path` is the full route pattern under `/api/plugins/<id>` (e.g. `"/api/plugins/team/teams/:id"`), as already fixed by the registry seam on `develop`.
2. **Namespace confinement**: `registerPluginRouteTiers(pluginId, entries)` rejects any path not under `/api/plugins/${pluginId}/` (or the bare root), containing `..`, or naming a different plugin prefix.
3. **Fail closed**: Malformed entries are ignored with a warning; any unmatched `/api/plugins/*` route continues to resolve to `operate`.
4. **Static parity tests**: Replace hardcoded route-tier unit tests against `packages/shared` with a workspace contract test asserting every plugin's Fastify routes have an explicit tier (or intentional `operate` default) and zero `/api/plugins/*` literals remain in `packages/shared/src/route-tiers.ts`.

## Migration & Rollback

- Migrate all 11 plugins in one change so no route silently changes tier.
- Verify every previously listed `(method, path) → tier` pair resolves to the exact same tier after migration via a snapshot parity test.
- Rollback: revert the commit (manifest field is purely additive; server boot ignores absent `routeTiers`).
