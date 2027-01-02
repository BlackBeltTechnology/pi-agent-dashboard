/**
 * Who may call what, behind the REAL host tier gate, bearer auth and network guard,
 * with the tiers of this plugin's own manifest (test-plan #E11).
 * @structural-pin reads this plugin's package.json: the declared `routeTiers` are the contract under test
 * See change: add-dictation-plugin.
 */
import fs from "node:fs";
import path from "node:path";
import { clearPluginRouteTiers, registerPluginRouteTiers } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { FastifyInstance, InjectOptions } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registerBearerAuth } from "../../../../server/src/auth/bearer-auth.js";
import { createLocalTrustContext } from "../../../../server/src/auth/local-proof.js";
import { createNetworkGuard } from "../../../../server/src/auth/localhost-guard.js";
import { createRouteTierGate } from "../../../../server/src/auth/route-tier-gate.js";
import { createPluginIdentity } from "../../../../server/src/identity/plugin-identity.js";
import { PairedDeviceRegistry } from "../../../../server/src/pairing/paired-devices.js";
import { dictationApp, MODEL, PREPARE, tmpDir } from "./helpers.js";

const apps: FastifyInstance[] = [];
afterEach(async () => {
  clearPluginRouteTiers();
  for (const a of apps.splice(0)) await a.close();
});

const PLUGIN = "/api/plugins/dictation";
const ROUTES: Record<string, InjectOptions> = {
  status: { method: "GET", url: `${PLUGIN}/status?language=en` },
  prepare: PREPARE,
  asset: { method: "GET", url: `${PLUGIN}/assets/${MODEL.sha256}/${MODEL.name}` },
  install: { method: "POST", url: `${PLUGIN}/install`, payload: { engine: "local", language: "en" } },
  "set key": { method: "PUT", url: `${PLUGIN}/credential`, payload: { engine: "cloudy", key: "apiKey", value: "sk-replaced" } },
  "remove key": { method: "DELETE", url: `${PLUGIN}/credential?engine=cloudy&key=apiKey` },
};
const OPERATE_ONLY = ["install", "set key", "remove key"];

async function mk({ seam = true } = {}) {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../package.json"), "utf8"))["pi-dashboard-plugin"];
  expect(registerPluginRouteTiers(manifest.id, manifest.routeTiers).rejected).toEqual([]);
  const dir = tmpDir("dictation-gates-");
  const registry = new PairedDeviceRegistry(path.join(dir, "paired.json"));
  const token = (tier: "observe" | "control" | "operate") => registry.add(tier, "manual", tier).token;
  const tokens = { observe: token("observe"), control: token("control"), operate: token("operate") };
  const trusted = ["192.168.16.0/24"];
  const identity = createPluginIdentity("dictation", {
    isEnforced: () => false,
    principalOfRequest: () => null,
    resolveUpgrade: async () => null,
    policy: { authorize: async () => true },
    pluginDataRoot: (id) => path.join(dir, id),
    localTrust: createLocalTrustContext("tok", () => false),
  });
  const made = await dictationApp({
    authority: seam ? (request) => identity.hasOperateAuthority(request) : null,
    networkGuard: createNetworkGuard(trusted) as never,
    before: (app) => {
      app.decorateRequest("isAuthenticated", false);
      registerBearerAuth(app, { registry });
      app.addHook("onRequest", createRouteTierGate({ getTrustedNetworks: () => trusted, logRefusal: () => {} }));
    },
  });
  apps.push(made.app);
  await made.assets.install([MODEL]);
  const call = (route: string, who: keyof typeof tokens | "trusted-network") =>
    made.app.inject({
      ...ROUTES[route],
      remoteAddress: who === "trusted-network" ? "192.168.16.220" : "203.0.113.5",
      headers: who === "trusted-network" ? {} : { authorization: `Bearer ${tokens[who]}` },
    } as InjectOptions);
  return { ...made, call };
}

describe("route access (#E11)", () => {
  it("an observe device is refused everywhere", async () => {
    const { call, prepared } = await mk();
    for (const route of Object.keys(ROUTES)) {
      const r = await call(route, "observe");
      expect(r.statusCode, route).toBe(403);
      expect(r.json(), route).toMatchObject({ error: "insufficient_scope" });
    }
    expect(prepared).toHaveLength(0);
  });

  it.each(["control", "trusted-network"] as const)("%s may dictate but not change keys or install", async (who) => {
    const { call, prepared, stored } = await mk();
    for (const route of ["status", "prepare", "asset"]) expect((await call(route, who)).statusCode, route).toBe(200);
    expect(prepared).toHaveLength(1);
    for (const route of OPERATE_ONLY) expect((await call(route, who)).statusCode, route).toBe(403);
    expect(stored.get("cloudy.apiKey")).toBe("sk-original");
    expect(prepared).toHaveLength(1);
  });

  it("an operate device may do everything", async () => {
    const { call, stored } = await mk();
    for (const route of Object.keys(ROUTES)) expect((await call(route, "operate")).statusCode, route).toBeLessThan(300);
    expect(stored.has("cloudy.apiKey")).toBe(false);
  });

  it("refuses keys and installs when the host offers no identity seam", async () => {
    const { call, stored, prepared } = await mk({ seam: false });
    for (const route of OPERATE_ONLY) {
      const r = await call(route, "operate");
      expect(r.statusCode, route).toBe(403);
      expect(r.json()).toEqual({ error: "operate_required" });
    }
    expect(stored.get("cloudy.apiKey")).toBe("sk-original");
    expect(prepared).toHaveLength(0);
  });
});
