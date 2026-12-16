/**
 * @structural-pin the core route table source must name no flows/subagents path; an absent literal is only observable in the source text
 *
 * Plugin-declared route tiers (manifest `routeTiers`): own-prefix only,
 * core rows win, unknown stays fail-closed, core table names no flows/subagents.
 * See change: externalize-flows-and-subagents (D10 C1; test-plan E25).
 */
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  clearPluginRouteTiers,
  hasRouteTier,
  ROUTE_TIERS,
  registerPluginRouteTiers,
  routeTier,
  unregisterPluginRouteTiers,
} from "../route-tiers.js";

afterEach(() => clearPluginRouteTiers());

describe("registerPluginRouteTiers", () => {
  it("applies declared tiers to the plugin's own routes", () => {
    const r = registerPluginRouteTiers("subagents", [{ method: "POST", path: "/api/plugins/subagents/stop", tier: "operate" }]);
    expect(r.rejected).toEqual([]);
    expect(routeTier("POST", "/api/plugins/subagents/stop")).toBe("operate");
    expect(hasRouteTier("POST", "/api/plugins/subagents/stop")).toBe(true);
  });

  it("a declared observe tier is honoured (loosening is the plugin's own route only)", () => {
    registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/plugins/flows/file", tier: "observe" }]);
    expect(routeTier("GET", "/api/plugins/flows/file")).toBe("observe");
  });

  it("rejects a foreign-prefix row and leaves that route's tier unchanged", () => {
    const before = routeTier("GET", "/api/config");
    const r = registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/config", tier: "observe" }]);
    expect(r.rejected.map((x) => x.path)).toEqual(["/api/config"]);
    expect(routeTier("GET", "/api/config")).toBe(before);
  });

  it("rejects another plugin's prefix, a sibling-prefix id and path traversal", () => {
    const r = registerPluginRouteTiers("flows", [
      { method: "GET", path: "/api/plugins/team/x", tier: "observe" },
      { method: "GET", path: "/api/plugins/flows-evil/x", tier: "observe" },
      { method: "GET", path: "/api/plugins/flows/../config", tier: "observe" },
      { method: "GET", path: "/api/plugins/flows/ok", tier: "observe" },
    ]);
    expect(r.rejected).toHaveLength(3);
    expect(routeTier("GET", "/api/plugins/team/x")).toBe("operate");
    expect(routeTier("GET", "/api/plugins/flows/ok")).toBe("observe");
  });

  it("rejects encoded, query, fragment and backslash forms the consumer could read differently", () => {
    const r = registerPluginRouteTiers("flows", [
      { method: "GET", path: "/api/plugins/flows/%2e%2e/config", tier: "observe" },
      { method: "GET", path: "/api/plugins/flows/x?y=1", tier: "observe" },
      { method: "GET", path: "/api/plugins/flows/x#y", tier: "observe" },
      { method: "GET", path: "/api/plugins/flows/..\\config", tier: "observe" },
    ]);
    expect(r.rejected).toHaveLength(4);
  });

  it("an undeclared plugin route fails closed to operate", () => {
    registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/plugins/flows/file", tier: "observe" }]);
    expect(routeTier("GET", "/api/plugins/flows/x")).toBe("operate");
    expect(hasRouteTier("GET", "/api/plugins/flows/x")).toBe(false);
  });

  it("a plugin can never loosen a core row (a core path is outside its prefix and rejected)", () => {
    const core = ROUTE_TIERS.find((e) => e.tier === "operate");
    expect(core).toBeDefined();
    const r = registerPluginRouteTiers("team", [{ method: core!.method, path: core!.path, tier: "observe" }]);
    expect(r.rejected).toHaveLength(1);
    expect(routeTier(core!.method, core!.path)).toBe("operate");
  });

  it("accepts the plugin's bare root route (`/api/plugins/<id>`) but not a sibling id or the plugins index", () => {
    const r = registerPluginRouteTiers("automation", [
      { method: "DELETE", path: "/api/plugins/automation", tier: "control" },
      { method: "DELETE", path: "/api/plugins/automation-evil", tier: "observe" },
      { method: "GET", path: "/api/plugins", tier: "observe" },
    ]);
    expect(r.accepted).toBe(1);
    expect(r.rejected).toHaveLength(2);
    expect(routeTier("DELETE", "/api/plugins/automation")).toBe("control");
    expect(routeTier("DELETE", "/api/plugins/automation-evil")).toBe("operate");
  });

  it("unregister removes the plugin's rows (disable / failed activation)", () => {
    registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/plugins/flows/file", tier: "observe" }]);
    unregisterPluginRouteTiers("flows");
    expect(routeTier("GET", "/api/plugins/flows/file")).toBe("operate");
  });

  it("re-registering a plugin replaces its previous rows", () => {
    registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/plugins/flows/a", tier: "observe" }]);
    registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/plugins/flows/b", tier: "observe" }]);
    expect(routeTier("GET", "/api/plugins/flows/a")).toBe("operate");
    expect(routeTier("GET", "/api/plugins/flows/b")).toBe("observe");
  });

  it("rejects an invalid tier or method (fail closed)", () => {
    const r = registerPluginRouteTiers("flows", [
      { method: "GET", path: "/api/plugins/flows/a", tier: "root" as never },
      { method: "TRACE", path: "/api/plugins/flows/b", tier: "observe" },
    ]);
    expect(r.rejected).toHaveLength(2);
    expect(routeTier("GET", "/api/plugins/flows/a")).toBe("operate");
  });
});

describe("core table", () => {
  it("names no bundled plugin route (only plugin-management routes: `/api/plugins`, `:id`, `runtime-clients`)", () => {
    const src = fs.readFileSync(path.resolve(import.meta.dirname, "../route-tiers.ts"), "utf8");
    expect(src).not.toMatch(/\/api\/plugins\/(flows|subagents)\//);
    const allowed = /^\/api\/plugins(\/(:id\/(trust|toggle)|runtime-clients))?$/;
    expect(ROUTE_TIERS.filter((e) => e.path.startsWith("/api/plugins") && !allowed.test(e.path))).toEqual([]);
  });
});
