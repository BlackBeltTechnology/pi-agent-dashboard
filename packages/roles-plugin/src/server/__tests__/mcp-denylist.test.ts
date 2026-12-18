/**
 * B35 MCP surface: the roles manifest's `mcpDenylist` hides the whole
 * `/api/plugins/roles/` prefix, so no MCP tool maps to a role write route; the
 * read-only `GET /api/roles` tool stays. The role-tool list itself is pinned by
 * the 1.12 golden (`mcp-server-plugin/.../role-tools-list.golden.test.ts`).
 * Reads the mcp-server-plugin sources (the manifest is generated from them).
 * @structural-pin reads this plugin's manifest `mcpDenylist` and the MCP manifest / generated tool sources: the prefix entry and the absence of any roles-plugin route binding are the contract under test
 * See change: extract-roles-from-core (task 6.19).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ROLES_API, ROLES_BATCH_ROUTE, ROLES_FEED_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE } from "../role-write-routes.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const MCP = path.resolve(here, "../../../../mcp-server-plugin/src/server");
const read = (rel: string): string => fs.readFileSync(path.join(MCP, rel), "utf8");
const manifest = JSON.parse(fs.readFileSync(path.resolve(here, "../../../package.json"), "utf8"))["pi-dashboard-plugin"] as {
  mcpDenylist: Array<{ pattern: string; reason: string }>;
};

/** The host's rule (`isDenylisted`): a trailing-slash pattern is a prefix, anything else an exact path. */
const denied = (name: string): boolean =>
  manifest.mcpDenylist.some(({ pattern: p }) => (p.endsWith("/") ? name.startsWith(p) : name === p));

describe("B35: roles routes are not MCP tools", () => {
  it("the manifest denylists the whole plugin prefix with a reason", () => {
    expect(manifest.mcpDenylist).toContainEqual(expect.objectContaining({ pattern: `${ROLES_API}/` }));
    for (const row of manifest.mcpDenylist) expect(row.reason.trim()).not.toBe("");
    for (const p of [ROLES_BATCH_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE, ROLES_FEED_ROUTE]) expect(denied(p), p).toBe(true);
  });

  it("no manifest row or generated tool binds a roles plugin route; GET /api/roles stays a tool", () => {
    for (const f of ["tools.manifest.ts", path.join("generated", "tools.ts")]) {
      const text = read(f);
      expect(text, f).not.toContain(ROLES_API);
      expect(text, f).toMatch(/"?path"?:\s*"\/api\/roles"/);
    }
    expect(denied("/api/roles")).toBe(false);
  });
});
