/**
 * GET /api/package-providers (+ POST /refresh) — client-visible shape, masking, load state.
 * Harness exemplar: models-introspection-routes.test.ts (Fastify inject + createTestServer).
 *
 * See change: package-registered-provider-loading (test-plan #X3, #E21, #E22).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PackageProvidersResponse } from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import Fastify from "fastify";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { beginFlow } from "../auth/begin-flow.js";
import { abortAllFlows, cancelFlow, getFlow } from "../auth/provider-auth-adapter.js";
import type { PackageGroupSnapshot, PackageProviderApplyState } from "../model-proxy/package-provider-contract.js";
import {
  _setPackageProviderLoaderForTests,
  PackageProviderLoader,
  type RefreshableRuntime,
  refreshPackageModels,
} from "../model-proxy/package-provider-loader.js";
import {
  type PackageProvidersRouteDeps,
  type PackageProvidersRouteLoader,
  registerPackageProvidersRoutes,
} from "../routes/package-providers-routes.js";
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

async function get(
  loader: PackageProvidersRouteLoader,
  auth: Record<string, unknown> = {},
  extra: Partial<PackageProvidersRouteDeps> = {},
) {
  const app = Fastify();
  registerPackageProvidersRoutes(app, { loader, readAuth: () => auth, env: {}, ...extra });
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

  it("#E43 an unset key variable is marked", async () => {
    const { loader } = fakeLoader([group([{ name: "acme-llm", config: { apiKey: "$ACME_API_KEY" } }])]);
    const unset = await get(loader, {}, { env: {} });
    expect(unset.body.providers[0]).toMatchObject({ keySource: "ACME_API_KEY", keySourceUnset: ["ACME_API_KEY"] });
    const set = await get(loader, {}, { env: { ACME_API_KEY: "x" } });
    expect(set.body.providers[0].keySource).toBe("ACME_API_KEY");
    expect(set.body.providers[0].keySourceUnset).toBeUndefined();
    expect(set.res.body).not.toContain('"x"');
  });

  it("#E44 auth methods: oauth + api key, oauth only, none for a session entry; stored credential type", async () => {
    const runtimeProviders: Record<string, unknown> = {
      "both-llm": {
        auth: { oauth: { name: "Acme", login: async () => ({}) }, apiKey: { name: "API key", login: async () => ({}) } },
      },
      "oauth-llm": { auth: { oauth: { name: "Only", login: async () => ({}) } } },
    };
    const { loader } = fakeLoader([
      group([
        { name: "both-llm", config: { apiKey: "$KEY", oauth: {} } },
        { name: "oauth-llm", config: { oauth: {} } },
      ]),
    ]);
    const report = { cwd: "/a", models: [{ id: "s1" }], info: { id: "a-llm", displayName: "A", hasOAuth: true } } as never;
    const { body } = await get(
      loader,
      { "both-llm": { type: "api_key", key: "sk-stored" } },
      { runtime: async () => ({ getProvider: (id: string) => runtimeProviders[id] as never }), sessionProviders: () => [report] },
    );
    const byId = Object.fromEntries(body.providers.map((p) => [p.id, p]));
    expect(byId["both-llm"].authMethods).toEqual([
      { kind: "oauth", name: "Acme" },
      { kind: "api_key", name: "API key", form: "key" }, // pi built it (package-provider-setup D4)
    ]);
    expect(byId["both-llm"].storedCredentialType).toBe("api_key");
    expect(byId["oauth-llm"].authMethods).toEqual([{ kind: "oauth", name: "Only" }]);
    expect(byId["oauth-llm"].storedCredentialType).toBeUndefined();
    expect(byId["a-llm"].authMethods).toBeUndefined();
  });

  it("#E45 literal key and secret header: key source 'set by the package', no values in the body", async () => {
    const { loader } = fakeLoader([
      group([{ name: "acme-llm", config: { apiKey: "sk-literal-9", headers: { "X-Secret": "hdr-secret-7" } } }]),
    ]);
    const { res, body } = await get(loader);
    expect(body.providers[0].keySource).toBe("set by the package");
    expect(body.providers[0].keySourceUnset).toBeUndefined();
    expect(res.body).not.toContain("sk-literal-9");
    expect(res.body).not.toContain("hdr-secret-7");
  });

  it("native providers: name, base URL, models and login methods come from the object (no secret)", async () => {
    const native = {
      id: "native-llm",
      name: "Native LLM",
      baseUrl: "https://native.test/v1",
      auth: { oauth: { name: "Native OAuth", login: async () => ({}) }, apiKey: { name: "No login" } },
      getModels: () => [{ id: "n1", name: "N1" }, { id: "n2" }],
      streamSimple: () => ({}),
    };
    const { loader } = fakeLoader([group([{ name: "native-llm", config: {}, native }])]);
    const { body } = await get(loader, {}, {
      runtime: async () => ({ getProvider: () => native as never, hasConfiguredAuth: () => true }),
    });
    expect(body.providers).toHaveLength(1);
    expect(body.providers[0]).toMatchObject({
      id: "native-llm",
      displayName: "Native LLM",
      origin: "package",
      baseUrl: "https://native.test/v1",
      models: [{ id: "n1", name: "N1" }, { id: "n2" }],
      keySource: "resolved by the package",
      authMethods: [{ kind: "oauth", name: "Native OAuth" }],
      hasOAuth: true,
    });
  });

  it("#E7 (review) a key variable also read by a header: a stored key does not set the header use", async () => {
    const { loader } = fakeLoader(
      [group([{ name: "same-llm", config: { apiKey: "$SAME_KEY", headers: { "X-Api-Key": "$SAME_KEY" } } }])],
      [{ name: "same-llm", groupId: "npm:@acme/pi-provider", applied: true }],
    );
    const runtime = async () => ({ getProvider: () => undefined, hasConfiguredAuth: () => true }) as never;
    const stored = { "same-llm": { type: "api_key", key: "k" } };
    const unset = (await get(loader, stored, { runtime, env: {} })).body.providers[0];
    expect(unset.inputs).toEqual([{ name: "SAME_KEY", from: "key", set: false, reserved: false }]);
    expect(unset.setUp).toBe(false);
    const hostSet = (await get(loader, stored, { runtime, env: { SAME_KEY: "h" } })).body.providers[0];
    expect(hostSet.inputs?.[0].set).toBe(true);
    expect(hostSet.setUp).toBe(true);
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
        neutralDir: `${process.env.HOME}/.pi/dashboard/package-providers`,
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
      // Refresh covers the applied package ids (D2). See change: refresh-session-models-on-provider-change.
      getApplyStates: () => ["acme-llm", "flaky-llm"].map((name) => ({ name, groupId: "g", applied: true })),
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

// #E54 — a native applied by the global load stays ONE global row when a session reports it too.
describe("native provider reported by a session (#E54)", () => {
  it("is listed once, with origin package", async () => {
    const { InternalRegistry } = await import("../model-proxy/internal-registry.js");
    const { createPackageProviderIds } = await import("../model-proxy/package-provider-ids.js");
    const natives = new Map<string, any>();
    const runtime = {
      getProviders: () => [{ id: "anthropic" }, ...[...natives.keys()].map((id) => ({ id }))],
      getModels: (p?: string) => (p && natives.has(p) ? natives.get(p).getModels().map((m: any) => ({ ...m, provider: p })) : []),
      registerProvider: () => {},
      unregisterProvider: (id: string) => void natives.delete(id),
      registerNativeProvider: (p: any) => void natives.set(p.id, p),
    };
    const native = {
      id: "native-llm", name: "Native", baseUrl: "https://n.test",
      auth: { oauth: { name: "N", login: async () => ({}) } },
      getModels: () => [{ id: "n1" }], streamSimple: () => ({}),
    };
    const groups = [group([{ name: "native-llm", config: {}, native }])];
    const registry = new InternalRegistry(runtime as never, {} as never, {
      readProviders: () => ({}), readModels: () => [], readAuth: () => ({}), env: {}, packageProviders: { getGroups: () => groups },
    });
    registry.reconcilePackages();
    const report = { cwd: "/a", models: [{ id: "n1" }], info: { id: "native-llm", displayName: "Native", hasOAuth: true } } as never;
    const ids = createPackageProviderIds({ registry: () => registry, reports: () => [report] });
    expect(ids.sessionProviders()).toEqual([]);

    const { loader } = fakeLoader(groups);
    const { body } = await get(loader, {}, { sessionProviders: ids.sessionProviders });
    expect(body.providers.filter((p) => p.id === "native-llm")).toHaveLength(1);
    expect(body.providers[0].origin).toBe("package");
  });
});

// ── POST /api/package-providers/:id/sign-in (settings-fixes-r2 D14; #E62–#E66, #X9, #X10) ──
describe("POST /api/package-providers/:id/sign-in", () => {
  const authDir = path.join(os.homedir(), ".pi", "agent");
  const authPath = path.join(authDir, "auth.json");
  const OWNER = "npm:@acme/pi-provider";
  let originalAuth: string | null = null;
  beforeEach(() => {
    fs.mkdirSync(authDir, { recursive: true });
    try { originalAuth = fs.readFileSync(authPath, "utf-8"); } catch { originalAuth = null; }
  });
  afterEach(() => {
    abortAllFlows();
    if (originalAuth !== null) fs.writeFileSync(authPath, originalAuth);
    else fs.rmSync(authPath, { force: true });
    vi.restoreAllMocks();
  });
  const seed = (data: Record<string, unknown>) => fs.writeFileSync(authPath, `${JSON.stringify(data, null, 2)}\n`);
  const stored = () => (fs.existsSync(authPath) ? fs.readFileSync(authPath, "utf-8") : "");
  const oauthCred = () => ({ type: "oauth", refresh: "r", access: "a", expires: Date.now() + 3_600_000 });

  type Login = (i: any, o?: any) => Promise<any>;
  function setup(providers: Record<string, { oauth?: Login; apiKey?: Login | null }>, states?: PackageProviderApplyState[]) {
    const applyStates: PackageProviderApplyState[] = states ?? Object.keys(providers).map((name) => ({ name, groupId: OWNER, applied: true }));
    const { loader } = fakeLoader([], applyStates);
    const notifyBridges = vi.fn();
    const refreshProvider = vi.fn(async () => {});
    const runtime = {
      getProvider: (id: string) => {
        const p = providers[id];
        if (!p) return undefined;
        return {
          auth: {
            ...(p.oauth ? { oauth: { name: "Acme", login: p.oauth } } : {}),
            ...(p.apiKey === undefined ? {} : { apiKey: p.apiKey === null ? { name: "Key" } : { name: "Key", login: p.apiKey } }),
          },
        };
      },
    };
    const app = Fastify();
    registerPackageProvidersRoutes(app, {
      loader, readAuth: () => JSON.parse(stored() || "{}"), env: {}, runtime: async () => runtime as never, notifyBridges, refreshProvider,
    });
    const signIn = (id: string, method: unknown) =>
      app.inject({ method: "POST", url: `/api/package-providers/${id}/sign-in`, payload: { method } });
    return { app, signIn, applyStates, notifyBridges, refreshProvider };
  }
  const legacyOauth: Login & { deviceId?: unknown } = async (i, o) => {
    await i.prompt({ type: "select", message: "Region", options: [{ id: "eu", label: "EU" }] });
    await i.prompt({ type: "text", message: "Server" });
    await i.prompt({ type: "text", message: "User" });
    legacyOauth.deviceId = o?.getDeviceId;
    return { type: "oauth", refresh: "r", access: "a", expires: Date.now() + 3_600_000 };
  };
  const apiKeyLogin: Login = async (i) => ({ type: "api_key", key: await i.prompt({ type: "secret", message: "Enter API key" }) });
  const answer = (flowId: string, v: string) => getFlow(flowId)?.resolveInput?.(v);
  const settle = async (flowId: string) => { await getFlow(flowId)?.settled; return getFlow(flowId); };

  it("#E62 starts each method and reports the first pending step", async () => {
    const native: Login = async (i) => {
      await i.prompt({ type: "manual_code", message: "Paste code" });
      return oauthCred();
    };
    const { signIn } = setup({ a: { oauth: legacyOauth }, b: { apiKey: apiKeyLogin }, c: { oauth: native } });
    const a = await signIn("a", "oauth");
    expect(a.statusCode).toBe(200);
    expect(JSON.parse(a.body)).toMatchObject({ provider: "a", status: "pending", pending: { kind: "select" } });
    expect(JSON.parse(a.body).flowId).toEqual(expect.any(String));
    const b = JSON.parse((await signIn("b", "api_key")).body);
    expect(b.pending).toMatchObject({ kind: "secret", message: "Enter API key" });
    const c = JSON.parse((await signIn("c", "oauth")).body);
    expect(c.pending).toMatchObject({ kind: "manual_code" });
  });

  it("#E63 oauth answers complete: credential written with the stored env; bridges notified; device id reaches login", async () => {
    seed({ a: { type: "oauth", refresh: "old", access: "old", expires: 1, env: { REGION: "eu" } } });
    const { signIn, notifyBridges, refreshProvider } = setup({ a: { oauth: legacyOauth } });
    const { flowId } = JSON.parse((await signIn("a", "oauth")).body);
    answer(flowId, "eu");
    await vi.waitFor(() => expect(getFlow(flowId)?.pending?.kind).toBe("text"));
    answer(flowId, "srv");
    await vi.waitFor(() => expect(getFlow(flowId)?.pending?.kind).toBe("text"));
    answer(flowId, "me");
    expect((await settle(flowId))?.status).toBe("complete");
    const auth = JSON.parse(stored());
    expect(auth.a).toMatchObject({ type: "oauth", refresh: "r", access: "a", env: { REGION: "eu" } });
    expect(notifyBridges).toHaveBeenCalled();
    expect(refreshProvider).toHaveBeenCalledWith("a", "signin");
    expect(typeof (legacyOauth as any).deviceId).toBe("function");
  });

  it("#E13 sign-in: immediate notify, then a follow-up notify only after the coordinator settles", async () => {
    const { signIn, notifyBridges, refreshProvider } = setup({ keyconnect: { apiKey: apiKeyLogin } });
    let resolveRefresh!: () => void;
    refreshProvider.mockImplementation(() => new Promise<void>((r) => { resolveRefresh = r; }));
    const { flowId } = JSON.parse((await signIn("keyconnect", "api_key")).body);
    answer(flowId, "sk-live-1");
    expect((await settle(flowId))?.status).toBe("complete");
    expect(refreshProvider).toHaveBeenCalledWith("keyconnect", "signin");
    expect(notifyBridges).toHaveBeenCalledTimes(1);
    await new Promise((r) => setTimeout(r, 10));
    expect(notifyBridges).toHaveBeenCalledTimes(1);
    resolveRefresh();
    await vi.waitFor(() => expect(notifyBridges).toHaveBeenCalledTimes(2));
  });

  it("#E16 a failed sign-in runs no coordinator and no follow-up notify", async () => {
    const failing: Login = async (i) => {
      await i.prompt({ type: "secret", message: "Enter API key" });
      throw new Error("denied");
    };
    const { signIn, notifyBridges, refreshProvider } = setup({ keyconnect: { apiKey: failing } });
    const { flowId } = JSON.parse((await signIn("keyconnect", "api_key")).body);
    const flow = getFlow(flowId)!;
    answer(flowId, "bad");
    await flow.settled;
    expect(flow.status).toBe("error");
    await new Promise((r) => setTimeout(r, 10));
    expect(refreshProvider).not.toHaveBeenCalled();
    expect(notifyBridges).not.toHaveBeenCalled();
  });

  it("#E63 api key sign-in stores the key and keeps stored env", async () => {
    seed({ b: { type: "api_key", env: { HOST: "h" } } });
    const { signIn } = setup({ b: { apiKey: apiKeyLogin } });
    const { flowId } = JSON.parse((await signIn("b", "api_key")).body);
    answer(flowId, "sk-live-1");
    expect((await settle(flowId))?.status).toBe("complete");
    expect(JSON.parse(stored()).b).toEqual({ type: "api_key", key: "sk-live-1", env: { HOST: "h" } });
  });

  it("#E64 a stored credential of the other type → 409 naming it; auth.json untouched", async () => {
    seed({ "acme-llm": { type: "api_key", key: "k" } });
    const before = stored();
    const { signIn } = setup({ "acme-llm": { oauth: legacyOauth, apiKey: apiKeyLogin } });
    const res = await signIn("acme-llm", "oauth");
    expect(res.statusCode).toBe(409);
    expect(res.body).toContain("api_key");
    expect(stored()).toBe(before);
  });

  describe("#X9 nothing is written when the flow is no longer valid at write time", () => {
    const gated = (gate: Promise<void>): Login => async (i) => {
      await i.prompt({ type: "text", message: "Server" });
      await gate; // ignores the signal on purpose
      return oauthCred();
    };
    const cases: [string, (ctx: ReturnType<typeof setup>, flowId: string) => void][] = [
      ["cancel", (_c, flowId) => cancelFlow(getFlow(flowId)!)],
      ["server abort", () => abortAllFlows()],
      ["package removed", (c) => { c.applyStates.length = 0; }],
      ["id taken by another package", (c) => { c.applyStates[0] = { name: "acme-llm", groupId: "npm:@other/pkg", applied: true }; }],
    ];
    for (const [name, act] of cases) {
      it(name, async () => {
        seed({ keep: { type: "api_key", key: "k" } });
        const before = stored();
        let open!: () => void;
        const gate = new Promise<void>((r) => { open = r; });
        const ctx = setup({ "acme-llm": { oauth: gated(gate) } });
        const { flowId } = JSON.parse((await ctx.signIn("acme-llm", "oauth")).body);
        const flow = getFlow(flowId)!; // server abort empties the store: keep the record
        answer(flowId, "srv");
        await new Promise((r) => setTimeout(r, 10));
        act(ctx, flowId);
        open();
        await new Promise((r) => setTimeout(r, 30));
        await flow.settled;
        expect(flow.status).toBe("error");
        expect(stored()).toBe(before);
        expect(ctx.notifyBridges).not.toHaveBeenCalled();
      });
    }
  });

  it("#X9b a superseded flow resolving late writes nothing while another flow is pending", async () => {
    seed({ keep: { type: "api_key", key: "k" } });
    const before = stored();
    let open!: () => void;
    const gate = new Promise<void>((r) => { open = r; });
    const gated: Login = async (i) => {
      await i.prompt({ type: "text", message: "Server" });
      await gate; // ignores the signal on purpose
      return oauthCred();
    };
    const ctx = setup({ "acme-llm": { oauth: gated } });
    const { flowId } = JSON.parse((await ctx.signIn("acme-llm", "oauth")).body);
    const flowA = getFlow(flowId)!;
    answer(flowId, "srv");
    await vi.waitFor(() => expect(flowA.promptCount).toBe(1));
    cancelFlow(flowA);
    // flow B: same provider + owner, still pending
    const b = await beginFlow({
      provider: "acme-llm",
      loginFlow: { name: "B", login: async (i: any) => { await i.prompt({ type: "text", message: "B?" }); return oauthCred() as never; } },
      preAnswers: [],
      writeCredential: async () => {},
      notifyBridges: () => {},
      packageFlow: { owner: OWNER, startTimeout: "soft" },
    });
    expect(b.ok).toBe(true);
    open();
    await flowA.settled;
    expect(flowA.status).toBe("error");
    expect(stored()).toBe(before);
    expect(ctx.notifyBridges).not.toHaveBeenCalled();
  });

  describe("unsettled package logins are capped per provider id", () => {
    it("cancel → restart works while hung; 3 hung + 4th → 409; one settling frees a slot", async () => {
      seed({});
      let open!: () => void;
      const gate = new Promise<void>((r) => { open = r; });
      const hung: Login = async (i) => {
        await i.prompt({ type: "text", message: "Server" });
        await gate; // ignores cancel
        return oauthCred();
      };
      const { signIn } = setup({ a: { oauth: hung } });
      const flows = [];
      for (let n = 0; n < 3; n++) {
        const res = await signIn("a", "oauth");
        expect(res.statusCode).toBe(200);
        const flow = getFlow(JSON.parse(res.body).flowId)!;
        answer(flow.id, "srv");
        await vi.waitFor(() => expect(flow.promptCount).toBe(1));
        cancelFlow(flow); // record ends at once; login stays hung
        flows.push(flow);
      }
      const fourth = await signIn("a", "oauth");
      expect(fourth.statusCode).toBe(409);
      expect(fourth.body).toContain("Too many unfinished sign-ins for a");
      open();
      await Promise.all(flows.map((f) => f.settled));
      await vi.waitFor(async () => expect((await signIn("a", "oauth")).statusCode).toBe(200));
    });
  });

  it("#X10 an empty key is refused: auth.json unchanged, status error", async () => {
    seed({});
    const before = stored();
    const { signIn } = setup({ b: { apiKey: apiKeyLogin }, c: { apiKey: async () => ({ type: "api_key", key: "" }) } });
    const { flowId } = JSON.parse((await signIn("b", "api_key")).body);
    answer(flowId, "");
    const flow = await settle(flowId);
    expect(flow?.status).toBe("error");
    expect(stored()).toBe(before);
    const second = await signIn("c", "api_key");
    const id2 = second.statusCode === 200 ? JSON.parse(second.body).flowId : undefined;
    if (id2) expect((await settle(id2))?.status).toBe("error");
    else expect(second.statusCode).toBe(500);
    expect(stored()).toBe(before);
  });

  it("#E65 invalid ids / methods → 400, no flow started", async () => {
    seed({ anthropic: oauthCred() });
    const login = vi.fn(legacyOauth);
    const states: PackageProviderApplyState[] = [
      { name: "anthropic", groupId: OWNER, applied: false, warning: { kind: "name_taken", owner: "built-in", ownerKind: "builtin" } as never },
      { name: "name_taken", groupId: OWNER, applied: false },
      { name: "anthropic-api", groupId: OWNER, applied: true },
      { name: "acme-llm", groupId: OWNER, applied: true },
      { name: "nologin", groupId: OWNER, applied: true },
    ];
    const { signIn } = setup(
      { anthropic: { oauth: login }, name_taken: { oauth: login }, "anthropic-api": { oauth: login }, "acme-llm": { oauth: login }, nologin: { apiKey: null } },
      states,
    );
    for (const id of ["anthropic", "name_taken", "session-llm", "unknown", "anthropic-api"]) {
      expect((await signIn(id, "oauth")).statusCode, id).toBe(400);
    }
    expect((await signIn("acme-llm", "foo")).statusCode).toBe(400);
    expect((await signIn("nologin", "api_key")).statusCode).toBe(400);
    expect(login).not.toHaveBeenCalled();
  });

  it("#E66 audit and log lines carry event/actor/ip/provider/method/outcome and never an answer", async () => {
    seed({});
    const lines: string[] = [];
    vi.spyOn(console, "log").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    vi.spyOn(console, "warn").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    vi.spyOn(console, "error").mockImplementation((...a: unknown[]) => void lines.push(a.join(" ")));
    const { signIn } = setup({ b: { apiKey: apiKeyLogin } });
    const { flowId } = JSON.parse((await signIn("b", "api_key")).body);
    answer(flowId, "sk-never-log-me");
    await settle(flowId);
    const audit = lines.filter((l) => l.startsWith("[provider-auth] package_signin"));
    expect(audit.some((l) => /package_signin_start .*provider=b .*method=api_key .*outcome=ok .*actor=.* ip=/.test(l))).toBe(true);
    expect(audit.some((l) => /package_signin_write .*provider=b .*method=api_key .*outcome=written/.test(l))).toBe(true);
    expect(lines.join("\n")).not.toContain("sk-never-log-me");
  });
});

// ── Package sign-in on the real pi runtime (package-provider-setup D2, D4; #E45–#E47, #X6) ──
describe("package sign-in per kind (real pi runtime)", () => {
  let h: import("../test-support/package-provider-kinds.js").KindsHarness | undefined;
  afterEach(async () => {
    abortAllFlows();
    await h?.close();
    h = undefined;
  });
  const kindsHarness = () => import("../test-support/package-provider-kinds.js");
  const signIn = async (id: string, method: string) =>
    JSON.parse((await h!.app.inject({ method: "POST", url: `/api/package-providers/${id}/sign-in`, payload: { method } })).body);
  const answer = (flowId: string, v: string) => getFlow(flowId)?.resolveInput?.(v);

  it("#E45 K12 native login returning variables only is stored", async () => {
    const { loadKinds, clearAuth, readAuthFile } = await kindsHarness();
    clearAuth();
    h = await loadKinds(["K12"]);
    const { flowId } = await signIn("native-env-only", "api_key");
    answer(flowId, "eu");
    await getFlow(flowId)?.settled;
    expect(getFlow(flowId)?.status).toBe("complete");
    expect(JSON.parse(readAuthFile())["native-env-only"]).toEqual({ type: "api_key", env: { NE_REGION: "eu" } });
  });

  it("#E46 K2 pi-built key login answered empty: flow error, auth.json unchanged", async () => {
    const { loadKinds, seedAuth, readAuthFile } = await kindsHarness();
    seedAuth({ other: { type: "api_key", key: "o" } });
    const before = readAuthFile();
    h = await loadKinds(["K2"]);
    const { flowId } = await signIn("env-key", "api_key");
    const flow = getFlow(flowId)!;
    answer(flowId, "");
    await flow.settled;
    expect(flow.status).toBe("error");
    expect(readAuthFile()).toBe(before);
  });

  it("#E47 K9 OAuth sign-in completes: the next list reports it set up (no load run)", async () => {
    const { loadKinds, clearAuth } = await kindsHarness();
    clearAuth();
    h = await loadKinds(["K9"]);
    const list = async () =>
      (JSON.parse((await h!.app.inject({ method: "GET", url: "/api/package-providers" })).body) as PackageProvidersResponse).providers[0];
    expect((await list()).setUp).toBe(false);
    const { flowId } = await signIn("oauth-key", "oauth");
    answer(flowId, "srv");
    await getFlow(flowId)?.settled;
    expect(getFlow(flowId)?.status).toBe("complete");
    expect((await list()).setUp).toBe(true);
  });

  it("#X6 a refresh that never settles: the flow still completes (bounded wait) with the credential stored", async () => {
    // Injected bound (production default 5 s); an unbounded wait would leave the flow pending.
    const { loadKinds, clearAuth, readAuthFile } = await kindsHarness();
    clearAuth();
    let real!: import("../test-support/package-provider-kinds.js").KindsHarness["runtime"];
    const refresh = vi.fn(() => new Promise<never>(() => {}));
    h = await loadKinds(["K9"], {
      availabilityWaitMs: 50,
      runtime: async () => ({ getProvider: (id: string) => real.getProvider(id), hasConfiguredAuth: (id: string) => real.hasConfiguredAuth!(id), refresh }) as never,
    });
    real = h.runtime;
    const { flowId } = await signIn("oauth-key", "oauth");
    answer(flowId, "srv");
    await getFlow(flowId)?.settled;
    expect(getFlow(flowId)?.status).toBe("complete");
    expect(refresh).toHaveBeenCalledWith(expect.objectContaining({ allowNetwork: false, providers: ["oauth-key"] }));
    expect(JSON.parse(readAuthFile())["oauth-key"]).toMatchObject({ type: "oauth", access: "acc-tok" });
  });
});
