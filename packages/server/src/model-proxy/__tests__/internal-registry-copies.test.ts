/**
 * Copies of a built-in on the server registry: projection from the base's effective models,
 * shared / own key, command key, and request-shape parity with the base through the real pi runtime.
 * Tasks 3.3, 3.4, 3.14, 3.17; test-plan #E45, #E47.
 *
 * Run with an ephemeral HOME, as `npm test` does.
 *
 * See change: add-provider-advanced-settings (D7).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InternalAuthStorage } from "../internal-auth-storage.js";
import { type CustomProviderEntry, InternalRegistry, type InternalRegistryDeps } from "../internal-registry.js";
import { disposeServerModelRuntime, getServerModelRuntime } from "../server-model-runtime.js";

const KEY = { type: "api_key", key: "sk-stored" };

const openaiModel = {
  id: "gpt-x", name: "gpt-x", provider: "openai", api: "openai-completions", baseUrl: "https://api.openai.com/v1",
  reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000, maxTokens: 100, headers: { "X-Model": "dropped" },
};

function fakeRuntime() {
  const calls: Array<{ op: string; id: string; config?: any }> = [];
  const runtime = {
    getProviders: () => [{ id: "openai" }],
    getModels: (p?: string) => (p === "openai" || !p ? [openaiModel] : []),
    registerProvider: (id: string, config: any) => void calls.push({ op: "register", id, config }),
    unregisterProvider: (id: string) => void calls.push({ op: "unregister", id }),
  };
  return { runtime, calls };
}

interface State {
  providers: Record<string, CustomProviderEntry>;
  blocks: Record<string, ProviderBlock>;
  auth: Record<string, any>;
}

function makeRegistry(state: State) {
  const fx = fakeRuntime();
  const deps: InternalRegistryDeps = {
    readProviders: () => state.providers,
    readModels: () => [],
    readAuth: () => state.auth,
    readBlocks: () => state.blocks,
    env: {},
  };
  return { ...fx, registry: new InternalRegistry(fx.runtime as any, {} as any, deps) };
}

const COPY: CustomProviderEntry = { baseUrl: "", apiKey: "", copyOf: "openai", name: "team", block: { baseUrl: "https://team.example/v1", headers: { "X-Team": "t" } } };

describe("copy projection on the server registry (#E45)", () => {
  beforeEach(() => void vi.spyOn(console, "warn").mockImplementation(() => {}));
  afterEach(() => vi.restoreAllMocks());

  it("projects the copy from the base's models, without baseUrl/headers, base auth fields overlaid by the copy block; uses the base key", async () => {
    const state: State = {
      providers: { "openai-team": COPY },
      blocks: { openai: { baseUrl: "https://base.example/v1", headers: { "X-Org": "a" }, modelOverrides: { "gpt-x": { maxTokens: 32768 } } } },
      auth: { openai: KEY },
    };
    const { registry, calls } = makeRegistry(state);
    await registry.refresh();

    const copy = registry.getAll().find((m) => m.provider === "openai-team");
    expect(copy).toMatchObject({ id: "gpt-x", baseUrl: "https://team.example/v1", maxTokens: 32768 });
    expect(copy.headers).toBeUndefined();
    // the base keeps its own endpoint
    expect(registry.getAll().find((m) => m.provider === "openai").baseUrl).toBe("https://base.example/v1");

    const reg = calls.find((c) => c.op === "register" && c.id === "openai-team");
    expect(reg?.config).toMatchObject({ baseUrl: "https://team.example/v1", apiKey: "sk-stored", headers: { "X-Org": "a", "X-Team": "t" } });
    expect(JSON.stringify(reg?.config.models)).not.toContain("dropped");
    expect((await registry.getAvailable()).some((m) => m.provider === "openai-team")).toBe(true);
  });

  it("falls back to the base's effective baseUrl when the copy block has none", async () => {
    const { registry } = makeRegistry({
      providers: { "openai-team": { ...COPY, block: { headers: { "X-Team": "t" } } } },
      blocks: { openai: { baseUrl: "https://base.example/v1" } },
      auth: { openai: KEY },
    });
    await registry.refresh();
    expect(registry.getAll().find((m) => m.provider === "openai-team").baseUrl).toBe("https://base.example/v1");
  });

  it("an own key wins over the base key", async () => {
    const { registry, calls } = makeRegistry({
      providers: { "openai-team": { ...COPY, apiKey: "sk-own" } },
      blocks: {},
      auth: { openai: KEY, "openai-team": { type: "api_key", key: "sk-own" } },
    });
    await registry.refresh();
    expect(calls.find((c) => c.op === "register" && c.id === "openai-team")?.config.apiKey).toBe("sk-own");
  });

  it("a base key that is a command → models excluded with command_value, never run", async () => {
    const { registry, calls } = makeRegistry({
      providers: { "openai-team": COPY },
      blocks: {},
      auth: { openai: { type: "api_key", key: "!op read op://ai/openai" } },
    });
    await registry.refresh();
    expect((await registry.getAvailable()).some((m) => m.provider === "openai-team")).toBe(false);
    expect(registry.getAllAnnotated().find((e) => e.model.provider === "openai-team")?.excludedReason).toBe("command_value");
    expect(calls.some((c) => c.op === "register" && c.id === "openai-team")).toBe(false);
  });

  it("a base block apiKey that is a command is the same", async () => {
    const { registry } = makeRegistry({ providers: { "openai-team": COPY }, blocks: { openai: { baseUrl: "https://b/v1", apiKey: "!op read x" } }, auth: {} });
    await registry.refresh();
    expect(registry.getAllAnnotated().find((e) => e.model.provider === "openai-team")?.excludedReason).toBe("command_value");
  });

  it("base removed → models leave the available list (no credential)", async () => {
    const state: State = { providers: { "openai-team": COPY }, blocks: {}, auth: { openai: KEY } };
    const { registry } = makeRegistry(state);
    await registry.refresh();
    expect((await registry.getAvailable()).some((m) => m.provider === "openai-team")).toBe(true);
    state.auth = {};
    await registry.refresh();
    expect((await registry.getAvailable()).some((m) => m.provider === "openai-team")).toBe(false);
    expect(registry.getAllAnnotated().find((e) => e.model.provider === "openai-team")?.excludedReason).toBe("no-credential");
  });

  it("a copy whose id a built-in uses, or of a non-built-in, is not projected", async () => {
    const { registry } = makeRegistry({
      providers: { openai: { ...COPY }, "x-y": { ...COPY, copyOf: "nosuch" } },
      blocks: {},
      auth: { openai: KEY },
    });
    await registry.refresh();
    expect(registry.getAll().filter((m) => m.provider !== "openai")).toEqual([]);
  });

  it("discovery skips copies: no models request", async () => {
    const { discoverProviderModels } = await import("../custom-provider-discovery.js");
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    expect(await discoverProviderModels("openai-team", { ...COPY, baseUrl: "https://team.example/v1", apiKey: "sk" })).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

// ── real pi runtime: copy vs base request shape (#E47) ────────────────────────

interface Seen {
  url?: string;
  headers: IncomingHttpHeaders;
  body: string;
}
const servers: Server[] = [];

async function capture(): Promise<{ url: string; seen: Seen[] }> {
  const seen: Seen[] = [];
  const srv = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      seen.push({ url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf-8") });
      res.writeHead(500, { "content-type": "application/json" }).end("{}");
    });
  });
  servers.push(srv);
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${(srv.address() as { port: number }).port}/v1`, seen };
}

async function drain(stream: AsyncIterable<unknown>): Promise<void> {
  try {
    for await (const _ of stream) {
      /* consume */
    }
  } catch {
    /* capture server answers 500 */
  }
}

describe("copy versus base request shape — real pi runtime (#E47)", () => {
  beforeEach(() => {
    const dir = join(homedir(), ".pi", "agent");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "auth.json"), JSON.stringify({ openai: KEY }));
    disposeServerModelRuntime();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    disposeServerModelRuntime();
    await Promise.all(servers.splice(0).map((s) => new Promise<void>((r) => s.close(() => r()))));
  });

  it("same prompt → same body and headers (base override and base header included), different baseUrl", async () => {
    const baseCap = await capture();
    const copyCap = await capture();
    const { runtime } = await getServerModelRuntime();
    const modelId = (runtime as any).getModels("openai")[0].id as string;
    const blocks: Record<string, ProviderBlock> = {
      openai: { baseUrl: baseCap.url, headers: { "X-Base": "b" }, modelOverrides: { [modelId]: { maxTokens: 32768 } } },
    };
    const providers: Record<string, CustomProviderEntry> = {
      "openai-team": { baseUrl: "", apiKey: "", copyOf: "openai", name: "team", block: { baseUrl: copyCap.url } },
    };
    // Same wiring as registry-singleton: the registry's shared copy creds feed the auth storage.
    let registry: InternalRegistry;
    const storage = new InternalAuthStorage(runtime as any, () => ({ ...(registry?.getSharedCopyCreds() ?? {}) }));
    registry = new InternalRegistry(runtime as any, storage, {
      readProviders: () => providers,
      readModels: () => [],
      readAuth: () => ({ openai: KEY }),
      readBlocks: () => blocks,
      env: {},
    });
    await registry.loadBlocks();
    await registry.refresh();

    const context = { messages: [{ role: "user", content: "hi", timestamp: 1 }] };
    for (const provider of ["openai", "openai-team"]) {
      const model = registry.getAll().find((m) => m.provider === provider && m.id === modelId);
      expect(model.maxTokens).toBe(32768);
      const creds = await registry.getApiKeyAndHeaders(model);
      await drain((runtime as any).streamSimple(model, context, { headers: creds.headers }));
    }

    expect(baseCap.seen.length).toBeGreaterThan(0);
    expect(copyCap.seen.length).toBeGreaterThan(0);
    const a = baseCap.seen[0];
    const b = copyCap.seen[0];
    expect(a.url).toBe(b.url); // same path under each baseUrl
    expect(JSON.parse(b.body)).toEqual(JSON.parse(a.body));
    expect(b.headers["x-base"]).toBe("b");
    expect(b.headers.authorization).toBe(a.headers.authorization);
    expect(b.headers.host).not.toBe(a.headers.host); // different endpoint
  });
});
