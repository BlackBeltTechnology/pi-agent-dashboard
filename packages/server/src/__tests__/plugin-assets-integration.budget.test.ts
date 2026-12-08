/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). Server latency budget of the runtime-client endpoints (10 runtime-eligible plugins × 50 files, warm stat cache,
 * localhost; spec plugin-runtime-client-loading: p95 ≤ 50 ms / ≤ 10 ms). Per-request 200 is asserted by the
 * blocking `plugin-activation-routes.test.ts`.
 * Split from `plugin-assets-integration.test.ts`. See change: decouple-plugins-from-core (tasks 6.10, 6.11; test-plan #P4), migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearDiscoveryCache, clearStatusStore, registerPluginAssetsRoute } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { grantClientTrust } from "../auth/plugin-trust-store.js";
import { getRuntimeClientRegistry, installRuntimeClientRegistry, resetRuntimeClientRegistry } from "../plugin-runtime-clients.js";
import { registerPluginActivationRoutes } from "../routes/plugin-activation-routes.js";
import { registerPluginRuntimeClientRoutes } from "../routes/plugin-runtime-client-routes.js";
import { HOME_OVERRIDE, makeMk } from "./helpers/plugin-assets-kit.js";

let originalHome: string | undefined;
let repoRoot: string;
let app: FastifyInstance | undefined;
const mk = makeMk(() => repoRoot);

beforeEach(() => {
  clearDiscoveryCache();
  clearStatusStore();
  fs.rmSync(HOME_OVERRIDE, { recursive: true, force: true });
  fs.mkdirSync(path.join(HOME_OVERRIDE, ".pi", "dashboard"), { recursive: true });
  originalHome = process.env.HOME;
  process.env.HOME = HOME_OVERRIDE;
  repoRoot = path.join(os.tmpdir(), `plugin-assets-int-root-${process.pid}-${Date.now()}`);
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  resetRuntimeClientRegistry();
  if (originalHome !== undefined) process.env.HOME = originalHome;
  else delete process.env.HOME;
  fs.rmSync(HOME_OVERRIDE, { recursive: true, force: true });
  fs.rmSync(repoRoot, { recursive: true, force: true });
});

describe("P4: runtime-client endpoints stay within the server latency budget", () => {
  async function p95(url: string, n = 200): Promise<number> {
    const times: number[] = [];
    for (let i = 0; i < n; i++) {
      const t0 = performance.now();
      const res = await (app as FastifyInstance).inject({ method: "GET", url });
      times.push(performance.now() - t0);
      expect(res.statusCode).toBe(200);
    }
    times.sort((a, b) => a - b);
    return times[Math.floor(times.length * 0.95)];
  }

  it("10 admitted plugins × 50 files: GET /api/plugins and /api/plugins/runtime-clients p95 ≤ 50 ms, /plugin-assets p95 ≤ 10 ms", async () => {
    for (let i = 0; i < 10; i++) mk(`perf${i}`);
    const reg = installRuntimeClientRegistry({ repoRoot, declaredIds: () => ["flows"] });
    for (let i = 0; i < 10; i++) grantClientTrust(`perf${i}`, reg.currentContentHash(`perf${i}`) as string);
    app = Fastify({ logger: false });
    registerPluginActivationRoutes(app, { networkGuard: async () => undefined, broadcast: () => {}, repoRoot });
    registerPluginRuntimeClientRoutes(app, { networkGuard: async () => undefined, broadcast: () => {}, repoRoot, log: { info: () => {} } });
    registerPluginAssetsRoute(app, { getRegistry: getRuntimeClientRegistry });
    await app.ready();

    const listing = await app.inject({ method: "GET", url: "/api/plugins/runtime-clients" });
    expect(listing.json().plugins).toHaveLength(10);
    const sha = reg.currentContentHash("perf4") as string;

    expect(await p95("/api/plugins")).toBeLessThanOrEqual(50);
    expect(await p95("/api/plugins/runtime-clients")).toBeLessThanOrEqual(50);
    expect(await p95(`/plugin-assets/perf4/${sha}/chunk-9.js`)).toBeLessThanOrEqual(10);
  }, 60_000);
});
