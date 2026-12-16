/**
 * MCP generation and denylist read plugin-declared rows (manifest `routeTiers` /
 * `mcpDenylist`) from the workspace manifests, so output never depends on which
 * plugins happen to be loaded. See change: externalize-flows-and-subagents (C1, C8; test-plan E26).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readWorkspaceDeclarations, workspaceRouteTier } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { clearPluginMcpDenylist, registerPluginMcpDenylist } from "@blackbelt-technology/pi-dashboard-shared/plugin-mcp-denylist.js";
import { clearPluginRouteTiers, registerPluginRouteTiers, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { afterEach, describe, expect, it, vi } from "vitest";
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
    const none = build(workspaceRouteTier(REPO_ROOT), readWorkspaceDeclarations(REPO_ROOT).mcpTools).content;
    // "All loaded": register the same workspace rows through the loader-facing registry.
    for (const dir of fs.readdirSync(path.join(REPO_ROOT, "packages")).filter((d) => d.endsWith("-plugin"))) {
      const pkg = path.join(REPO_ROOT, "packages", dir, "package.json");
      if (!fs.existsSync(pkg)) continue;
      const m = JSON.parse(fs.readFileSync(pkg, "utf8"))["pi-dashboard-plugin"];
      if (m?.id) registerPluginRouteTiers(m.id, m.routeTiers ?? []);
    }
    expect(build(routeTier, readWorkspaceDeclarations(REPO_ROOT).mcpTools).content).toBe(none);
  });

  it.skipIf(!hasPlugin("subagents-plugin"))("no generated tool maps to a subagents route", () => {
    const { tools } = build(workspaceRouteTier(REPO_ROOT), readWorkspaceDeclarations(REPO_ROOT).mcpTools);
    const rest = MANIFEST.filter((r) => r.bind.kind === "rest").map((r) => (r.bind as { path: string }).path);
    expect(rest.filter((p) => p.startsWith("/api/plugins/subagents/"))).toEqual([]);
    expect(tools.length).toBeGreaterThan(0);
  });

  it.skipIf(!hasPlugin("flows-plugin"))("the reviewed flows_control row keeps its operate tier", () => {
    const t = build(workspaceRouteTier(REPO_ROOT), readWorkspaceDeclarations(REPO_ROOT).mcpTools).tools.find((x) => x.name === "flows_control");
    expect(t?.tier).toBe("operate");
  });
});

// test-plan #E37: plugin-declared MCP tools (manifest `mcpTools`) join the generated table from the
// workspace manifests; core `tools.manifest.ts` holds no flows tool. See change: externalize-flows-and-subagents (7.11b).
describe("MCP tools declared by plugin manifests", () => {
  it("core tools.manifest.ts holds no flows or subagents tool", () => {
    expect(MANIFEST.filter((r) => r.bind.kind === "rest" && /\/api\/plugins\/(flows|subagents)\//.test(r.bind.path))).toEqual([]);
  });

  it.skipIf(!hasPlugin("flows-plugin"))("flows present: generated table carries the identical flows_control row", () => {
    const t = build(workspaceRouteTier(REPO_ROOT), readWorkspaceDeclarations(REPO_ROOT).mcpTools).tools.find((x) => x.name === "flows_control");
    expect(t).toMatchObject({
      name: "flows_control",
      description: "POST /api/plugins/flows/control",
      tier: "operate",
      annotations: { readOnlyHint: false, destructiveHint: false },
      bind: { kind: "rest", method: "POST", path: "/api/plugins/flows/control" },
    });
  });

  it("flows absent (removal tree): no flows_control", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "mcp-removal-"));
    try {
      fs.mkdirSync(path.join(root, "packages"));
      const decl = readWorkspaceDeclarations(root);
      expect(decl.mcpTools).toEqual([]);
      const { tools } = build(workspaceRouteTier(root), decl.mcpTools);
      expect(tools.find((x) => x.name === "flows_control")).toBeUndefined();
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("a plugin row never shadows a core tool name or escapes its own prefix at generation", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { tools } = build(workspaceRouteTier(REPO_ROOT), [
        { pluginId: "zzz", name: "list_sessions", description: "x", method: "GET", path: "/api/plugins/zzz/x", annotations: { readOnlyHint: true, destructiveHint: false } },
        { pluginId: "zzz", name: "zzz_escape", description: "x", method: "POST", path: "/api/config", annotations: { readOnlyHint: false, destructiveHint: false } },
        { pluginId: "zzz", name: "zzz_ok", description: "x", method: "POST", path: "/api/plugins/zzz/ok", annotations: { readOnlyHint: false, destructiveHint: false } },
      ]);
      expect(tools.filter((x) => x.name === "list_sessions")).toHaveLength(1);
      expect(tools.find((x) => x.name === "list_sessions")?.bind).not.toMatchObject({ path: "/api/plugins/zzz/x" });
      expect(tools.find((x) => x.name === "zzz_escape")).toBeUndefined();
      // Undeclared route tier → fail closed.
      expect(tools.find((x) => x.name === "zzz_ok")?.tier).toBe("operate");
    } finally {
      warn.mockRestore();
    }
  });
});
