# Tasks: Plugin-Declared Route Tiers

## 1. Manifest & Registry Seam
- [ ] 1.1 Add `routeTiers?: Array<{ method: string; path: string; tier: Tier }>` to `DashboardPluginManifest` (`packages/shared/src/dashboard-plugin/manifest-types.ts`).
- [ ] 1.2 Add `registerPluginRouteTiers(pluginId, entries)` and dynamic lookup integration in `packages/shared/src/route-tiers.ts` with strict `/api/plugins/<pluginId>` confinement, traversal rejection, and fail-closed `operate` fallback.
- [ ] 1.3 Wire `discoverPlugins()` → `registerPluginRouteTiers()` at server boot in `packages/server/src/server.ts` (before `route-tier-gate` handles requests).

## 2. Migrate All 11 Bundled Plugins
- [ ] 2.1 Snapshot current `(method, path) -> tier` verdicts for all 84 plugin entries in a parity test.
- [ ] 2.2 Move `routeTiers` into `package.json#pi-dashboard-plugin` for: `agent-teams` (10), `automation` (12), `blackhole` (4), `context-mode-settings` (1), `craft-web` (4), `gmail` (12), `google` (15), `hermes-memory` (1), `obs-studio` (6), `skill-atlas` (1), `team` (18).
- [ ] 2.3 Remove all 84 `/api/plugins/*` entries from `packages/shared/src/route-tiers.ts`.

## 3. Gate & Verification
- [ ] 3.1 Remove all 84 `packages/shared/src/route-tiers.ts` rows from `scripts/plugin-boundary-allowlist.json`.
- [ ] 3.2 Run parity test, `route-tier-gate` tests, `pnpm run lint`, and `node scripts/check-plugin-boundary.mjs`.
