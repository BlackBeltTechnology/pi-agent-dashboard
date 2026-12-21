/**
 * `POST /api/provider-auth/test`, `GET /api/provider-auth/test-models`, and the additive
 * `completion` / `testing` fields of `GET /api/provider-auth/status` + `GET /api/providers`.
 *
 * Seam: the real routes (Fastify `inject`) over the real `completion-test` module and a real
 * `InternalRegistry`; only the stream function is faked, at the runtime boundary. Harness glue
 * (Fastify app over `registerProviderAuthRoutes`, per-file HOME) follows `provider-auth-routes.test.ts`
 * and `provider-routes-single-kit.ts`.
 *
 * See change: add-provider-completion-test (test-plan E10, E22, E23, E26, X15).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderAuthStatus } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createNetworkGuard } from "../auth/localhost-guard.js";
import { _resetCompletionForTests, _setCompletionDepsForTests } from "../model-proxy/completion-test.js";
import { InternalRegistry } from "../model-proxy/internal-registry.js";
import { setProbeLookupAll } from "../package/provider-probe.js";
import { registerProviderAuthRoutes } from "../routes/provider-auth-routes.js";
import { registerProviderRoutes } from "../routes/provider-routes.js";

const rowsRef = vi.hoisted(() => ({ rows: [] as unknown[] }));

// The status route reads the real catalogue + auth.json; the rows under test are scripted instead.
vi.mock("../auth/provider-auth-storage.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../auth/provider-auth-storage.js")>()),
  getAuthStatus: async () => rowsRef.rows,
}));

vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: () => Promise.resolve(),
  peekModelRegistry: () => null,
  getBuiltinProviderIds: async () => new Set(["openai", "anthropic", "google"]),
}));

const PROVIDERS_PATH = join(homedir(), ".pi", "agent", "providers.json");
const model = (provider: string, id: string, cost: number, api = "openai-responses") => ({
  id,
  name: id,
  provider,
  api,
  baseUrl: `https://api.${provider}.example/v1`,
  reasoning: false,
  input: ["text"],
  cost: { input: cost, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000,
  maxTokens: 100,
});
const catalogue: Record<string, any[]> = {
  openai: [model("openai", "gpt-5", 3), model("openai", "gpt-4o-mini", 1)],
  anthropic: [model("anthropic", "claude-opus-4-1", 9, "anthropic-messages")],
  google: [model("google", "gemini-flash", 1, "google-generative-ai")],
};

const keyRow = (id: string): ProviderAuthStatus => ({
  id,
  name: id,
  flowType: "api_key",
  authenticated: true,
  configured: true,
  source: "stored",
  maskedKey: "sk-…",
});

let auth: Record<string, any>;
let providers: Record<string, any>;
let rows: ProviderAuthStatus[];
let discovered: any[];
let registry: InternalRegistry;
let streamFn: ReturnType<typeof vi.fn>;
let backup: string | null = null;
const setRows = (next: ProviderAuthStatus[]): void => {
  rows = next;
  rowsRef.rows = next;
};
const servers: Server[] = [];

function writeProviders(): void {
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
  writeFileSync(PROVIDERS_PATH, JSON.stringify({ providers }, null, 2));
}

async function build(networkGuard?: ReturnType<typeof createNetworkGuard>) {
  const app = Fastify({ logger: false });
  const piGateway = { broadcast: vi.fn(), sendToSession: vi.fn(), getConnectedSessionIds: () => [] } as any;
  registerProviderAuthRoutes(app, {
    piGateway,
    browserGateway: {} as never,
    oauthRegistry: [],
    oauthReady: Promise.resolve(),
    ...(networkGuard ? { networkGuard } : {}),
  });
  registerProviderRoutes(app, { networkGuard: networkGuard ?? (async () => {}), piGateway });
  await app.ready();
  return app;
}

beforeEach(() => {
  auth = {};
  providers = {};
  setRows([]);
  discovered = [];
  try {
    backup = readFileSync(PROVIDERS_PATH, "utf-8");
  } catch {
    backup = null;
  }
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
  _resetCompletionForTests();
  _setCompletionDepsForTests({
    getRegistry: async () => registry,
    registryIdle: async () => {},
    getTestStreamFn: () => streamFn as never,
    getRows: async () => rows,
    readProviders: () => providers,
    readAuth: () => auth,
    readBlocks: () => ({}),
    aliases: () => ({ expand: () => ({}), defaultRefs: () => [] }),
    resolveAuthKey: (id) => id,
    log: () => {},
  });
  setProbeLookupAll(async () => [{ address: "93.184.216.34", family: 4 }]);
});

afterEach(async () => {
  setProbeLookupAll(null);
  _setCompletionDepsForTests(null);
  _resetCompletionForTests();
  try {
    if (backup !== null) writeFileSync(PROVIDERS_PATH, backup);
    else rmSync(PROVIDERS_PATH, { force: true });
  } catch {}
  await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => { s.closeAllConnections(); s.close(() => r()); })));
});

describe("POST /api/provider-auth/test", () => {
  it("answers the test result for a connected row", async () => {
    auth = { openai: { type: "api_key", key: "sk-openai" } };
    setRows([keyRow("openai")]);
    const app = await build();

    const res = await app.inject({ method: "POST", url: "/api/provider-auth/test", payload: { source: "auth", id: "openai" } });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, outcome: "ok", provider: "openai", model: "gpt-4o-mini" });
    await app.close();
  });

  it("E10: a model the row cannot use is a 400 with no stream call", async () => {
    auth = { openai: { type: "api_key", key: "sk-openai" } };
    setRows([keyRow("openai")]);
    const app = await build();

    const res = await app.inject({
      method: "POST",
      url: "/api/provider-auth/test",
      payload: { source: "auth", id: "openai", model: "claude-opus-4-1" },
    });

    expect(res.statusCode).toBe(400);
    expect(streamFn).not.toHaveBeenCalled();
    await app.close();
  });

  it("a malformed body is a 400; a row that is not connected is a 404", async () => {
    const app = await build();
    for (const payload of [{}, { source: "x", id: "a" }, { source: "auth" }, { source: "auth", id: "a", model: 3 }]) {
      expect((await app.inject({ method: "POST", url: "/api/provider-auth/test", payload })).statusCode).toBe(400);
    }
    expect((await app.inject({ method: "POST", url: "/api/provider-auth/test", payload: { source: "auth", id: "ghost" } })).statusCode).toBe(404);
    expect(streamFn).not.toHaveBeenCalled();
    await app.close();
  });

  it("E26: a custom entry with an empty key is a 404, and a baseUrl in the body is never contacted", async () => {
    let attackerHits = 0;
    const attacker = createServer((_req, res) => {
      attackerHits += 1;
      res.writeHead(200).end("{}");
    });
    await new Promise<void>((r) => attacker.listen(0, "127.0.0.1", r));
    servers.push(attacker);
    const attackerUrl = `http://127.0.0.1:${(attacker.address() as AddressInfo).port}`;
    providers = { keyless: { baseUrl: "https://k.example/v1", apiKey: "", api: "openai-completions" } };
    writeProviders();
    const app = await build();

    const res = await app.inject({
      method: "POST",
      url: "/api/provider-auth/test",
      payload: { source: "custom", id: "keyless", baseUrl: attackerUrl, apiKey: "x", headers: { "X-A": "b" } },
    });

    expect(res.statusCode).toBe(404);
    expect(attackerHits).toBe(0);
    expect(streamFn).not.toHaveBeenCalled();

    // A usable entry with the same hostile body: the call goes to the SAVED endpoint only.
    providers = { good: { baseUrl: "https://good.example/v1", apiKey: "sk-good", api: "openai-completions" } };
    discovered = [{ id: "m1", provider: "good", api: "openai-completions", baseUrl: "https://good.example/v1" }];
    writeProviders();
    await registry.discover();
    await app.inject({
      method: "POST",
      url: "/api/provider-auth/test",
      payload: { source: "custom", id: "good", baseUrl: attackerUrl, apiKey: "x" },
    });
    expect(streamFn).toHaveBeenCalledTimes(1);
    expect(streamFn.mock.calls[0][0].baseUrl).toBe("https://good.example/v1");
    expect(attackerHits).toBe(0);
    await app.close();
  });

  it("X15: a non-loopback, unauthenticated origin is rejected by the guard before any call", async () => {
    auth = { openai: { type: "api_key", key: "sk-openai" } };
    setRows([keyRow("openai")]);
    const app = await build(createNetworkGuard([]));

    const post = await app.inject({
      method: "POST",
      url: "/api/provider-auth/test",
      payload: { source: "auth", id: "openai" },
      remoteAddress: "203.0.113.9",
    });
    const get = await app.inject({ method: "GET", url: "/api/provider-auth/test-models?source=auth&id=openai", remoteAddress: "203.0.113.9" });

    expect(post.statusCode).toBe(403);
    expect(get.statusCode).toBe(403);
    expect(streamFn).not.toHaveBeenCalled();

    const local = await app.inject({ method: "POST", url: "/api/provider-auth/test", payload: { source: "auth", id: "openai" }, remoteAddress: "127.0.0.1" });
    expect(local.statusCode).toBe(200);
    await app.close();
  });
});

describe("GET /api/provider-auth/test-models", () => {
  it("E22: the automatic pick with why and the usable models; nothing for an ambient row", async () => {
    providers = { "local-llm": { baseUrl: "https://l.example/v1", apiKey: "sk-l", api: "openai-completions" } };
    discovered = ["llama3.2:3b", "qwen2.5-coder:7b", "mistral:7b"].map((id) => ({
      id,
      provider: "local-llm",
      api: "openai-completions",
      baseUrl: "https://l.example/v1",
    }));
    writeProviders();
    await registry.discover();
    setRows([{ id: "google", name: "google", flowType: "api_key", authenticated: true, configured: true, source: "environment", ambient: true }]);
    const app = await build();

    const picker = await app.inject({ method: "GET", url: "/api/provider-auth/test-models?source=custom&id=local-llm" });
    expect(picker.statusCode).toBe(200);
    expect(picker.json().auto).toMatchObject({ model: "llama3.2:3b" });
    expect(typeof picker.json().auto.why).toBe("string");
    expect(picker.json().models).toEqual(["llama3.2:3b", "qwen2.5-coder:7b", "mistral:7b"]);

    const ambient = await app.inject({ method: "GET", url: "/api/provider-auth/test-models?source=auth&id=google" });
    expect(ambient.json()).toEqual({ auto: null, models: [] });

    expect((await app.inject({ method: "GET", url: "/api/provider-auth/test-models?source=auth" })).statusCode).toBe(400);
    expect((await app.inject({ method: "GET", url: "/api/provider-auth/test-models?source=auth&id=ghost" })).statusCode).toBe(404);
    await app.close();
  });
});

describe("additive status fields", () => {
  it("E23: tested rows carry completion; /api/providers gains completion/testing maps; probe health is untouched", async () => {
    auth = { openai: { type: "api_key", key: "sk-openai" } };
    setRows([keyRow("openai"), keyRow("other")]);
    providers = { local: { baseUrl: "https://l.example/v1", apiKey: "sk-l", api: "openai-completions" } };
    discovered = [{ id: "m1", provider: "local", api: "openai-completions", baseUrl: "https://l.example/v1" }];
    writeProviders();
    await registry.discover();
    const app = await build();

    const before = (await app.inject({ method: "GET", url: "/api/providers" })).json();
    expect(before.health).toEqual({});
    expect(before.completion).toEqual({});
    expect(before.testing).toEqual({});

    await app.inject({ method: "POST", url: "/api/provider-auth/test", payload: { source: "auth", id: "openai" } });
    await app.inject({ method: "POST", url: "/api/provider-auth/test", payload: { source: "custom", id: "local" } });

    const status = (await app.inject({ method: "GET", url: "/api/provider-auth/status" })).json() as ProviderAuthStatus[];
    const openai = status.find((r) => r.id === "openai");
    expect(openai?.completion).toMatchObject({ ok: true, outcome: "ok", model: "gpt-4o-mini" });
    expect(status.find((r) => r.id === "other")?.completion).toBeUndefined();

    const after = (await app.inject({ method: "GET", url: "/api/providers" })).json();
    expect(after.completion.local).toMatchObject({ ok: true, outcome: "ok", model: "m1" });
    expect(after.testing).toEqual({});
    expect(JSON.stringify(after.health)).toBe(JSON.stringify(before.health));
    expect(after.success).toBe(true);
    expect(Object.keys(after).sort()).toEqual(["completion", "health", "providers", "success", "testing"]);
    await app.close();
  });
});
