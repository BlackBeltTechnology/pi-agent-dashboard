/**
 * E14/E18 (test-plan expand-mcp-tiered-surface) — manifest invariants.
 *
 * See change: expand-mcp-tiered-surface (D6/D7).
 */

import path from "node:path";
import { fileURLToPath } from "node:url";
import { workspaceRouteTier } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { rank, type Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import { describe, expect, it } from "vitest";
import { GENERATED_TOOLS } from "../generated/tools.js";
import { MANIFEST, type ToolRow } from "../tools.manifest.js";

// Core table + the workspace plugins' manifest `routeTiers` (plugin rows are no longer in the core table).
const routeTier = workspaceRouteTier(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", ".."));

const EMPTY = { readOnlyHint: false, destructiveHint: false } as const;

/** Does a row's route pattern imply it targets one session? */
function impliesSessionTarget(row: ToolRow): boolean {
  if (row.bind.kind !== "rest") return false;
  // `:sessionId` anywhere, or `:id` ONLY in the `/api/session/:id` family
  // (a bare `:id` elsewhere is a device/goal/plugin id, not a session).
  return /:sessionId\b/.test(row.bind.path) || /^\/api\/session\/:id\b/.test(row.bind.path);
}

/** The flag invariant: a session-targeting route MUST set the flag. */
function checkSessionFlag(row: ToolRow): boolean {
  return !impliesSessionTarget(row) || row.sessionTargeting === true;
}

// See change: add-provider-models-refresh (test-plan #E7).
describe("provider models refresh route", () => {
  it("is tiered operate and denylisted from MCP", async () => {
    const { hasRouteTier } = await import("@blackbelt-technology/pi-dashboard-shared/route-tiers.js");
    const { isDenylisted } = await import("../tools.denylist.js");
    expect(hasRouteTier("POST", "/api/providers/:name/refresh")).toBe(true);
    expect(routeTier("POST", "/api/providers/:name/refresh")).toBe("operate");
    expect(isDenylisted("/api/providers/:name/refresh")).toBe(true);
  });
});

// See change: add-provider-advanced-settings (test-plan #E30).
describe("provider-override routes", () => {
  it("are tiered operate and denylisted from MCP", async () => {
    const { hasRouteTier } = await import("@blackbelt-technology/pi-dashboard-shared/route-tiers.js");
    const { isDenylisted } = await import("../tools.denylist.js");
    for (const method of ["GET", "PUT"]) {
      expect(hasRouteTier(method, "/api/provider-overrides/:provider")).toBe(true);
      expect(routeTier(method, "/api/provider-overrides/:provider")).toBe("operate");
    }
    expect(isDenylisted("/api/provider-overrides/:provider")).toBe(true);
  });
});

// See change: package-provider-setup (test-plan #X5).
describe("package provider registration / credential routes", () => {
  it("#X5 are tiered like their siblings, denylisted and absent from the MCP tools", async () => {
    const { hasRouteTier } = await import("@blackbelt-technology/pi-dashboard-shared/route-tiers.js");
    const { isDenylisted } = await import("../tools.denylist.js");
    const routes: Array<[string, string]> = [
      ["GET", "/api/package-providers/:id/registration"],
      ["GET", "/api/package-providers/:id/credential"],
      ["PUT", "/api/package-providers/:id/credential"],
      ["DELETE", "/api/package-providers/:id/credential"],
    ];
    for (const [method, path] of routes) {
      expect(hasRouteTier(method, path), `${method} ${path}`).toBe(true);
      const [sm, sp] = path.endsWith("registration") ? ["GET", "/api/package-providers"] : ["PUT", "/api/provider-auth/api-key"];
      expect(routeTier(method, path)).toBe(routeTier(sm, sp));
      expect(isDenylisted(path), path).toBe(true);
    }
    const exposed = [...MANIFEST, ...GENERATED_TOOLS].filter(
      (row) => row.bind.kind === "rest" && /\/api\/package-providers\/:id\/(registration|credential)/.test(row.bind.path),
    );
    expect(exposed).toEqual([]);
  });
});

// See change: worktree-init-confirm-over-ws (test-plan #E9).
describe("worktree setup-script approval", () => {
  it("#E9 is denylisted and exposed by no MCP tool", async () => {
    const { isDenylisted } = await import("../tools.denylist.js");
    expect(isDenylisted("worktree_init_confirm")).toBe(true);
    expect(JSON.stringify([...MANIFEST, ...GENERATED_TOOLS])).not.toContain("worktree_init_confirm");
  });
});

describe("E14 — annotation and tier invariants", () => {
  it("every observe tool is read-only", () => {
    for (const t of GENERATED_TOOLS.filter((t) => t.tier === "observe")) {
      expect(t.annotations.readOnlyHint, t.name).toBe(true);
    }
  });

  it("no destructive tool is observe-tier", () => {
    for (const t of GENERATED_TOOLS.filter((t) => t.annotations.destructiveHint)) {
      expect(t.tier, t.name).not.toBe("observe");
    }
  });

  it("force_kill is operate + destructive", () => {
    const kill = GENERATED_TOOLS.find((t) => t.name === "force_kill");
    expect(kill?.tier).toBe("operate");
    expect(kill?.annotations.destructiveHint).toBe(true);
  });

  it("descriptions are ≤ 120 chars", () => {
    for (const t of GENERATED_TOOLS) {
      expect(t.description.length, t.name).toBeLessThanOrEqual(120);
    }
  });

  it("tool names are unique", () => {
    const names = GENERATED_TOOLS.map((t) => t.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("every rest row's tier is at or above its route's tier", () => {
    for (const row of MANIFEST) {
      if (row.bind.kind !== "rest") continue;
      const route = routeTier(row.bind.method, row.bind.path) as Tier;
      const effective = GENERATED_TOOLS.find((t) => t.name === row.name)?.tier as Tier;
      expect(rank(effective), `${row.name} (${effective} vs route ${route})`).toBeGreaterThanOrEqual(
        rank(route),
      );
    }
  });

  it("the two destructive lifecycle rows declare operate over their control route", () => {
    for (const name of ["force_kill", "kill_process"]) {
      const row = MANIFEST.find((r) => r.name === name);
      expect(row?.tier).toBe("operate");
      if (row?.bind.kind === "rest") {
        expect(routeTier(row.bind.method, row.bind.path)).toBe("control");
      }
    }
  });
});

describe("E18 — session-targeting coverage", () => {
  it("every row whose route implies a session target sets the flag", () => {
    for (const row of MANIFEST) expect(checkSessionFlag(row), row.name).toBe(true);
  });

  it("the check is NOT vacuous — a :id route without the flag fails", () => {
    const rogue: ToolRow = {
      name: "rogue_session_tool",
      description: "fixture",
      annotations: { ...EMPTY },
      input: "ToolJsonBody",
      bind: { kind: "rest", method: "POST", path: "/api/session/:id/x" },
    };
    expect(checkSessionFlag(rogue)).toBe(false);
  });

  it("a session `:id` is exposed as `sessionId`; a non-session `:id` keeps `id`", () => {
    for (const t of GENERATED_TOOLS) {
      for (const p of t.paramSplit.path) {
        if (p.param !== "id") continue;
        // Only session-targeting rows rename it.
        expect(p.arg, t.name).toBe(t.sessionTargeting ? "sessionId" : "id");
      }
    }
  });
});

// harden-agent-tool-guards D8 (T.87, test-plan #E89): TOOL-03 stays Low only while config writes sit above
// the MCP `control` tier. If this fails, `bash`-less self-disable of the path gate becomes reachable by a
// per-session token and D8's "no new capability" argument no longer holds.
describe("T.87 PUT /api/config stays above the MCP control tier", () => {
  it("is tier operate; no control-tier MCP tool maps to it", () => {
    expect(routeTier("PUT", "/api/config")).toBe("operate");
    const bound = MANIFEST.filter((r) => r.bind.kind === "rest" && r.bind.method === "PUT" && r.bind.path === "/api/config");
    expect(bound.length).toBeGreaterThan(0);
    for (const t of GENERATED_TOOLS.filter((g) => bound.some((r) => r.name === g.name))) {
      expect(t.tier, t.name).toBe("operate");
      expect(rank(t.tier as Tier), t.name).toBeGreaterThan(rank("control"));
    }
    expect(GENERATED_TOOLS.filter((g) => g.tier === "control").some((g) => bound.some((r) => r.name === g.name))).toBe(false);
  });
});
