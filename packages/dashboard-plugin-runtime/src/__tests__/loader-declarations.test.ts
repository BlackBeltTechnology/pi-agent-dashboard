/**
 * The loader hands a plugin's manifest `routeTiers` / `mcpDenylist` to the shared
 * registries BEFORE its server entry runs, and drops them on disable or a failed
 * activation. Drives the real `loadServerEntries` over committed fixtures.
 * See change: externalize-flows-and-subagents (C1, C8; test-plan E25, E26).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { listPluginMcpDenylist, clearPluginMcpDenylist } from "@blackbelt-technology/pi-dashboard-shared/plugin-mcp-denylist.js";
import { clearPluginRouteTiers, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearDiscoveryCache, clearStatusStore, loadServerEntries } from "../server/loader.js";
import type { ServerPluginContext } from "../server/server-context.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "declaration-plugins");

const createContext = (): ServerPluginContext => ({}) as ServerPluginContext;
const reset = () => {
  clearDiscoveryCache();
  clearStatusStore();
  clearPluginRouteTiers();
  clearPluginMcpDenylist();
};
beforeEach(() => {
  reset();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  reset();
});

describe("loader declarations", () => {
  it("registers own-prefix tiers and denylist entries of an enabled plugin", async () => {
    await loadServerEntries({ createContext, isEnabled: () => true, repoRoot: ROOT });
    expect(routeTier("GET", "/api/plugins/decl-ok/read")).toBe("observe");
    expect(listPluginMcpDenylist().map((e) => e.pattern)).toContain("/api/plugins/decl-ok/");
  });

  it("registers before the server entry runs (tiers govern routes the entry mounts)", async () => {
    let seen: string | undefined;
    const ctxFactory = (p: { manifest: { id: string } }) => {
      if (p.manifest.id === "decl-ok") seen = routeTier("GET", "/api/plugins/decl-ok/read");
      return {} as ServerPluginContext;
    };
    await loadServerEntries({ createContext: ctxFactory as never, isEnabled: () => true, repoRoot: ROOT });
    expect(seen).toBe("observe");
  });

  it("a disabled plugin contributes nothing", async () => {
    await loadServerEntries({ createContext, isEnabled: (id) => id !== "decl-ok", repoRoot: ROOT });
    expect(routeTier("GET", "/api/plugins/decl-ok/read")).toBe("operate");
    expect(listPluginMcpDenylist().map((e) => e.pattern)).not.toContain("/api/plugins/decl-ok/");
  });

  it("a failed activation drops the rows it registered", async () => {
    await loadServerEntries({ createContext, isEnabled: () => true, repoRoot: ROOT });
    expect(routeTier("GET", "/api/plugins/decl-fail/read")).toBe("operate");
    expect(listPluginMcpDenylist().map((e) => e.pattern)).not.toContain("/api/plugins/decl-fail/");
  });

  it("the foreign-prefix row of a manifest never reaches the table", async () => {
    const before = routeTier("GET", "/api/config");
    await loadServerEntries({ createContext, isEnabled: () => true, repoRoot: ROOT });
    expect(routeTier("GET", "/api/config")).toBe(before);
  });
});
