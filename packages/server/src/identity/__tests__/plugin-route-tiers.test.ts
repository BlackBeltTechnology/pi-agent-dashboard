/**
 * Plugin-declared route tiers keep the effective tier of every flows / subagents
 * route byte-identical to the former core rows, fail closed when undeclared or
 * unloaded, and are enforced by the real tier decision (`tierRefusalFor`).
 * See change: externalize-flows-and-subagents (D10 C1; test-plan E25).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readWorkspaceDeclarations } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  clearPluginRouteTiers,
  hasRouteTier,
  registerPluginRouteTiers,
  routeTier,
} from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import type { FastifyRequest } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { tierRefusalFor } from "../../auth/route-tier-gate.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..", "..");
const has = (pkg: string) => fs.existsSync(path.join(REPO_ROOT, "packages", pkg, "package.json"));

/** The effective tier of every route the core table named before externalisation (parity oracle). */
const FORMER_CORE_ROWS: ReadonlyArray<[string, string, Tier, string]> = [
  ["GET", "/api/plugins/flows/file", "observe", "flows-plugin"],
  ["GET", "/api/plugins/flows/files", "observe", "flows-plugin"],
  ["GET", "/api/plugins/flows/flow-inputs", "observe", "flows-plugin"],
  ["GET", "/api/plugins/flows/edit-mode-default", "observe", "flows-plugin"],
  ["GET", "/api/plugins/flows/edit-mode-state", "observe", "flows-plugin"],
  ["POST", "/api/plugins/flows/control", "operate", "flows-plugin"],
  ["PUT", "/api/plugins/flows/edit-mode-default", "operate", "flows-plugin"],
  ["GET", "/api/plugins/subagents/limits", "observe", "subagents-plugin"],
  ["POST", "/api/plugins/subagents/stop", "operate", "subagents-plugin"],
];

function loadWorkspacePlugins(): void {
  const byPlugin = new Map<string, { method: string; path: string; tier: Tier }[]>();
  for (const row of readWorkspaceDeclarations(REPO_ROOT).routeTiers) {
    const id = row.path.split("/")[3];
    byPlugin.set(id, [...(byPlugin.get(id) ?? []), row]);
  }
  for (const [id, rows] of byPlugin) registerPluginRouteTiers(id, rows);
}

const callerOf = (principalTier: Tier) =>
  ({ ip: "203.0.113.9", headers: {}, authVia: "device", principalTier }) as unknown as FastifyRequest;

beforeEach(() => clearPluginRouteTiers());
afterEach(() => clearPluginRouteTiers());

describe("plugin route tiers — parity with the former core rows", () => {
  it.each(FORMER_CORE_ROWS)("%s %s resolves to %s once its plugin is loaded", (method, route, tier, pkg) => {
    if (!has(pkg)) return; // removal tree: the plugin (and its rows) are absent
    loadWorkspacePlugins();
    expect(routeTier(method, route)).toBe(tier);
    expect(hasRouteTier(method, route)).toBe(true);
  });

  it.each(FORMER_CORE_ROWS)("%s %s fails closed to operate while its plugin is not loaded", (method, route) => {
    expect(routeTier(method, route)).toBe("operate");
  });

  it("an undeclared plugin route stays operate even with the plugin loaded", () => {
    loadWorkspacePlugins();
    expect(routeTier("GET", "/api/plugins/flows/x")).toBe("operate");
    expect(routeTier("DELETE", "/api/plugins/subagents/stop")).toBe("operate");
  });
});

describe.skipIf(!has("subagents-plugin"))("plugin route tiers — enforcement", () => {
  const stop = () => tierRefusalFor(callerOf("observe"), routeTier("POST", "/api/plugins/subagents/stop"), () => []);

  it("an observe caller is refused on POST /api/plugins/subagents/stop; a control caller too; operate passes", () => {
    loadWorkspacePlugins();
    expect(stop()).toMatchObject({ scope: "operate" });
    expect(tierRefusalFor(callerOf("control"), routeTier("POST", "/api/plugins/subagents/stop"), () => [])).toMatchObject({ scope: "operate" });
    expect(tierRefusalFor(callerOf("operate"), routeTier("POST", "/api/plugins/subagents/stop"), () => [])).toBeNull();
  });

  it("an observe caller may still read subagent limits", () => {
    loadWorkspacePlugins();
    expect(tierRefusalFor(callerOf("observe"), routeTier("GET", "/api/plugins/subagents/limits"), () => [])).toBeNull();
  });

  it("the stop route is refused to an observe caller even with the plugin unloaded (fail closed)", () => {
    expect(stop()).toMatchObject({ scope: "operate" });
  });
});

describe("plugin route tiers — foreign prefix", () => {
  it("a flows manifest row for /api/config is rejected and the tier is unchanged", () => {
    const before = routeTier("GET", "/api/config");
    const warnings = registerPluginRouteTiers("flows", [{ method: "GET", path: "/api/config", tier: "observe" }]).rejected;
    expect(warnings).toHaveLength(1);
    expect(routeTier("GET", "/api/config")).toBe(before);
  });
});
