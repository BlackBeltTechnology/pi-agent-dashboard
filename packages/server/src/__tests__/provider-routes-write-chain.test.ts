/**
 * Provider CRUD and the plugin `providersFile.update` share ONE serialized
 * providers.json write chain (change: extract-roles-from-core, P2 task 2.24 /
 * test-plan B32): a role mutator held on a deferred promise makes a concurrent
 * provider PATCH wait; the final file carries both changes.
 *
 * Run with an ephemeral HOME (`HOME=$(mktemp -d) npx vitest run ...`).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => {
  const home = process.env.HOME as string;
  process.env.PI_CODING_AGENT_DIR = `${home}/.pi/agent`;
  return { home };
});

vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: vi.fn().mockResolvedValue(undefined),
  peekModelRegistry: vi.fn(() => null),
  getBuiltinProviderIds: vi.fn().mockResolvedValue(new Set(["openai"])),
}));

import { createProvidersFileService } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { setProbeLookupAll } from "../package/provider-probe.js";
import { clearProviderHealth } from "../routes/provider-health-cache.js";
import { registerProviderRoutes } from "../routes/provider-routes.js";

const AGENT_DIR = join(env.home, ".pi", "agent");
const FILE = join(AGENT_DIR, "providers.json");
const file = () => JSON.parse(readFileSync(FILE, "utf-8"));
let app: FastifyInstance;

beforeEach(async () => {
  clearProviderHealth();
  setProbeLookupAll(async () => [{ address: "93.184.216.34", family: 4 as const }]);
  app = Fastify({ logger: false });
  registerProviderRoutes(app, { networkGuard: async () => {}, piGateway: { broadcast: vi.fn() } as never, port: 8000 });
  await app.ready();
  mkdirSync(AGENT_DIR, { recursive: true });
  writeFileSync(
    FILE,
    `${JSON.stringify(
      {
        providers: { anthropic: { baseUrl: "http://127.0.0.1:9/v1", apiKey: "k1", api: "openai-completions" } },
        roles: { fast: "anthropic/claude-haiku-4-5" },
      },
      null,
      2,
    )}\n`,
  );
});
afterEach(async () => {
  setProbeLookupAll(null);
  await app.close();
  rmSync(FILE, { force: true });
  clearProviderHealth();
});

describe("B32: provider CRUD waits for a pending role write", () => {
  it("PATCH apiKey issued while a role mutator is held lands after it; both survive", async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const order: string[] = [];
    const roleWrite = createProvidersFileService({ path: () => FILE }).update(["roles"], async (d) => {
      await held;
      order.push("role");
      return { ...d, roles: { fast: "openai/gpt-5-mini" } };
    });

    const put = app.inject({ method: "PATCH", url: "/api/providers/anthropic", payload: { apiKey: "k2" } });
    await new Promise((r) => setTimeout(r, 50));
    // The PATCH is queued behind the held role write: nothing written yet.
    expect(file().providers.anthropic.apiKey).toBe("k1");
    expect(order).toEqual([]);

    release();
    const [roleRes, res] = await Promise.all([roleWrite, put]);
    order.push("put");
    expect(roleRes).toEqual({ ok: true, changed: true });
    expect(res.statusCode).toBe(200);
    expect(order).toEqual(["role", "put"]);
    const after = file();
    expect(after.roles).toEqual({ fast: "openai/gpt-5-mini" });
    expect(after.providers.anthropic.apiKey).toBe("k2");
  });
});
