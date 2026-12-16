/**
 * Bundled-plugin route tiers moved from the core `ROUTE_TIERS` table into each
 * plugin's manifest (`routeTiers`) with byte-identical verdicts. The snapshot is
 * the former core rows (method, path, tier) per plugin id; every row must resolve
 * to the same tier from the manifests alone, undeclared routes stay `operate`,
 * and the core table names no bundled plugin route.
 * @structural-pin reads the core route-tiers.ts source to prove it names no bundled plugin route: an absent literal is only observable in the source text
 * See change: plugin-declared-route-tiers.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { discoverPlugins } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  clearPluginRouteTiers,
  hasRouteTier,
  ROUTE_TIERS,
  registerPluginRouteTiers,
  routeTier,
} from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..", "..", "..", "..");
const SNAPSHOT = JSON.parse(
  fs.readFileSync(path.join(HERE, "..", "..", "__tests__", "fixtures", "plugin-route-tiers-snapshot.json"), "utf8"),
) as Record<string, Array<[string, string, Tier]>>;

const SNAPSHOT_ROWS = Object.entries(SNAPSHOT).flatMap(([id, rows]) => rows.map(([m, p, t]) => ({ id, m, p, t })));

function registerWorkspacePlugins(): Map<string, number> {
  const declared = new Map<string, number>();
  for (const plugin of discoverPlugins(REPO_ROOT)) {
    const rows = plugin.manifest.routeTiers ?? [];
    const { rejected } = registerPluginRouteTiers(plugin.manifest.id, rows);
    expect(rejected, `${plugin.manifest.id} rejected rows`).toEqual([]);
    declared.set(plugin.manifest.id, rows.length);
  }
  return declared;
}

describe("bundled plugin route-tier parity", () => {
  beforeEach(() => clearPluginRouteTiers());
  afterEach(() => clearPluginRouteTiers());

  it("snapshot is non-trivial", () => {
    expect(Object.keys(SNAPSHOT)).toHaveLength(11);
    expect(SNAPSHOT_ROWS.length).toBeGreaterThanOrEqual(100);
  });

  it("every former core row resolves to the identical tier from the manifests", () => {
    registerWorkspacePlugins();
    const mismatches = SNAPSHOT_ROWS.filter(({ m, p, t }) => routeTier(m, p) !== t || !hasRouteTier(m, p)).map(
      ({ id, m, p, t }) => `${id}: ${m} ${p} expected ${t}, got ${routeTier(m, p)}`,
    );
    expect(mismatches).toEqual([]);
  });

  it("each manifest declares exactly its snapshot rows (no extras, no drops)", () => {
    const declared = registerWorkspacePlugins();
    for (const [id, rows] of Object.entries(SNAPSHOT)) {
      expect(declared.get(id), id).toBe(rows.length);
    }
  });

  it("an undeclared plugin route fails closed to operate", () => {
    registerWorkspacePlugins();
    expect(routeTier("GET", "/api/plugins/team/__undeclared__")).toBe("operate");
    expect(hasRouteTier("GET", "/api/plugins/team/__undeclared__")).toBe(false);
  });

  it("the core table names no bundled plugin route (only the plugin-management routes)", () => {
    const ids = Object.keys(SNAPSHOT);
    const leaked = ROUTE_TIERS.filter((e) => ids.some((id) => e.path.startsWith(`/api/plugins/${id}/`))).map(
      (e) => `${e.method} ${e.path}`,
    );
    expect(leaked).toEqual([]);
  });

  it("route-tiers.ts holds no `/api/plugins/<bundled-id>` literal", () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, "packages/shared/src/route-tiers.ts"), "utf8");
    for (const id of Object.keys(SNAPSHOT)) expect(src.includes(`/api/plugins/${id}`), id).toBe(false);
  });
});
