/**
 * Hybrid apply of `models.json` blocks on the server registry.
 * Tasks 1.3 / 1.4 / 1.8 – 1.12; test-plan #E05, #E07, #E08, #E09, #E10.
 *
 * Fake-runtime cases drive `InternalRegistry` directly; the E05 and parity cases
 * use the REAL pi `ModelRuntime` (the server's own) and a local HTTP server.
 *
 * See change: add-provider-advanced-settings (D4).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardCredentialStore } from "../../auth/dashboard-credential-store.js";
import { registerModelsIntrospectionRoute } from "../../routes/models-introspection-routes.js";
import { InternalAuthStorage } from "../internal-auth-storage.js";
import { InternalRegistry, type InternalRegistryDeps } from "../internal-registry.js";
import { disposeServerModelRuntime, getServerModelRuntime } from "../server-model-runtime.js";

const childProcess = vi.hoisted(() => ({ calls: 0 }));
vi.mock("node:child_process", async (orig) => {
  const real = await orig<typeof import("node:child_process")>();
  const wrap =
    <F extends (...a: any[]) => any>(f: F) =>
    (...a: Parameters<F>) => {
      childProcess.calls++;
      return f(...a);
    };
  return { ...real, spawn: wrap(real.spawn), spawnSync: wrap(real.spawnSync), exec: wrap(real.exec), execSync: wrap(real.execSync) };
});

const API_KEY = { type: "api_key", key: "sk-stored" };

function fakeRuntime(builtins: Record<string, any[]>) {
  const calls: Array<{ op: string; id: string; config?: any }> = [];
  const runtime = {
    getProviders: () => Object.keys(builtins).map((id) => ({ id })),
    getModels: (provider?: string) => (provider ? (builtins[provider] ?? []) : Object.values(builtins).flat()),
    registerProvider: (id: string, config: any) => void calls.push({ op: "register", id, config }),
    unregisterProvider: (id: string) => void calls.push({ op: "unregister", id }),
  };
  return { runtime, calls };
}

const openaiModel = (extra: object = {}) => ({
  id: "gpt-x", name: "gpt-x", provider: "openai", api: "openai-completions", baseUrl: "https://api.openai.com/v1",
  reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000, maxTokens: 100, ...extra,
});

function makeRegistry(state: { blocks: Record<string, ProviderBlock>; auth: Record<string, any>; env?: NodeJS.ProcessEnv }, builtins = { openai: [openaiModel()] } as Record<string, any[]>) {
  const fx = fakeRuntime(builtins);
  const deps: InternalRegistryDeps = {
    readProviders: () => ({}),
    readModels: () =>
      Object.entries(state.blocks).flatMap(([provider, b]) => (b.models ?? []).map((m) => ({ ...m, provider }) as any)),
    readAuth: () => state.auth,
    readBlocks: () => state.blocks,
    env: state.env ?? {},
  };
  return { ...fx, registry: new InternalRegistry(fx.runtime as any, {} as any, deps) };
}

describe("hybrid apply — fake runtime", () => {
  beforeEach(() => {
    childProcess.calls = 0;
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("registers built-in auth-side fields (env resolved, literal-escaped) and unregisters on removal", async () => {
    const state = {
      blocks: { openai: { baseUrl: "https://proxy/v1", headers: { "X-T": "$TEAM", "X-L": "a$$b" }, authHeader: true } } as Record<string, ProviderBlock>,
      auth: { openai: API_KEY },
      env: { TEAM: "t1" } as NodeJS.ProcessEnv,
    };
    const { registry, calls } = makeRegistry(state);
    await registry.refresh();
    const reg = calls.find((c) => c.op === "register" && c.id === "openai");
    expect(reg?.config).toEqual({ baseUrl: "https://proxy/v1", authHeader: true, headers: { "X-T": "t1", "X-L": "a$$b" } });
    expect(registry.getAll().find((m) => m.id === "gpt-x").baseUrl).toBe("https://proxy/v1");

    state.blocks = {};
    await registry.refresh();
    expect(calls.at(-1)).toEqual({ op: "unregister", id: "openai" });
    expect(registry.getAll().find((m) => m.id === "gpt-x").baseUrl).toBe("https://api.openai.com/v1");
  });

  it("E07: a !command apiKey is dropped, never run; the stored key is used", async () => {
    const { registry, calls } = makeRegistry({ blocks: { openai: { baseUrl: "https://p/v1", apiKey: "!op read x" } }, auth: { openai: API_KEY } });
    await registry.refresh();
    expect(JSON.stringify(calls)).not.toContain("op read");
    expect(calls.find((c) => c.op === "register")?.config).toEqual({ baseUrl: "https://p/v1" });
    expect(childProcess.calls).toBe(0);
    expect((await registry.getAvailable()).map((m) => m.id)).toEqual(["gpt-x"]);
  });

  it("E07: with no stored key the models carry exclusion reason command_value", async () => {
    const { registry } = makeRegistry({ blocks: { openai: { baseUrl: "https://p/v1", apiKey: "!op read x" } }, auth: {} });
    await registry.refresh();
    expect(await registry.getAvailable()).toEqual([]);
    expect(registry.getAllAnnotated().find((e) => e.model.id === "gpt-x")?.excludedReason).toBe("command_value");
  });

  it("a !command header excludes the provider's models with command_value even with a stored key", async () => {
    const { registry, calls } = makeRegistry({ blocks: { openai: { baseUrl: "https://p/v1", headers: { "X-C": "!id" } } }, auth: { openai: API_KEY } });
    await registry.refresh();
    expect(JSON.stringify(calls)).not.toContain("!id");
    expect(registry.getAllAnnotated().find((e) => e.model.id === "gpt-x")?.excludedReason).toBe("command_value");
  });

  it("a literal block apiKey counts as a credential; a stored key still wins", async () => {
    const { registry, calls } = makeRegistry({ blocks: { openai: { baseUrl: "https://p/v1", apiKey: "sk-block" } }, auth: {} });
    await registry.refresh();
    expect((await registry.getAvailable()).map((m) => m.id)).toEqual(["gpt-x"]);
    expect(calls.find((c) => c.op === "register")?.config.apiKey).toBe("sk-block");
    expect(registry.getBlockCreds()).toEqual({ openai: { type: "api_key", key: "sk-block" } });
  });

  it("E08: a failing block is skipped with an error naming it; a valid sibling applies", async () => {
    const { registry, calls } = makeRegistry({
      blocks: {
        openai: { baseUrl: "https://p/v1", models: [{ id: "m", contextWindow: "x" as never }] },
        "corp-llm": { baseUrl: "https://corp/v1", api: "openai-completions", apiKey: "k", models: [{ id: "c1" }] },
      },
      auth: {},
    });
    await registry.refresh();
    expect(registry.getBlockErrors().map((e) => e.provider)).toEqual(["openai"]);
    expect(registry.getBlockErrors()[0].message).toContain("contextWindow");
    expect(calls.filter((c) => c.id === "openai")).toEqual([]);
    const all = registry.getAll();
    expect(all.find((m) => m.provider === "openai" && m.id === "gpt-x").baseUrl).toBe("https://api.openai.com/v1");
    expect(all.some((m) => m.provider === "openai" && m.id === "m")).toBe(false);
    expect(all.find((m) => m.provider === "corp-llm" && m.id === "c1")).toMatchObject({ baseUrl: "https://corp/v1" });
    expect(calls.some((c) => c.op === "register" && c.id === "corp-llm")).toBe(true);
  });

  it("an only-api block is skipped with an error naming the provider", async () => {
    const { registry } = makeRegistry({ blocks: { openai: { api: "openai-completions" } }, auth: {} });
    await registry.refresh();
    expect(registry.getBlockErrors().map((e) => e.provider)).toEqual(["openai"]);
  });

  it("model-side: models[] replaces by id, overrides apply last, provider baseUrl wins over a built-in model's", async () => {
    const { registry } = makeRegistry({
      blocks: {
        openai: {
          baseUrl: "https://p/v1",
          models: [{ id: "gpt-x", contextWindow: 64000 }, { id: "added", baseUrl: "https://own/v1" }],
          modelOverrides: { "gpt-x": { maxTokens: 32768 } },
        },
      },
      auth: { openai: API_KEY },
    });
    await registry.refresh();
    const byId = new Map(registry.getAll().map((m) => [m.id, m]));
    expect(byId.get("gpt-x")).toMatchObject({ baseUrl: "https://p/v1", contextWindow: 64000, maxTokens: 32768 });
    expect(byId.get("added")).toMatchObject({ baseUrl: "https://own/v1" });
  });

  it("E9: a synthesized window carries contextWindowDefaulted; a configured one clears it", async () => {
    const state = {
      blocks: {
        // models[] entry without a window → synthesized 128000; one with a window is a fact.
        "corp-llm": {
          baseUrl: "https://corp/v1", api: "openai-completions", apiKey: "k",
          models: [{ id: "no-window" }, { id: "has-window", contextWindow: 64000 }],
        },
        // built-in model whose window an override supplies.
        openai: { modelOverrides: { "gpt-x": { contextWindow: 300000 } } },
      } as Record<string, ProviderBlock>,
      auth: {},
    };
    const { registry } = makeRegistry(state);
    // Discovery (injected) of a custom provider with no advertised window: the floor is marked by discovery.
    (registry as any).deps.discoverCustomProviders = async () => [
      { id: "disc", provider: "proxy", api: "anthropic-messages", baseUrl: "https://p/v1", contextWindow: 200000, contextWindowDefaulted: true, metadataSource: "fallback" },
      { id: "disc-adv", provider: "proxy", api: "anthropic-messages", baseUrl: "https://p/v1", contextWindow: 1000000, contextWindowDefaulted: false, metadataSource: "endpoint" },
    ];
    await registry.refresh();
    const byKey = new Map(registry.getAll().map((m) => [`${m.provider}/${m.id}`, m]));
    expect(byKey.get("corp-llm/no-window")).toMatchObject({ contextWindow: 128000, contextWindowDefaulted: true });
    expect(byKey.get("corp-llm/has-window")).toMatchObject({ contextWindow: 64000, contextWindowDefaulted: false });
    expect(byKey.get("openai/gpt-x")).toMatchObject({ contextWindow: 300000, contextWindowDefaulted: false });
    expect(byKey.get("proxy/disc")).toMatchObject({ contextWindow: 200000, contextWindowDefaulted: true });
    expect(byKey.get("proxy/disc-adv")).toMatchObject({ contextWindow: 1000000, contextWindowDefaulted: false });
  });

  it("E09: a Radius block keeps the built-in endpoint; GET /api/models holds no headers or apiKey", async () => {
    const { registry, calls } = makeRegistry({
      blocks: { openai: { baseUrl: "https://radius.example/v1", oauth: "radius", headers: { "X-Proxy-Token": "secret" }, apiKey: "sk-secret-block" } },
      auth: { openai: API_KEY },
    });
    await registry.refresh();
    expect(registry.getAll().find((m) => m.id === "gpt-x").baseUrl).toBe("https://api.openai.com/v1");
    expect(calls.find((c) => c.op === "register")?.config.baseUrl).toBeUndefined();

    const app = Fastify();
    registerModelsIntrospectionRoute(app, { getRegistry: async () => registry as any });
    const res = await app.inject({ method: "GET", url: "/api/models" });
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("X-Proxy-Token");
    expect(res.body).not.toContain("secret");
    await app.close();
  });
});

// ── real pi runtime ─────────────────────────────────────────────────────────

let tmp: string;
let http: Server | undefined;

function writeAuth(data: unknown): void {
  const dir = join(homedir(), ".pi", "agent");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "auth.json"), JSON.stringify(data));
}

async function realRegistry(blocks: () => Record<string, ProviderBlock>, env: NodeJS.ProcessEnv) {
  const { runtime } = await getServerModelRuntime();
  const storage = new InternalAuthStorage(runtime as any);
  const registry = new InternalRegistry(runtime as any, storage, {
    readProviders: () => ({}),
    readModels: () => [],
    readAuth: () => ({ openai: API_KEY }),
    readBlocks: blocks,
    env,
  });
  await registry.loadBlocks();
  return { runtime, registry };
}

async function captureServer(): Promise<{ url: string; seen: Array<{ url?: string; headers: IncomingHttpHeaders }> }> {
  const seen: Array<{ url?: string; headers: IncomingHttpHeaders }> = [];
  http = createServer((req, res) => {
    seen.push({ url: req.url, headers: req.headers });
    req.resume();
    res.writeHead(500, { "content-type": "application/json" }).end("{}");
  });
  await new Promise<void>((r) => http!.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(http!.address() as { port: number }).port}/v1`, seen };
}

async function drain(stream: AsyncIterable<unknown>): Promise<void> {
  try {
    for await (const _ of stream) {
      /* consume */
    }
  } catch {
    /* the capture server answers 500 */
  }
}

describe("hybrid apply — real pi runtime", () => {
  beforeEach(() => {
    tmp = mkdtempSync(join(tmpdir(), "block-registry-"));
    writeAuth({ openai: API_KEY });
    disposeServerModelRuntime();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    disposeServerModelRuntime();
    await new Promise<void>((r) => (http ? http.close(() => r()) : r()));
    http = undefined;
    rmSync(tmp, { recursive: true, force: true });
  });

  it("E05: block applies on the proxy path and the plugin path; removal restores the built-in", async () => {
    const cap = await captureServer();
    let blocks: Record<string, ProviderBlock> = {
      openai: { baseUrl: cap.url, headers: { "X-T": "$TEAM" }, authHeader: true },
    };
    const { runtime, registry } = await realRegistry(() => blocks, { TEAM: "t1" });
    await registry.refresh();
    const model = registry.getAll().find((m) => m.provider === "openai");
    expect(model.baseUrl).toBe(cap.url);
    const context = { messages: [{ role: "user", content: "hi", timestamp: 1 }] };

    // proxy path: headers from getApiKeyAndHeaders are handed to streamSimple
    const creds = await registry.getApiKeyAndHeaders(model);
    await drain((runtime as any).streamSimple(model, context, { headers: creds.headers }));
    // plugin path: `getStreamSimpleFn` forwards only headers/signal — none here
    await drain((runtime as any).streamSimple(model, context, {}));

    expect(cap.seen.length).toBeGreaterThanOrEqual(2);
    for (const req of cap.seen.slice(0, 2)) {
      expect(req.url).toContain("/v1");
      expect(req.headers["x-t"]).toBe("t1");
      expect(req.headers.authorization).toBe("Bearer sk-stored");
    }

    blocks = {};
    await registry.refresh();
    const restored = registry.getAll().find((m) => m.provider === "openai" && m.id === model.id);
    const bare = (runtime as any).getModels("openai").find((m: any) => m.id === model.id);
    expect(restored.baseUrl).toBe(bare.baseUrl);
    expect(restored.baseUrl).not.toBe(cap.url);
  });

  // ── parity with pi (tasks 1.4 / 1.12, #E10) ───────────────────────────────

  const FIXTURES: Record<string, Record<string, ProviderBlock>> = {
    "baseUrl + headers + authHeader": { openai: { baseUrl: "https://proxy.example/v1", headers: { "X-T": "$TEAM", "X-S": "static" }, authHeader: true } },
    "compat + modelOverrides": { openai: { compat: { supportsStore: false }, modelOverrides: { "gpt-5": { maxTokens: 32768, headers: { "X-M": "m1" } } } } },
    "models entries": {
      openai: {
        baseUrl: "https://proxy.example/v1",
        models: [{ id: "gpt-5", contextWindow: 64000, headers: { "X-E": "e1" } }, { id: "brand-new", api: "openai-completions", reasoning: true }],
      },
    },
  };

  for (const [name, blocks] of Object.entries(FIXTURES)) {
    it(`parity: ${name} — server model + auth headers equal pi's`, async () => {
      process.env.TEAM = "t1";
      const file = join(tmp, "models.json");
      writeFileSync(file, JSON.stringify({ providers: blocks }));

      const piMod = (await import("@earendil-works/pi-coding-agent")) as any;
      const piRuntime = await piMod.ModelRuntime.create({
        credentials: new DashboardCredentialStore(),
        modelsPath: file,
        refreshOnCreate: false,
        allowModelNetwork: false,
      });
      const { runtime, registry } = await realRegistry(() => blocks, process.env);
      await registry.refresh();

      const strip = (m: any) => {
        // `contextWindowDefaulted` is a dashboard-internal marker pi does not have.
        const { oauthCompatible: _o, headers: _h, contextWindowDefaulted: _d, ...rest } = m;
        return JSON.parse(JSON.stringify(rest));
      };
      const piModels: any[] = piRuntime.getModels("openai");
      const serverModels = registry.getAll().filter((m) => m.provider === "openai");
      expect(serverModels.map(strip)).toEqual(piModels.map(strip));

      for (const piModel of piModels.filter((m) => ["gpt-5", "brand-new"].includes(m.id))) {
        const serverModel = serverModels.find((m) => m.id === piModel.id);
        const piAuth = await piRuntime.getAuth(piModel);
        const serverAuth = await (runtime as any).getAuth(serverModel);
        expect(serverAuth.auth.baseUrl).toEqual(piAuth.auth.baseUrl);
        expect({ ...serverAuth.auth.headers, ...serverModel.headers }).toEqual({ ...piAuth.auth.headers });
        expect(serverAuth.auth.apiKey).toEqual(piAuth.auth.apiKey);
      }
    });
  }
});
