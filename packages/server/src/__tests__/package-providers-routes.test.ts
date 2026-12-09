/**
 * GET /api/package-providers (+ POST /refresh) — client-visible shape, masking, load state.
 * Harness exemplar: models-introspection-routes.test.ts (Fastify inject + createTestServer).
 *
 * See change: package-registered-provider-loading (test-plan #X3, #E21, #E22).
 */

import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import Fastify from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PackageGroupSnapshot, PackageProviderApplyState } from "../model-proxy/package-provider-contract.js";
import {
  _setPackageProviderLoaderForTests,
  PackageProviderLoader,
  type RefreshableRuntime,
  refreshPackageModels,
} from "../model-proxy/package-provider-loader.js";
import { type PackageProvidersRouteLoader, registerPackageProvidersRoutes } from "../routes/package-providers-routes.js";
import { makeFakeLoader } from "../test-support/fake-pi-extensions.js";
import { proofFetch } from "../test-support/local-credential-stamp.js";
import { createTestServer, type TestServerHandle } from "../test-support/test-server.js";

function fakeLoader(groups: PackageGroupSnapshot[], applyStates: PackageProviderApplyState[] = []) {
  const requestRun = vi.fn(async () => {});
  const loader: PackageProvidersRouteLoader = {
    getGroups: () => groups,
    getStatus: () => ({ state: "ready", finishedAt: "2026-01-01T00:00:00.000Z", failures: [], skipped: [], timedOut: [] }),
    getApplyStates: async () => applyStates,
    requestRun,
  };
  return { loader, requestRun };
}

async function get(loader: PackageProvidersRouteLoader, auth: Record<string, unknown> = {}) {
  const app = Fastify();
  registerPackageProvidersRoutes(app, { loader, readAuth: () => auth });
  const res = await app.inject({ method: "GET", url: "/api/package-providers" });
  await app.close();
  return { res, body: JSON.parse(res.body) as PackageProvidersResponse };
}

const group = (registrations: PackageGroupSnapshot["registrations"]): PackageGroupSnapshot => ({
  groupId: "npm:@acme/pi-provider",
  label: "npm:@acme/pi-provider",
  registrations,
});

describe("GET /api/package-providers", () => {
  it("#E21 a literal key and header values never leave the server", async () => {
    const { loader } = fakeLoader([
      group([
        {
          name: "acme-llm",
          config: {
            name: "Acme",
            apiKey: "sk-secret-123",
            headers: { "X-Token": "tok-456" },
            baseUrl: "https://acme.test/v1",
            api: "openai-completions",
            models: [{ id: "m1", name: "M1", headers: { "X-Token": "tok-456" } }],
          },
        },
      ]),
    ]);
    const { res, body } = await get(loader);
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("sk-secret-123");
    expect(res.body).not.toContain("tok-456");
    expect(body.providers[0]).toMatchObject({
      id: "acme-llm",
      displayName: "Acme",
      origin: "package",
      source: "npm:@acme/pi-provider",
      keySource: "set by the package",
      baseUrl: "https://acme.test/v1",
      api: "openai-completions",
      models: [{ id: "m1", name: "M1" }],
      storedCredential: false,
    });
  });

  it("#E22 keySource: env name / stored credential / none", async () => {
    const { loader } = fakeLoader([
      group([
        { name: "env-llm", config: { apiKey: "$ACME_API_KEY" } },
        { name: "braced-llm", config: { apiKey: "${ACME_API_KEY}" } },
        { name: "stored-llm", config: {} },
        { name: "none-llm", config: {} },
      ]),
    ]);
    const { body } = await get(loader, { "stored-llm": { type: "api_key", key: "zzz" } });
    const ks = Object.fromEntries(body.providers.map((p) => [p.id, [p.keySource, p.storedCredential]]));
    expect(ks).toEqual({
      "env-llm": ["ACME_API_KEY", false],
      "braced-llm": ["ACME_API_KEY", false],
      "stored-llm": ["stored credential", true],
      "none-llm": ["none", false],
    });
    expect(JSON.stringify(body)).not.toContain("zzz");
  });

  it("carries registry apply states (warning, owner, lastGoodAt)", async () => {
    const { loader } = fakeLoader(
      [group([{ name: "anthropic", config: {} }, { name: "acme-llm", config: {} }])],
      [
        {
          name: "anthropic",
          groupId: "npm:@acme/pi-provider",
          applied: false,
          warning: { kind: "name_taken", ownerKind: "builtin", owner: "built-in" },
        },
        { name: "acme-llm", groupId: "npm:@acme/pi-provider", applied: true, lastGoodAt: "2026-01-01T00:00:00.000Z" },
      ],
    );
    const { body } = await get(loader);
    expect(body.providers[0].warning).toEqual({ kind: "name_taken", ownerKind: "builtin", owner: "built-in" });
    expect(body.providers[1].lastGoodAt).toBe("2026-01-01T00:00:00.000Z");
    expect(body).toMatchObject({ state: "ready", failures: [], skipped: [], timedOut: [] });
  });

  it("POST /api/package-providers/refresh answers 202 and queues a refresh run", async () => {
    const { loader, requestRun } = fakeLoader([]);
    const app = Fastify();
    registerPackageProvidersRoutes(app, { loader, readAuth: () => ({}) });
    const res = await app.inject({ method: "POST", url: "/api/package-providers/refresh" });
    await app.close();
    expect(res.statusCode).toBe(202);
    expect(JSON.parse(res.body)).toEqual({ queued: true });
    expect(requestRun).toHaveBeenCalledWith({ trigger: "refresh", refresh: true });
  });
});

// #X3 — the load never blocks startup or /api/health.
describe("startup load runs in the background (#X3)", () => {
  let handle: TestServerHandle;
  let release!: () => void;
  const gate = new Promise<void>((r) => {
    release = r;
  });

  beforeAll(async () => {
    const entry = "/pkgs/acme/index.ts";
    const pi = {
      SettingsManager: { create: () => ({}) },
      DefaultPackageManager: class {
        async resolve() {
          return {
            extensions: [
              { path: entry, enabled: true, metadata: { source: "npm:@acme/pi-provider", scope: "user", origin: "package" } },
            ],
          };
        }
        listConfiguredPackages() {
          return [];
        }
      },
      async discoverAndLoadExtensions() {
        const runtime: any = {
          pendingProviderRegistrations: [],
          registerProvider: () => {},
          unregisterProvider: () => {},
          registerNativeProvider: () => {},
          registerVirtualModel: () => {},
        };
        await gate;
        runtime.pendingProviderRegistrations.push({ name: "acme-llm", config: { models: [{ id: "m1" }] } });
        return { errors: [], runtime };
      },
    };
    _setPackageProviderLoaderForTests(
      new PackageProviderLoader({
        loadPi: async () => pi,
        agentDir: "/nonexistent-agent",
        neutralDir: `${process.env.HOME}/.pi-dashboard/package-providers`,
        listManagedOwnership: () => ({}),
        reconcile: async () => {},
        getApplyStates: () => [],
      }),
    );
    handle = await createTestServer();
  }, 60_000);

  afterAll(async () => {
    release();
    await handle?.stop();
    _setPackageProviderLoaderForTests(null);
  });

  it("health answers and state is loading before the factory returns, ready after", async () => {
    const base = `http://127.0.0.1:${handle.httpPort}`;
    expect((await fetch(`${base}/api/health`)).status).toBe(200);
    const before = (await (await proofFetch(`${base}/api/package-providers`)).json()) as PackageProvidersResponse;
    expect(before.state).toBe("loading");
    release();
    await vi.waitFor(async () => {
      const after = (await (await proofFetch(`${base}/api/package-providers`)).json()) as PackageProvidersResponse;
      expect(after.state).toBe("ready");
      expect(after.providers.map((p) => p.id)).toEqual(["acme-llm"]);
    });
  });
});

// #E31 — Refresh: 202 at once, run ends with runtime.refresh({ allowNetwork: true }),
// refreshed models listed, a throwing refreshModels keeps the previous models with refreshError.
describe("POST /api/package-providers/refresh (#E31)", () => {
  it("answers 202 before the run; outcome arrives via the event and the GET", async () => {
    const refreshModels = async () => [];
    const ids = (n: number, p: string) => Array.from({ length: n }, (_, i) => ({ id: `${p}-${i + 1}` }));
    const world = {
      packages: [
        {
          source: "npm:@acme/pi-provider",
          path: "/pkgs/acme/index.ts",
          factory: (api: { registerProvider(n: string, c: Record<string, unknown>): void }) =>
            api.registerProvider("acme-llm", { models: ids(3, "acme"), refreshModels }),
        },
        {
          source: "npm:@x/flaky",
          path: "/pkgs/flaky/index.ts",
          factory: (api: { registerProvider(n: string, c: Record<string, unknown>): void }) =>
            api.registerProvider("flaky-llm", { models: ids(2, "flaky"), refreshModels }),
        },
      ],
    };
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((r) => {
      releaseRefresh = r;
    });
    const runtime: RefreshableRuntime & { refresh: ReturnType<typeof vi.fn> } = {
      refresh: vi.fn(async () => {
        await refreshGate;
        return { errors: new Map([["flaky-llm", new Error("upstream 500")]]) };
      }),
      getModels: (id: string) => (id === "acme-llm" ? ids(5, "acme") : []),
    };
    const broadcast = vi.fn();
    const reconcile = vi.fn(async () => {});
    const { loader } = makeFakeLoader(world, {
      broadcast,
      reconcile,
      refreshRuntime: (providerIds) => refreshPackageModels(runtime, providerIds),
    });
    await loader.requestRun({ trigger: "startup" });
    broadcast.mockClear();

    const app = Fastify();
    registerPackageProvidersRoutes(app, { loader, readAuth: () => ({}) });
    const res = await app.inject({ method: "POST", url: "/api/package-providers/refresh" });
    expect(res.statusCode).toBe(202);
    expect(broadcast).not.toHaveBeenCalled();

    releaseRefresh();
    await vi.waitFor(() => expect(broadcast).toHaveBeenCalled());
    expect(runtime.refresh).toHaveBeenCalledWith(
      expect.objectContaining({ allowNetwork: true, providers: ["acme-llm", "flaky-llm"] }),
    );
    // Reconciled again after the refresh so the registry re-checks refreshed models for `!command` headers.
    const reconcileAfterRefresh = reconcile.mock.invocationCallOrder.at(-1) ?? 0;
    expect(reconcileAfterRefresh).toBeGreaterThan(runtime.refresh.mock.invocationCallOrder[0]);

    const body = JSON.parse((await app.inject({ method: "GET", url: "/api/package-providers" })).body) as PackageProvidersResponse;
    await app.close();
    const byId = Object.fromEntries(body.providers.map((p) => [p.id, p]));
    expect(byId["acme-llm"].models).toHaveLength(5);
    expect(byId["acme-llm"].refreshError).toBeUndefined();
    expect(byId["flaky-llm"].models.map((m) => m.id)).toEqual(["flaky-1", "flaky-2"]);
    expect(byId["flaky-llm"].refreshError).toBe("upstream 500");
  });
});
