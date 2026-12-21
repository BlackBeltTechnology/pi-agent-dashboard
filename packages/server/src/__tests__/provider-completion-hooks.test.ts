/**
 * The credential write routes schedule / invalidate the provider completion test
 * (design D6, D7): sign-in completion, API-key save and removal, custom-endpoint
 * single / whole-map writes and delete. The completion-test module is REAL; its
 * `scheduleCompletionTest` is spied (passthrough) so "which targets were scheduled"
 * is observable, and its stream function is faked at the runtime boundary.
 *
 * Harness glue (Fastify app, `providers.json` under the per-file HOME, refused-port probes)
 * follows `provider-routes-single-provider.test.ts`; the OAuth flow fake follows
 * `provider-auth-routes.test.ts`.
 *
 * See change: add-provider-completion-test (test-plan E24, X11-X14).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OAuthRegistryEntry } from "../auth/pi-oauth-types.js";
import { abortAllFlows } from "../auth/provider-auth-adapter.js";
import { setPackageProviderIdsSource } from "../auth/provider-auth-registry.js";
import * as completion from "../model-proxy/completion-test.js";
import { InternalRegistry } from "../model-proxy/internal-registry.js";
import { setProbeLookupAll } from "../package/provider-probe.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";
import { clearProviderHealth } from "../routes/provider-health-cache.js";
import { registerProviderRoutes } from "../routes/provider-routes.js";
import { anthropicFlow, resetFakeFlows } from "./helpers/fake-oauth-flow.js";

const hoisted = vi.hoisted(() => ({ rows: [] as unknown[] }));

vi.mock("../model-proxy/completion-test.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../model-proxy/completion-test.js")>();
  return { ...actual, scheduleCompletionTest: vi.fn(actual.scheduleCompletionTest) };
});

// Status rows are scripted; credential storage is the real one under the per-file HOME.
vi.mock("../auth/provider-auth-storage.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../auth/provider-auth-storage.js")>()),
  getAuthStatus: async () => hoisted.rows,
  writeCredential: vi.fn(async () => {}),
}));

vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: vi.fn().mockResolvedValue(undefined),
  peekModelRegistry: vi.fn(() => null),
  getBuiltinProviderIds: async () => new Set(["openai", "anthropic"]),
}));

const AGENT_DIR = join(homedir(), ".pi", "agent");
const PROVIDERS_PATH = join(AGENT_DIR, "providers.json");
const AUTH_PATH = join(AGENT_DIR, "auth.json");
const REFUSED_BASE = "http://127.0.0.1:9/v1"; // refused instantly; never probed successfully

const model = (provider: string, id: string, api: string) => ({
  id,
  name: id,
  provider,
  api,
  baseUrl: `https://api.${provider}.example/v1`,
  reasoning: false,
  input: ["text"],
  cost: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000,
  maxTokens: 100,
});
const catalogue: Record<string, any[]> = {
  anthropic: [model("anthropic", "claude-haiku-4-5", "anthropic-messages")],
  openai: [model("openai", "gpt-4o-mini", "openai-responses")],
};

const oauthRow = (id: string): ProviderAuthStatus => ({ id, name: id, flowType: "auth_code", authenticated: true, configured: true, source: "stored" });
const keyRow = (id: string): ProviderAuthStatus => ({ id, name: id, flowType: "api_key", authenticated: true, configured: true, source: "stored", maskedKey: "sk-…" });
const setRows = (rows: ProviderAuthStatus[]): void => {
  hoisted.rows = rows;
};

let auth: Record<string, any>;
let providers: Record<string, any>;
let completionRows: ProviderAuthStatus[];
let rowsGate: Promise<void>;
let discovered: any[];
let registry: InternalRegistry;
let streamFn: ReturnType<typeof vi.fn>;
let backups: Record<string, string | null>;

const schedule = vi.mocked(completion.scheduleCompletionTest);
const scheduledTargets = (): string[] => schedule.mock.calls.flatMap(([targets]) => targets.map((t) => `${t.source}:${t.id}`)).sort();

function writeProviders(): void {
  mkdirSync(AGENT_DIR, { recursive: true });
  writeFileSync(PROVIDERS_PATH, JSON.stringify({ providers }, null, 2));
}
function snapshot(path: string): string | null {
  try {
    return readFileSync(path, "utf-8");
  } catch {
    return null;
  }
}
function restore(path: string, bytes: string | null): void {
  if (bytes === null) rmSync(path, { force: true });
  else writeFileSync(path, bytes);
}

async function build(oauthRegistry: OAuthRegistryEntry[] = []) {
  const app = Fastify({ logger: false });
  const piGateway = { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any;
  registerProviderAuthRoutes(app, { piGateway, browserGateway: {} as never, oauthRegistry, oauthReady: Promise.resolve() });
  registerProviderRoutes(app, { networkGuard: async () => {}, piGateway, port: 8000 });
  await app.ready();
  return app;
}

beforeEach(() => {
  mkdirSync(AGENT_DIR, { recursive: true });
  backups = { providers: snapshot(PROVIDERS_PATH), auth: snapshot(AUTH_PATH) };
  rmSync(AUTH_PATH, { force: true });
  auth = {};
  providers = {};
  completionRows = [];
  rowsGate = Promise.resolve();
  discovered = [];
  setRows([]);
  clearProviderHealth();
  resetFakeFlows();
  abortAllFlows();
  streamFn = vi.fn(() =>
    (async function* () {
      yield { type: "done", reason: "stop", message: { stopReason: "stop", content: [] } };
    })(),
  );
  registry = new InternalRegistry(
    { getProviders: () => Object.keys(catalogue).map((id) => ({ id })), getModels: (p?: string) => (p ? (catalogue[p] ?? []) : []) } as never,
    { getApiKeyAndHeaders: async () => ({ apiKey: "x", headers: {} }), getMissingOAuthProviders: () => [] } as never,
    {
      readProviders: () => providers,
      readModels: () => [],
      readAuth: () => ({
        ...auth,
        ...Object.fromEntries(Object.entries(providers).filter(([, e]) => e.apiKey).map(([n, e]) => [n, { type: "api_key", key: e.apiKey }])),
      }),
      discoverCustomProviders: async () => discovered,
    },
  );
  completion._resetCompletionForTests();
  completion._setCompletionDepsForTests({
    getRegistry: async () => registry,
    registryIdle: async () => {},
    getTestStreamFn: () => streamFn as never,
    getRows: () => rowsGate.then(() => completionRows),
    readProviders: () => providers,
    readAuth: () => auth,
    readBlocks: () => ({}),
    aliases: () => ({ expand: () => ({}), defaultRefs: () => [] }),
    resolveAuthKey: (id) => id,
    log: () => {},
  });
  schedule.mockClear();
  setProbeLookupAll(async () => [{ address: "93.184.216.34", family: 4 }]);
});

afterEach(() => {
  setProbeLookupAll(null);
  setPackageProviderIdsSource(undefined);
  completion._setCompletionDepsForTests(null);
  completion._resetCompletionForTests();
  abortAllFlows();
  restore(PROVIDERS_PATH, backups.providers);
  restore(AUTH_PATH, backups.auth);
  clearProviderHealth();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await wait(10);
  }
  throw new Error("waitFor: condition never became true");
}

describe("custom-endpoint writes", () => {
  it("E24: a custom save leaves another row's cached completion result in place", async () => {
    auth = { anthropic: { type: "oauth", access: "a", refresh: "r", expires: 1 } };
    completionRows = [oauthRow("anthropic")];
    setRows([oauthRow("anthropic")]);
    providers = { local: { baseUrl: REFUSED_BASE, apiKey: "sk-l", api: "openai-completions" } };
    writeProviders();
    expect(await completion.runCompletionTest({ source: "auth", id: "anthropic" })).toMatchObject({ ok: true });
    const app = await build();

    const patch = await app.inject({ method: "PATCH", url: "/api/providers/local", payload: { api: "openai-responses" } });
    const put = await app.inject({
      method: "PUT",
      url: "/api/providers",
      payload: { providers: { local: { baseUrl: REFUSED_BASE, apiKey: "***", api: "openai-completions" } } },
    });

    expect(patch.statusCode).toBe(200);
    expect(put.statusCode).toBe(200);
    const status = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json() as ProviderAuthStatus[];
    expect(status.find((r) => r.id === "anthropic")?.completion).toMatchObject({ ok: true, outcome: "ok" });
    await app.close();
  });

  it("a single PATCH schedules exactly that entry, independent of its detached probe", async () => {
    providers = { local: { baseUrl: REFUSED_BASE, apiKey: "sk-l", api: "openai-completions" }, other: { baseUrl: REFUSED_BASE, apiKey: "sk-o", api: "openai-completions" } };
    writeProviders();
    const app = await build();

    const res = await app.inject({ method: "PATCH", url: "/api/providers/local", payload: { apiKey: "sk-new" } });

    expect(res.statusCode).toBe(200);
    expect(scheduledTargets()).toEqual(["custom:local"]);
    await app.close();
  });

  it("X13: a whole-map save schedules the added and the changed entry only and prunes the removed one", async () => {
    providers = {
      a: { baseUrl: REFUSED_BASE, apiKey: "sk-a", api: "openai-completions" },
      b: { baseUrl: REFUSED_BASE, apiKey: "sk-b", api: "openai-completions" },
      d: { baseUrl: REFUSED_BASE, apiKey: "sk-d", api: "openai-completions" },
    };
    discovered = ["a", "b", "d"].map((p) => ({ id: "m1", provider: p, api: "openai-completions", baseUrl: REFUSED_BASE }));
    writeProviders();
    await registry.discover();
    expect(await completion.runCompletionTest({ source: "custom", id: "d" })).toMatchObject({ ok: true });
    expect(completion.getCompletion("custom", "d")).toBeDefined();
    schedule.mockClear();
    const app = await build();

    const res = await app.inject({
      method: "PUT",
      url: "/api/providers",
      payload: {
        providers: {
          a: { baseUrl: REFUSED_BASE, apiKey: "***", api: "openai-completions" }, // unchanged
          b: { baseUrl: "http://127.0.0.1:9/v2", apiKey: "***", api: "openai-completions" }, // changed
          c: { baseUrl: REFUSED_BASE, apiKey: "sk-c", api: "openai-completions" }, // new
        },
      },
    });

    expect(res.statusCode).toBe(200);
    expect(scheduledTargets()).toEqual(["custom:b", "custom:c"]);
    expect(completion.getCompletion("custom", "d")).toBeUndefined();
    await app.close();
  });

  it("deleting a custom entry drops its result", async () => {
    providers = { gone: { baseUrl: REFUSED_BASE, apiKey: "sk-g", api: "openai-completions" } };
    discovered = [{ id: "m1", provider: "gone", api: "openai-completions", baseUrl: REFUSED_BASE }];
    writeProviders();
    await registry.discover();
    await completion.runCompletionTest({ source: "custom", id: "gone" });
    expect(completion.getCompletion("custom", "gone")).toBeDefined();
    const app = await build();

    const res = await app.inject({ method: "DELETE", url: "/api/providers/gone" });

    expect(res.statusCode).toBe(200);
    expect(completion.getCompletion("custom", "gone")).toBeUndefined();
    await app.close();
  });
});

describe("API-key writes", () => {
  it("X12: the key PUT marks the row testing in its own response and schedules one test for it", async () => {
    setRows([keyRow("openai")]);
    completionRows = [keyRow("openai")];
    const app = await build();

    const res = await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai", key: "sk-new-key-123" } });

    expect(res.statusCode).toBe(200);
    expect(res.json().row.testing).toBe(true);
    expect(scheduledTargets()).toEqual(["auth:openai"]);
    await app.close();
  });

  it("an `<id>-api` row is scheduled under its own row id, not the provider's", async () => {
    setRows([keyRow("openai-api")]);
    const app = await build();
    await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai-api", key: "sk-new-key-123" } });
    expect(scheduledTargets()).toEqual(["auth:openai-api"]);
    await app.close();
  });

  it("X14: a package provider (no Connected row) schedules nothing", async () => {
    setPackageProviderIdsSource({ loaderOwned: () => new Set(["acme-pkg"]), all: () => new Set(["acme-pkg"]) });
    const app = await build();

    const res = await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "acme-pkg", key: "sk-pkg-key-123" } });

    expect(res.statusCode).toBe(200);
    expect(schedule).not.toHaveBeenCalled();
    await app.close();
  });

  it("removing a key (null) drops the row's result and its copies' results instead of testing", async () => {
    auth = { openai: { type: "api_key", key: "sk-openai" } };
    writeFileSync(AUTH_PATH, JSON.stringify(auth), { mode: 0o600 });
    completionRows = [keyRow("openai")];
    providers = { "openai-team": { baseUrl: "https://team.example/v1", apiKey: "sk-team", api: "openai-completions", copyOf: "openai" } };
    writeProviders();
    await completion.runCompletionTest({ source: "auth", id: "openai" });
    await completion.runCompletionTest({ source: "custom", id: "openai-team" });
    expect(completion.getCompletion("auth", "openai")).toBeDefined();
    expect(completion.getCompletion("custom", "openai-team")).toBeDefined();
    const app = await build();

    const res = await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai", key: null } });

    expect(res.statusCode).toBe(200);
    expect(schedule).not.toHaveBeenCalled();
    expect(completion.getCompletion("auth", "openai")).toBeUndefined();
    expect(completion.getCompletion("custom", "openai-team")).toBeUndefined();
    await app.close();
  });

  it("a key change drops the results of the provider's copies", async () => {
    providers = { "openai-team": { baseUrl: "https://team.example/v1", apiKey: "sk-team", api: "openai-completions", copyOf: "openai" } };
    writeProviders();
    completionRows = [keyRow("openai")];
    await completion.runCompletionTest({ source: "custom", id: "openai-team" });
    expect(completion.getCompletion("custom", "openai-team")).toBeDefined();
    setRows([keyRow("openai")]);
    const app = await build();

    await app.inject({ method: "PUT", url: "/api/provider-auth/api-key", payload: { provider: "openai", key: "sk-other-key-123" } });

    expect(completion.getCompletion("custom", "openai-team")).toBeUndefined();
    await app.close();
  });

  it("DELETE /api/provider-auth/:provider drops the row's result and its copies'", async () => {
    auth = { openai: { type: "api_key", key: "sk-openai" } };
    writeFileSync(AUTH_PATH, JSON.stringify(auth), { mode: 0o600 });
    completionRows = [keyRow("openai")];
    providers = { "openai-team": { baseUrl: "https://team.example/v1", apiKey: "sk-team", api: "openai-completions", copyOf: "openai" } };
    writeProviders();
    await completion.runCompletionTest({ source: "auth", id: "openai" });
    await completion.runCompletionTest({ source: "custom", id: "openai-team" });
    const app = await build();

    const res = await app.inject({ method: "DELETE", url: "/api/provider-auth/openai" });

    expect(res.statusCode).toBe(200);
    expect(completion.getCompletion("auth", "openai")).toBeUndefined();
    expect(completion.getCompletion("custom", "openai-team")).toBeUndefined();
    await app.close();
  });
});

describe("OAuth sign-in", () => {
  it("X11: the first status read after the flow completes shows the OAuth row testing; the Environment sibling is not scheduled", async () => {
    setRows([oauthRow("anthropic"), { ...keyRow("anthropic-api"), source: "environment", envVar: "ANTHROPIC_API_KEY" }]);
    completionRows = [oauthRow("anthropic")];
    let release!: () => void;
    rowsGate = new Promise<void>((r) => {
      release = r;
    }); // keeps the automatic test running, so `testing` stays observable
    const registryEntries: OAuthRegistryEntry[] = [
      { id: "anthropic", name: "Anthropic", flowType: "auth_code", auth: { name: "Anthropic", login: (i) => anthropicFlow().login(i) } },
    ];
    const app = await build(registryEntries);

    const started = (await app.inject({ method: "POST", url: "/api/provider-auth/start", payload: { provider: "anthropic" } })).json();
    await app.inject({ method: "POST", url: `/api/provider-auth/flow/${started.flowId}/input`, payload: { value: "the-code" } });
    let status = "";
    for (let i = 0; i < 200 && status !== "complete"; i++) {
      status = (await app.inject({ method: "GET", url: `/api/provider-auth/flow/${started.flowId}` })).json().status;
      if (status !== "complete") await wait(10);
    }
    expect(status).toBe("complete");

    const rows = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json() as ProviderAuthStatus[];
    expect(rows.find((r) => r.id === "anthropic")?.testing).toBe(true);
    expect(rows.find((r) => r.id === "anthropic-api")?.testing).toBeUndefined();
    expect(scheduledTargets()).toEqual(["auth:anthropic"]);

    release();
    await waitFor(() => !completion.isCompletionTesting("auth", "anthropic"));
    await app.close();
  });
});
