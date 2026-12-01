/**
 * Bridge registration of providers.json `block` / `copyOf` entries.
 * See change: add-provider-advanced-settings (tasks 3.2, 3.11, 3.12; test-plan E41, E43).
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refreshAfterCredentialsReload } from "../model-refresh.js";

async function importFresh() {
  vi.resetModules();
  return (await import("../provider-register.js")) as typeof import("../provider-register.js");
}

const GLOBAL_URL = "https://aiplatform.googleapis.com/v1/projects/p/locations/global";
const US_URL = "https://us-central1-aiplatform.googleapis.com/v1/projects/p/locations/us-central1";

function makePi() {
  const handlers = new Map<string, (e: any, c: any) => any>();
  const registerProvider = vi.fn();
  const unregisterProvider = vi.fn();
  const pi = {
    registerProvider,
    unregisterProvider,
    events: { on: vi.fn(), emit: vi.fn() },
    on: vi.fn((ev: string, h: any) => { handlers.set(ev, h); }),
  } as any;
  return { pi, handlers, registerProvider, unregisterProvider };
}

function makeRegistry(state: { key?: string; extraModels?: any[] }) {
  return {
    authStorage: { reload: vi.fn(), getOAuthProviders: () => [] },
    find: vi.fn(() => null),
    getAll: vi.fn(() => [
      {
        provider: "google-vertex", id: "m", name: "M", api: "google-vertex", baseUrl: US_URL,
        headers: { "X-Base-Model": "z" }, reasoning: false, input: ["text"],
        cost: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0 }, contextWindow: 1000, maxTokens: 100,
      },
      ...(state.extraModels ?? []),
    ]),
    getProviderDisplayName: (id: string) => (id === "google-vertex" ? "Google Vertex AI" : id),
    getApiKeyForProvider: vi.fn(async () => state.key),
    refresh: vi.fn(async () => ({ aborted: false, errors: new Map() })),
  };
}

describe("providers.json block / copyOf registration", () => {
  let tmpHome: string;
  let agentDir: string;
  const originalHome = process.env.HOME;
  const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
  const originalFetch = globalThis.fetch;

  const writeProviders = (providers: Record<string, any>) =>
    writeFileSync(join(agentDir, "providers.json"), JSON.stringify({ providers }), "utf-8");
  const writeModels = (providers: Record<string, any>) =>
    writeFileSync(join(agentDir, "models.json"), JSON.stringify({ providers }), "utf-8");

  beforeEach(() => {
    tmpHome = mkdtempSync(join(tmpdir(), "provider-copies-"));
    process.env.HOME = tmpHome;
    delete process.env.PI_CODING_AGENT_DIR;
    agentDir = join(tmpHome, ".pi", "agent");
    mkdirSync(agentDir, { recursive: true });
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ data: [{ id: "m1" }] }), { status: 200 }),
    ) as any;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    process.env.HOME = originalHome;
    if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
    rmSync(tmpHome, { recursive: true, force: true });
  });

  async function boot(registry: any) {
    const mod = await importFresh();
    const ctx = makePi();
    mod.activate(ctx.pi, []);
    await ctx.handlers.get("session_start")!({}, { modelRegistry: registry, ui: { notify: vi.fn() } });
    return { mod, ...ctx };
  }

  // E41
  it("re-registers on a changed block / rotated base key / changed base block, and only then", async () => {
    const state = { key: "key-1" };
    const registry = makeRegistry(state);
    const { mod, pi, registerProvider, unregisterProvider } = await boot(registry);

    writeProviders({
      proxy: { baseUrl: "https://api.example.com/v1", apiKey: "k", api: "openai-completions", block: { headers: { "X-A": "1" } } },
      "google-vertex-global": { copyOf: "google-vertex", baseUrl: "", apiKey: "", block: { baseUrl: GLOBAL_URL } },
    });
    writeModels({ "google-vertex": { headers: { "X-B": "b" } } });

    const names = () => registerProvider.mock.calls.map((c) => c[0]);
    const step = async () => {
      registerProvider.mockClear();
      unregisterProvider.mockClear();
      const diff = await mod.reloadProviders(pi);
      await refreshAfterCredentialsReload(registry, diff);
      return diff;
    };

    await step();
    expect(names().sort()).toEqual(["google-vertex-global", "proxy"]);

    // 1. only proxy.block.headers changes
    writeProviders({
      proxy: { baseUrl: "https://api.example.com/v1", apiKey: "k", api: "openai-completions", block: { headers: { "X-A": "2" } } },
      "google-vertex-global": { copyOf: "google-vertex", baseUrl: "", apiKey: "", block: { baseUrl: GLOBAL_URL } },
    });
    registry.refresh.mockClear();
    await step();
    expect(names()).toEqual(["proxy"]);
    expect(registerProvider.mock.invocationCallOrder[0]).toBeLessThan(registry.refresh.mock.invocationCallOrder[0]);
    expect(registerProvider.mock.calls[0][1].headers).toEqual({ "X-A": "2" });

    // 2. nothing changed
    await step();
    expect(registerProvider).not.toHaveBeenCalled();
    expect(unregisterProvider).not.toHaveBeenCalled();

    // 3. base key rotates
    state.key = "key-2";
    await step();
    expect(names()).toEqual(["google-vertex-global"]);

    // 4. base models.json block headers change
    writeModels({ "google-vertex": { headers: { "X-B": "changed" } } });
    await step();
    expect(names()).toEqual(["google-vertex-global"]);
    expect(registerProvider.mock.calls[0][1].headers["X-B"]).toBe("changed");
  });

  // E43
  it("registers a copy from its base: copy baseUrl, base headers, base overrides, stripped models, name", async () => {
    const registry = makeRegistry({ key: "base-key" });
    const { mod, pi, registerProvider } = await boot(registry);
    writeModels({
      "google-vertex": {
        baseUrl: US_URL,
        headers: { "X-B": "b" },
        modelOverrides: { m: { reasoning: true } },
      },
    });
    writeProviders({
      "google-vertex-global": { copyOf: "google-vertex", baseUrl: "", apiKey: "", block: { baseUrl: GLOBAL_URL } },
    });

    await mod.reloadProviders(pi);

    expect(fetch).not.toHaveBeenCalled(); // copies skip discovery
    expect(registerProvider).toHaveBeenCalledTimes(1);
    const [name, config] = registerProvider.mock.calls[0];
    expect(name).toBe("google-vertex-global");
    expect(config.baseUrl).toBe(GLOBAL_URL);
    expect(config.headers).toEqual({ "X-B": "b" });
    expect(config.name).toBe("Google Vertex AI · global");
    expect(config.apiKey).toBe("base-key");
    expect(config.api).toBe("google-vertex");
    expect(config.models).toHaveLength(1);
    const model = config.models[0];
    expect(model.id).toBe("m");
    expect(model.reasoning).toBe(true);
    expect(model).not.toHaveProperty("baseUrl");
    expect(model).not.toHaveProperty("headers");
    expect(model).not.toHaveProperty("provider");
  });

  it("a copy's own apiKey wins over the base key; an unresolvable shared key registers nothing", async () => {
    const state: { key?: string } = {};
    const registry = makeRegistry(state);
    const { mod, pi, registerProvider } = await boot(registry);
    writeProviders({
      a: { copyOf: "google-vertex", baseUrl: "", apiKey: "$MY_VAR", block: { baseUrl: GLOBAL_URL } },
      b: { copyOf: "google-vertex", baseUrl: "", apiKey: "", block: { baseUrl: GLOBAL_URL } },
    });
    await mod.reloadProviders(pi);
    expect(registerProvider.mock.calls.map((c) => c[0])).toEqual(["a"]);
    expect(registerProvider.mock.calls[0][1].apiKey).toBe("$MY_VAR");
    expect(mod.getCopyRowStates().get("b")).toEqual({ copyOf: "google-vertex", warning: "needs_key" });
  });

  it("a copy id equal to a pi built-in is not registered and carries a name_taken warning", async () => {
    const registry = makeRegistry({ key: "k", extraModels: [{ provider: "openai-team", id: "x" }] });
    const { mod, pi, registerProvider } = await boot(registry);
    writeProviders({
      "openai-team": { copyOf: "google-vertex", baseUrl: "", apiKey: "", block: { baseUrl: GLOBAL_URL } },
    });
    await mod.reloadProviders(pi);
    expect(registerProvider).not.toHaveBeenCalled();
    expect(mod.getCopyRowStates().get("openai-team")).toEqual({ copyOf: "google-vertex", warning: "name_taken" });
    const cat = mod._buildProviderCatalogue(registry, {}, new Set(), mod.getCopyRowStates());
    expect(cat.find((c) => c.id === "openai-team")).toMatchObject({ copyOf: "google-vertex", rowWarning: "name_taken" });
  });

  it("custom endpoint: block headers/authHeader and merged compat/modelOverrides/models[]", async () => {
    const registry = makeRegistry({});
    const { mod, pi, registerProvider } = await boot(registry);
    writeProviders({
      proxy: {
        baseUrl: "https://api.example.com/v1",
        apiKey: "k",
        api: "openai-completions",
        block: {
          headers: { "X-A": "1" },
          authHeader: true,
          compat: { supportsStore: false },
          modelOverrides: { m1: { maxTokens: 777 } },
          models: [{ id: "extra", name: "Extra", contextWindow: 5000 }],
        },
      },
    });
    await mod.reloadProviders(pi);
    const config = registerProvider.mock.calls.find((c) => c[0] === "proxy")![1];
    expect(config.headers).toEqual({ "X-A": "1" });
    expect(config.authHeader).toBe(true);
    const m1 = config.models.find((m: any) => m.id === "m1");
    expect(m1.maxTokens).toBe(777);
    expect(m1.compat).toMatchObject({ supportsStore: false });
    const extra = config.models.find((m: any) => m.id === "extra");
    expect(extra).toMatchObject({ name: "Extra", contextWindow: 5000 });
    expect(typeof extra.maxTokens).toBe("number");
  });
});
