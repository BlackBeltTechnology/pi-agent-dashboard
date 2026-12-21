// @vitest-environment node
/**
 * B22: the roles plugin's manifest `routeTiers` (registered the way the host
 * loader does) put every mutating route at `operate`; a caller below operate
 * (anonymous, observe, control) is refused with the file byte-identical, an
 * operate caller writes; no response body carries a credential. The gate
 * decides on the matched route pattern with the host primitives (`routeTier`,
 * `rank`), exactly like the server's tier gate.
 * @structural-pin reads this plugin's own package.json manifest: the declared `routeTiers` rows are the contract under test
 * See change: extract-roles-from-core (task 6.9).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createProvidersFileService } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import {
  clearPluginRouteTiers,
  hasRouteTier,
  registerPluginRouteTiers,
  routeTier,
} from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { rank, type Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mountRoleWriteRoutes, ROLES_BATCH_ROUTE, ROLES_FEED_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE } from "../role-write-routes.js";

const PKG = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "package.json");
const ROWS = (JSON.parse(readFileSync(PKG, "utf8")) as { "pi-dashboard-plugin": { routeTiers: Array<{ method: string; path: string; tier: Tier }> } })[
  "pi-dashboard-plugin"
].routeTiers;

const dirs: string[] = [];
beforeEach(() => {
  const { rejected } = registerPluginRouteTiers("roles", ROWS);
  if (rejected.length > 0) throw new Error(`roles routeTiers rejected: ${JSON.stringify(rejected)}`);
});
afterEach(() => {
  clearPluginRouteTiers();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function env(caller: Tier | "anon") {
  const dir = mkdtempSync(join(tmpdir(), "roles-tiers-"));
  dirs.push(dir);
  const file = join(dir, "providers.json");
  writeFileSync(file, JSON.stringify({ providers: { anthropic: { apiKey: "sk-PLANT" } }, roles: { fast: "x/y" } }, null, 2));
  const app = Fastify();
  const seen: string[] = [];
  app.addHook("onRequest", async (req, reply) => {
    const route = req.routeOptions?.url ?? "";
    seen.push(`${req.method} ${route}`);
    if (!route.startsWith("/api/")) return;
    if (caller === "anon") return reply.code(401).send({ error: "unauthorized" });
    if (rank(routeTier(req.method, route)) > rank(caller)) return reply.code(403).send({ error: "insufficient_scope" });
  });
  mountRoleWriteRoutes(app, {
    providersFile: createProvidersFileService({ path: () => file, warn: () => {} }),
    afterWrite: async () => {},
    feed: () => ({ type: "roles_list" }),
  });
  return { app, seen, bytes: () => readFileSync(file, "utf8"), json: () => JSON.parse(readFileSync(file, "utf8")) };
}

describe("manifest routeTiers rows", () => {
  it("the three mutating routes are operate; the feed snapshot is observe", () => {
    for (const p of [ROLES_BATCH_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE]) {
      expect(hasRouteTier("POST", p), p).toBe(true);
      expect(routeTier("POST", p), p).toBe("operate");
    }
    expect(routeTier("GET", ROLES_FEED_ROUTE)).toBe("observe");
  });

  it("every row is a route the plugin really registers", async () => {
    const e = env("operate");
    await e.app.inject({ method: "GET", url: ROLES_FEED_ROUTE });
    for (const url of [ROLES_BATCH_ROUTE, ROLES_PRESET_ROUTE, ROLES_REMOVE_ROUTE]) await e.app.inject({ method: "POST", url, payload: {} });
    expect(ROWS.map((r) => `${r.method} ${r.path}`).sort()).toEqual([...new Set(e.seen)].sort());
  });
});

describe("B22: tier gate on the batch route", () => {
  it.each<[Tier | "anon", boolean]>([
    ["anon", false],
    ["observe", false],
    ["control", false],
    ["operate", true],
  ])("caller %s → writes: %s; never echoes credentials", async (caller, writes) => {
    const e = env(caller);
    const before = e.bytes();
    const res = await e.app.inject({ method: "POST", url: ROLES_BATCH_ROUTE, payload: { set: { fast: "a/b" } } });
    expect(res.body).not.toContain("sk-PLANT");
    if (writes) {
      expect(res.statusCode).toBe(200);
      expect(e.json().roles.fast).toBe("a/b");
    } else {
      expect(res.statusCode).toBeGreaterThanOrEqual(400);
      expect(e.bytes()).toBe(before);
    }
  });
});
