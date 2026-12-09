/**
 * Package providers (loader-owned and session-reported) produce no provider-auth row and
 * no OAuth-list entry; their stored credential is reported on the package entry
 * (test-plan #E25, #E26, #E27). Real storage on the ephemeral HOME; a real
 * `InternalRegistry` over a fake runtime classifies the catalogue ids.
 * Harness exemplar: provider-auth-routes.env.test.ts.
 *
 * See change: package-registered-provider-loading (D4.8, D6).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  _setRegistryRuntimeForTests,
  initOAuthRegistry,
  setPackageProviderIdsSource,
} from "../auth/provider-auth-registry.js";
import { InternalRegistry } from "../model-proxy/internal-registry.js";
import type { PackageGroupSnapshot } from "../model-proxy/package-provider-contract.js";
import { createPackageProviderIds } from "../model-proxy/package-provider-ids.js";
import {
  _resetForTests as resetCatalogue,
  setCatalogueForSession,
  setModelsForSession,
} from "../package/provider-catalogue-cache.js";
import { type PackageProvidersRouteLoader, registerPackageProvidersRoutes } from "../routes/package-providers-routes.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";
import { fakeModelRuntime } from "../test-support/fake-model-runtime.js";

const authDir = path.join(os.homedir(), ".pi", "agent");
const authPath = path.join(authDir, "auth.json");

const groups: PackageGroupSnapshot[] = [
  {
    groupId: "npm:@acme/pi-provider",
    label: "npm:@acme/pi-provider",
    registrations: [
      {
        name: "acme-llm",
        config: {
          baseUrl: "https://acme.test/v1",
          apiKey: "$ACME_API_KEY",
          api: "openai-completions",
          models: [{ id: "a1" }, { id: "a2" }, { id: "a3" }],
          oauth: { name: "Acme" } as never,
        },
      },
    ],
  },
];

const loader: PackageProvidersRouteLoader = {
  getGroups: () => groups,
  getStatus: () => ({ state: "ready", failures: [], skipped: [], timedOut: [] }),
  getApplyStates: async () => [],
  requestRun: vi.fn(async () => {}),
};

/** zai built in, corp-llm in models.json, local-vllm in providers.json, acme-llm loaded. */
function buildIds() {
  const runtime = fakeModelRuntime({ zai: ["glm-x"] });
  const registry = new InternalRegistry(runtime as any, {} as any, {
    readProviders: () => ({ "local-vllm": { baseUrl: "http://localhost:8001/v1", apiKey: "sk-local" } }) as any,
    readModels: () => [{ id: "c1", provider: "corp-llm", baseUrl: "https://corp.example/v1" }] as any,
    readAuth: () => ({}),
    readBlocks: () => ({}),
    discoverCustomProviders: async () => [],
    env: { ACME_API_KEY: "k" },
    packageProviders: { getGroups: () => groups },
  });
  registry.reconcilePackages();
  return createPackageProviderIds({ registry: () => registry });
}

const info = (id: string, extra: Partial<ProviderInfo> = {}): ProviderInfo => ({
  id,
  displayName: id,
  hasOAuth: false,
  configured: false,
  ...extra,
});

async function buildApps(oauth: { oauthRegistry?: []; oauthReady: Promise<void> } = { oauthRegistry: [], oauthReady: Promise.resolve() }) {
  const ids = buildIds();
  setPackageProviderIdsSource(ids);
  const app = Fastify({ logger: false });
  registerProviderAuthRoutes(app, {
    piGateway: { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any,
    browserGateway: { broadcastToAll: vi.fn() } as any,
    ...oauth,
  });
  registerPackageProvidersRoutes(app, { loader, sessionProviders: ids.sessionProviders });
  await app.ready();
  return { app, ids };
}

let original: string | null = null;

beforeEach(() => {
  fs.mkdirSync(authDir, { recursive: true });
  try { original = fs.readFileSync(authPath, "utf-8"); } catch { original = null; }
  fs.rmSync(authPath, { force: true });
  resetCatalogue();
});

afterEach(() => {
  if (original !== null) fs.writeFileSync(authPath, original);
  else fs.rmSync(authPath, { force: true });
  setPackageProviderIdsSource(undefined);
  _setRegistryRuntimeForTests(null);
  resetCatalogue();
});

describe("package providers in provider-auth status", () => {
  it("#E25 status rows only for zai and corp-llm; acme-llm listed once (package), a-llm (session, /w/a)", async () => {
    const { app } = await buildApps();
    setModelsForSession("S", [{ provider: "a-llm", id: "a-m1" }]);
    setCatalogueForSession("S", [
      info("zai", { configured: true, source: "environment", envVar: "ZAI_API_KEY" }),
      info("corp-llm"),
      info("local-vllm", { custom: true }),
      info("acme-llm", { configured: true, source: "environment", envVar: "ACME_API_KEY" }),
      info("a-llm"),
    ], { cwd: "/w/a" });

    const status = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json();
    expect(status.map((r: { id: string }) => r.id).sort()).toEqual(["corp-llm", "zai"]);

    const pkg = (await app.inject({ method: "GET", url: "/api/package-providers" })).json() as PackageProvidersResponse;
    expect(pkg.providers.map((p) => [p.id, p.origin, p.cwd])).toEqual([
      ["acme-llm", "package", undefined],
      ["a-llm", "session", "/w/a"],
    ]);
    expect(pkg.providers[1].models).toEqual([{ id: "a-m1" }]);
    await app.close();
  });

  it("#E26 a stored acme-llm OAuth credential is no status row; the package entry reports it", async () => {
    fs.writeFileSync(authPath, JSON.stringify({ "acme-llm": { type: "oauth", access: "at", refresh: "rt", expires: 1 } }));
    const { app } = await buildApps();

    const status = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json();
    expect(status.some((r: { id: string }) => r.id.startsWith("acme-llm"))).toBe(false);

    const pkg = (await app.inject({ method: "GET", url: "/api/package-providers" })).json() as PackageProvidersResponse;
    expect(pkg.providers.find((p) => p.id === "acme-llm")?.storedCredential).toBe(true);
    await app.close();
  });

  it("#E27 a loader-owned provider with an OAuth handler is not in the OAuth list built before it loaded", async () => {
    const oauthFlow = (name: string) => ({ name, login: async () => ({}) });
    const oauthReady = initOAuthRegistry({
      getRuntime: async () => ({
        runtime: {
          getProviders: () => [
            { id: "anthropic", auth: { oauth: oauthFlow("Anthropic") } },
            { id: "acme-llm", auth: { oauth: oauthFlow("Acme") } },
          ],
        },
      }),
      readVersion: () => "test",
      log: () => {},
    });
    await oauthReady;
    // The load registers acme-llm after the registry was built.
    const { app } = await buildApps({ oauthReady });

    const list = (await app.inject({ method: "GET", url: "/api/provider-auth/providers" })).json();
    expect(list.map((p: { id: string }) => p.id)).toEqual(["anthropic"]);
    const handlers = (await app.inject({ method: "GET", url: "/api/provider-auth/handlers" })).json();
    expect(handlers.ids).toEqual(["anthropic"]);
    await app.close();
    await initOAuthRegistry({ getRuntime: async () => { throw new Error("reset"); }, readVersion: () => "test", log: () => {} });
  });
});
