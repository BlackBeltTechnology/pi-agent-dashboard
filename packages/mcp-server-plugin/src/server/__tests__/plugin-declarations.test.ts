/**
 * MCP generation and denylist read plugin-declared rows (manifest `routeTiers` /
 * `mcpDenylist`) from the workspace manifests, so output never depends on which
 * plugins happen to be loaded. See change: externalize-flows-and-subagents (C1, C8; test-plan E26).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceRouteTier } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { clearPluginMcpDenylist, registerPluginMcpDenylist } from "@blackbelt-technology/pi-dashboard-shared/plugin-mcp-denylist.js";
import { clearPluginRouteTiers, registerPluginRouteTiers, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { afterEach, describe, expect, it } from "vitest";
import { build } from "../../../codegen/generate-tools.js";
import { DENYLIST, isDenylisted } from "../tools.denylist.js";
import { MANIFEST } from "../tools.manifest.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const hasPlugin = (id: string) => fs.existsSync(path.join(REPO_ROOT, "packages", id, "package.json"));

afterEach(() => {
  clearPluginRouteTiers();
  clearPluginMcpDenylist();
});

describe("MCP denylist reads declared entries", () => {
  it("its own table holds no flows or subagents entry", () => {
    expect(DENYLIST.filter((e) => /\/api\/plugins\/(flows|subagents)\//.test(e.pattern))).toEqual([]);
  });

  it.skipIf(!hasPlugin("flows-plugin"))("denies flows routes with no plugin loaded (workspace manifest)", () => {
    expect(isDenylisted("/api/plugins/flows/file")).toBe(true);
  });

  it.skipIf(!hasPlugin("subagents-plugin"))("denies subagents routes with no plugin loaded (workspace manifest)", () => {
    expect(isDenylisted("/api/plugins/subagents/stop")).toBe(true);
  });

  it("denies an entry a loaded plugin declares, and rejects an empty reason", () => {
    expect(isDenylisted("/api/plugins/zzz/x")).toBe(false);
    registerPluginMcpDenylist("zzz", [{ pattern: "/api/plugins/zzz/", reason: "internal" }]);
    expect(isDenylisted("/api/plugins/zzz/x")).toBe(true);
    clearPluginMcpDenylist();
    registerPluginMcpDenylist("zzz", [{ pattern: "/api/plugins/zzz/", reason: "" }]);
    expect(isDenylisted("/api/plugins/zzz/x")).toBe(false);
  });
});

describe("MCP generation is independent of loaded plugins", () => {
  it("no plugin loaded and all workspace plugins loaded generate identical output", () => {
    const none = build(workspaceRouteTier(REPO_ROOT)).content;
    // "All loaded": register the same workspace rows through the loader-facing registry.
    for (const id of ["flows", "subagents"]) {
      const pkg = path.join(REPO_ROOT, "packages", `${id}-plugin`, "package.json");
      if (!fs.existsSync(pkg)) continue;
      const m = JSON.parse(fs.readFileSync(pkg, "utf8"))["pi-dashboard-plugin"];
      registerPluginRouteTiers(m.id, m.routeTiers ?? []);
    }
    expect(build(routeTier).content).toBe(none);
  });

  it.skipIf(!hasPlugin("subagents-plugin"))("no generated tool maps to a subagents route", () => {
    const { tools } = build(workspaceRouteTier(REPO_ROOT));
    const rest = MANIFEST.filter((r) => r.bind.kind === "rest").map((r) => (r.bind as { path: string }).path);
    expect(rest.filter((p) => p.startsWith("/api/plugins/subagents/"))).toEqual([]);
    expect(tools.length).toBeGreaterThan(0);
  });

  it.skipIf(!hasPlugin("flows-plugin"))("the reviewed flows_control row keeps its operate tier", () => {
    const t = build(workspaceRouteTier(REPO_ROOT)).tools.find((x) => x.name === "flows_control");
    expect(t?.tier).toBe("operate");
  });
});
