/**
 * E17 (host rows): the panel routes behind the REAL host tier gate + bearer
 * auth + network guard, with `hasOperateAuthority` from the REAL plugin
 * identity seam. Observe bearer → tier gate's `insufficient_scope`; a
 * trusted-network caller without credentials passes the tier gate and is
 * refused by the predicate; an operate bearer reaches the bridge.
 * The tier rows come from this plugin's manifest `routeTiers`, registered as the host loader does at boot.
 * @structural-pin reads this plugin's own package.json manifest: the declared `routeTiers` rows are the contract under test
 * See change: add-obs-studio-plugin (test-plan E17, E15 parity in situ); plugin-declared-route-tiers.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearPluginRouteTiers, registerPluginRouteTiers } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { registerBearerAuth } from "../../../../server/src/auth/bearer-auth.js";
import { createLocalTrustContext } from "../../../../server/src/auth/local-proof.js";
import { createNetworkGuard } from "../../../../server/src/auth/localhost-guard.js";
import { createRouteTierGate } from "../../../../server/src/auth/route-tier-gate.js";
import { createPluginIdentity } from "../../../../server/src/identity/plugin-identity.js";
import { PairedDeviceRegistry } from "../../../../server/src/pairing/paired-devices.js";
import { obsApp } from "./helpers.js";

const apps: FastifyInstance[] = [];
afterEach(async () => {
  clearPluginRouteTiers();
  for (const a of apps.splice(0)) await a.close();
});

function registerManifestRouteTiers(): void {
  const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../package.json"), "utf8")) as {
    "pi-dashboard-plugin": { id: string; routeTiers: Parameters<typeof registerPluginRouteTiers>[1] };
  };
  const m = pkg["pi-dashboard-plugin"];
  expect(registerPluginRouteTiers(m.id, m.routeTiers).rejected).toEqual([]);
}

async function mk() {
  registerManifestRouteTiers();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "obs-host-gates-"));
  const reg = new PairedDeviceRegistry(path.join(dir, "paired.json"));
  const tokens = { observe: reg.add("o", "manual", "observe").token, operate: reg.add("p", "manual", "operate").token };
  const trusted = ["192.168.16.0/24"];
  const identity = createPluginIdentity("obs-studio", {
    isEnforced: () => false,
    principalOfRequest: () => null,
    resolveUpgrade: async () => null,
    policy: { authorize: async () => true },
    pluginDataRoot: (id) => path.join(dir, id),
    localTrust: createLocalTrustContext("tok", () => false),
  });
  const r = await obsApp({
    authority: (req) => identity.hasOperateAuthority(req),
    networkGuard: createNetworkGuard(trusted) as never,
    before: (app) => {
      app.decorateRequest("isAuthenticated", false);
      registerBearerAuth(app, { registry: reg });
      app.addHook("onRequest", createRouteTierGate({ getTrustedNetworks: () => trusted, logRefusal: () => {} }));
    },
  });
  apps.push(r.app);
  return { ...r, tokens };
}

describe("E17 behind the host gates", () => {
  it("observe bearer POST scene → 403 insufficient_scope (tier gate), 0 spawns", async () => {
    const { app, children, tokens } = await mk();
    const r = await app.inject({ method: "POST", url: "/api/plugins/obs-studio/obs/scene", payload: { sceneName: "A" }, remoteAddress: "203.0.113.5", headers: { authorization: `Bearer ${tokens.observe}` } });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ error: "insufficient_scope", scope: "operate" });
    expect(children).toHaveLength(0);
  });

  it("observe bearer GET screenshot → insufficient_scope; GET status → allowed", async () => {
    const { app, tokens } = await mk();
    const h = { authorization: `Bearer ${tokens.observe}` };
    expect((await app.inject({ method: "GET", url: "/api/plugins/obs-studio/obs/screenshot", remoteAddress: "203.0.113.5", headers: h })).json()).toMatchObject({ error: "insufficient_scope" });
    expect((await app.inject({ method: "GET", url: "/api/plugins/obs-studio/obs/status", remoteAddress: "203.0.113.5", headers: h })).statusCode).toBe(200);
  });

  it("trusted-network caller without credentials GET screenshot → operate_required (predicate), 0 spawns", async () => {
    const { app, children } = await mk();
    const r = await app.inject({ method: "GET", url: "/api/plugins/obs-studio/obs/screenshot", remoteAddress: "192.168.16.220" });
    expect(r.statusCode).toBe(403);
    expect(r.json()).toMatchObject({ error: "operate_required" });
    expect(children).toHaveLength(0);
  });

  it("operate bearer reaches the bridge", async () => {
    const { app, children, tokens } = await mk();
    const r = await app.inject({ method: "POST", url: "/api/plugins/obs-studio/obs/record", payload: { on: true }, remoteAddress: "203.0.113.5", headers: { authorization: `Bearer ${tokens.operate}` } });
    expect(r.statusCode).toBe(200);
    expect(children).toHaveLength(1);
  });

  // See change: add-app-bar-status-slot (test-plan #E15).
  it("#E15 live: observe bearer → insufficient_scope, trusted network → operate_required, operator → 200, unknown service → 404", async () => {
    const { app, children, tokens } = await mk();
    const get = (service: string, remoteAddress: string, token?: string) =>
      app.inject({ method: "GET", url: `/api/plugins/obs-studio/${service}/live`, remoteAddress, headers: token ? { authorization: `Bearer ${token}` } : {} });
    const observe = await get("obs", "203.0.113.5", tokens.observe);
    expect(observe.statusCode).toBe(403);
    expect(observe.json()).toMatchObject({ error: "insufficient_scope" });
    const trusted = await get("obs", "192.168.16.220");
    expect(trusted.statusCode).toBe(403);
    expect(trusted.json()).toMatchObject({ error: "operate_required" });
    expect((await get("nope", "203.0.113.5", tokens.operate)).statusCode).toBe(404);
    expect(children).toHaveLength(0);
    expect((await get("obs", "203.0.113.5", tokens.operate)).statusCode).toBe(200);
    expect(children).toHaveLength(1);
  });
});
