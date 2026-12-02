/**
 * `/plugin-assets` under the host's baseline CSP. The server latency budget of the runtime-client endpoints (#P4)
 * is in `plugin-assets-integration.budget.test.ts`.
 *
 * See change: decouple-plugins-from-core (tasks 6.10, 6.11; test-plan #E83 CSP half, #P4).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { clearDiscoveryCache, clearStatusStore, registerPluginAssetsRoute } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildCsp, buildStrictCsp, registerCsp } from "../auth/csp.js";
import { grantClientTrust } from "../auth/plugin-trust-store.js";
import { getRuntimeClientRegistry, installRuntimeClientRegistry, resetRuntimeClientRegistry } from "../plugin-runtime-clients.js";
import { HOME_OVERRIDE, makeMk } from "./helpers/plugin-assets-kit.js";

/** `app.inject` reaches the page as `Host: localhost:80`: the dashboard CSP frames `http://*.localhost` there (D6). */
const PREVIEW_FRAMES = ["http://*.localhost"];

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

describe("E83: the host baseline CSP stamps /plugin-assets; there is no per-app CSP", () => {
  it.each(["report", "enforce"] as const)("%s mode", async (mode) => {
    mk("ext", 2);
    const reg = installRuntimeClientRegistry({ repoRoot, declaredIds: () => ["flows"] });
    const sha = reg.currentContentHash("ext") as string;
    grantClientTrust("ext", sha);
    app = Fastify({ logger: false });
    registerCsp(app, mode);
    registerPluginAssetsRoute(app, { getRegistry: getRuntimeClientRegistry });
    await app.ready();
    const res = await app.inject({ method: "GET", url: `/plugin-assets/ext/${sha}/index.js` });
    expect(res.statusCode).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    // `report`: baseline + strict Report-Only; `enforce`: strict enforcing. A non-HTML asset carries no nonce.
    const ro = [res.headers["content-security-policy-report-only"]].flat().filter((v): v is string => typeof v === "string");
    const en = [res.headers["content-security-policy"]].flat().filter((v): v is string => typeof v === "string");
    expect(ro.map((v) => v.split("; report-uri")[0])).toEqual(mode === "report" ? [buildCsp(PREVIEW_FRAMES), buildStrictCsp(undefined, PREVIEW_FRAMES)] : []);
    expect(en.map((v) => v.split("; report-uri")[0])).toEqual(mode === "enforce" ? [buildStrictCsp(undefined, PREVIEW_FRAMES)] : []);
  });
});
