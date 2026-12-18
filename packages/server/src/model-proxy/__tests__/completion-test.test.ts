/**
 * Provider completion test module (`runCompletionTest` / `scheduleCompletionTest`): target resolution,
 * the egress allowlist, stage 0, model pick, flight / queue / limits, supersede, cache, scrubbing.
 *
 * Seam: the module over a REAL `InternalRegistry` (fake runtime catalogue) with the stream function faked
 * at the runtime boundary. Harness glue (fake upstream servers, log capture, fake timers) follows
 * `__tests__/vertex-key-check.test.ts`; rows are injected as the status route would produce them.
 *
 * See change: add-provider-completion-test (test-plan E1-E21, X1-X7, X9).
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { ProviderAuthStatus, ProviderTestResponse } from "@blackbelt-technology/pi-dashboard-shared/rest-api.js";
import { createAliasProviderRegistry } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMapServerAliasProvider, fixtureRoleMap, loadAliasFixture } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { vetProbeTarget } from "../../package/provider-probe.js";
import * as ct from "../completion-test.js";
import { InternalRegistry } from "../internal-registry.js";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const model = (provider: string, id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: id,
  provider,
  api: "openai-completions",
  baseUrl: `https://api.${provider}.example/v1`,
  reasoning: false,
  input: ["text"],
  cost: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 100_000,
  maxTokens: 4096,
  ...extra,
});
const cost = (n: number) => ({ cost: { input: n, output: 0, cacheRead: 0, cacheWrite: 0 } });

const catalogue: Record<string, any[]> = {
  anthropic: [
    model("anthropic", "claude-opus-4-1", { api: "anthropic-messages", ...cost(1) }),
    model("anthropic", "claude-haiku-4-5", { api: "anthropic-messages", ...cost(5) }),
  ],
  openai: [
    model("openai", "gpt-5", { api: "openai-responses", ...cost(3) }),
    model("openai", "gpt-4o-mini", { api: "openai-responses", ...cost(1) }),
    model("openai", "gpt-4.1", { api: "openai-responses", ...cost(2) }),
  ],
  google: [model("google", "gemini-flash", { api: "google-generative-ai" })],
  "amazon-bedrock": [model("amazon-bedrock", "claude-bedrock", { api: "bedrock-converse-stream" })],
  azure: [model("azure", "gpt-azure", { api: "azure-openai-responses" })],
  "openai-codex": [model("openai-codex", "gpt-5-codex", { api: "openai-codex-responses", baseUrl: "https://chatgpt.com/backend-api" })],
  vertex: [model("vertex", "gemini-vertex", { api: "google-vertex" })],
};

const oauthRow = (id: string): ProviderAuthStatus => ({
  id,
  name: id,
  flowType: "auth_code",
  authenticated: true,
  configured: true,
  source: "stored",
});
const keyRow = (id: string, extra: Partial<ProviderAuthStatus> = {}): ProviderAuthStatus => ({
  id,
  name: id,
  flowType: "api_key",
  authenticated: true,
  configured: true,
  source: "stored",
  maskedKey: "sk-…",
  ...extra,
});
const envRow = (id: string, extra: Partial<ProviderAuthStatus> = {}): ProviderAuthStatus => ({
  id,
  name: id,
  flowType: "api_key",
  authenticated: false,
  configured: true,
  source: "environment",
  ...extra,
});

interface State {
  rows: ProviderAuthStatus[];
  /** auth.json */
  auth: Record<string, any>;
  /** providers.json#providers */
  providers: Record<string, any>;
  discovered: any[];
  blocks: Record<string, any>;
  roles: Record<string, string>;
  env: Record<string, string>;
}

let state: State;
let registry: InternalRegistry;
let logs: string[];
let streamFn: ReturnType<typeof vi.fn>;
let impl: (model: any, context: any, options: any) => AsyncIterable<any>;
let registryIdleImpl: () => Promise<void>;
let vetImpl: typeof vetProbeTarget;
let missingOAuth: string[];

const fakeRuntime = () => ({
  getProviders: () => Object.keys(catalogue).map((id) => ({ id })),
  getModels: (provider?: string) => (provider ? (catalogue[provider] ?? []) : Object.values(catalogue).flat()),
  getAllModels: (provider?: string) => (provider ? (kindsCatalogue[provider] ?? catalogue[provider] ?? []) : []),
});
/** Extra typed catalogue entries (classifier/image) the registry reads through getAllModels. */
let kindsCatalogue: Record<string, any[]> = {};
const fakeAuthStorage: any = {
  getApiKeyAndHeaders: async () => ({ apiKey: "x", headers: {} }),
  getMissingOAuthProviders: () => missingOAuth,
};

function customCreds(): Record<string, any> {
  return Object.fromEntries(
    Object.entries(state.providers)
      .filter(([, e]) => e.apiKey)
      .map(([name, e]) => [name, { type: "api_key", key: e.apiKey }]),
  );
}

async function rebuild(): Promise<void> {
  await registry.discover();
}

function addCustom(name: string, baseUrl: string, ids: string[], extra: Record<string, unknown> = {}, modelExtra: Record<string, unknown> = {}): void {
  state.providers[name] = { baseUrl, apiKey: `sk-${name}`, api: "openai-completions", ...extra };
  for (const id of ids) {
    state.discovered.push({ id, provider: name, api: "openai-completions", baseUrl, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, ...modelExtra });
  }
}

const done = (stopReason = "stop", text = "OK-SECRET-REPLY") =>
  (async function* () {
    yield { type: "start" };
    if (text) yield { type: "text_delta", delta: text };
    yield { type: "done", reason: stopReason, message: { stopReason, content: text ? [{ type: "text", text }] : [] } };
  })();

interface Gate {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Gate {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 15));

const servers: Server[] = [];
async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ url: string; hits: string[] }> {
  const hits: string[] = [];
  const server = createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    handler(req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, hits };
}

/** A fake SDK: one POST through the guarded `fetch` the module hands over, error text = status + body. */
function sdkLike(options: { path?: string; key?: string; headers?: Record<string, string>; afterOk?: () => AsyncIterable<any> } = {}) {
  return async function* (m: any, _context: any, opts: any) {
    const res = await opts.fetch(`${m.baseUrl}${options.path ?? "/chat/completions"}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${options.key ?? "sk-test"}`, "Content-Type": "application/json", ...(options.headers ?? {}) },
      body: "{}",
      signal: opts.signal,
    });
    if (!res.ok) {
      yield { type: "error", reason: "error", error: { errorMessage: `${res.status} ${await res.text()}` } };
      return;
    }
    await res.text();
    if (options.afterOk) yield* options.afterOk();
    else yield* done();
  };
}

const run = (source: "auth" | "custom", id: string, modelId?: string) => ct.runCompletionTest({ source, id, ...(modelId ? { model: modelId } : {}) });

beforeEach(async () => {
  state = { rows: [], auth: {}, providers: {}, discovered: [], blocks: {}, roles: {}, env: {} };
  missingOAuth = [];
  logs = [];
  impl = () => done();
  streamFn = vi.fn((m: any, c: any, o: any) => impl(m, c, o));
  registryIdleImpl = async () => {};
  vetImpl = async () => ({ ok: true });
  registry = new InternalRegistry(fakeRuntime() as never, fakeAuthStorage, {
    readProviders: () => state.providers,
    readModels: () => [],
    readAuth: () => ({ ...state.auth, ...customCreds() }),
    discoverCustomProviders: async () => state.discovered,
  });
  ct._resetCompletionForTests();
  ct._setCompletionDepsForTests({
    getRegistry: async () => registry,
    registryIdle: () => registryIdleImpl(),
    getTestStreamFn: () => streamFn as never,
    getRows: async () => state.rows,
    readProviders: () => state.providers,
    readAuth: () => state.auth,
    readBlocks: () => state.blocks,
    aliases: () => createMapServerAliasProvider(() => state.roles),
    resolveAuthKey: (id) => (id.endsWith("-api") ? id.slice(0, -"-api".length) : id),
    vet: (url, signal) => vetImpl(url, signal),
    env: () => state.env as NodeJS.ProcessEnv,
    log: (line) => logs.push(line),
  });
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  ct._setCompletionDepsForTests(null);
  ct._resetCompletionForTests();
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((r) => {
          s.closeAllConnections();
          s.close(() => r());
        }),
    ),
  );
});

// ── Stage 0 ───────────────────────────────────────────────────────────────────

describe("stage 0: answers without a call", () => {
  it("E1: an ambient Environment row is not testable; no stream call", async () => {
    state.rows = [envRow("google", { ambient: true })];
    const answer = await run("auth", "google");
    expect(answer).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E2: an unset variable is not testable, names the variable, and never falls back to the OAuth credential", async () => {
    state.auth = { anthropic: { type: "oauth", access: "a", refresh: "r", expires: 1 } };
    state.rows = [oauthRow("anthropic"), envRow("anthropic-api", { envVar: "ANTHROPIC_API_KEY" })];
    const answer = await run("auth", "anthropic-api");
    expect(answer).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(answer.reason).toContain("ANTHROPIC_API_KEY");
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E4: an id shared by a custom endpoint and a built-in is not usable from either side; no call", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    addCustom("openai", "https://shadow.example/v1", ["m1"]);
    await rebuild();

    const custom = await run("custom", "openai");
    const auth = await run("auth", "openai");

    for (const answer of [custom, auth]) {
      expect(answer).toMatchObject({ ok: false, outcome: "not-usable" });
      expect(answer.reason).toMatch(/collid/i);
    }
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E5: a custom endpoint with its own headers is not usable; reason mentions headers; no call", async () => {
    addCustom("acme", "https://acme.example/v1", ["m1"], { block: { headers: { "X-Team": "s3" } } });
    await rebuild();
    const answer = await run("custom", "acme");
    expect(answer).toMatchObject({ ok: false, outcome: "not-usable" });
    expect(answer.reason).toMatch(/headers/i);
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E7: a stored api_key without a key (key file) is not testable; no call", async () => {
    state.auth = { vertex: { type: "api_key", env: { GOOGLE_APPLICATION_CREDENTIALS: "/x.json" } } };
    state.rows = [keyRow("vertex")];
    const answer = await run("auth", "vertex");
    expect(answer).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("a stored command key (!cmd) is not testable", async () => {
    state.auth = { openai: { type: "api_key", key: "!op read x" } };
    state.rows = [keyRow("openai")];
    expect(await run("auth", "openai")).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("a row that is not Connected, or an unknown / empty-key custom entry, is a 404", async () => {
    state.rows = [{ ...keyRow("openai"), configured: false, authenticated: false }];
    await expect(run("auth", "openai")).rejects.toMatchObject({ status: 404 });
    await expect(run("auth", "nope")).rejects.toMatchObject({ status: 404 });
    state.providers.empty = { baseUrl: "https://e.example/v1", apiKey: "", api: "openai-completions" };
    await expect(run("custom", "empty")).rejects.toMatchObject({ status: 404 });
    await expect(run("custom", "missing")).rejects.toMatchObject({ status: 404 });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("a subscription whose sign-in capability is missing is not usable", async () => {
    state.auth = { anthropic: { type: "oauth", access: "a", refresh: "r", expires: 1 } };
    state.rows = [oauthRow("anthropic")];
    missingOAuth = ["anthropic"];
    const answer = await run("auth", "anthropic");
    expect(answer).toMatchObject({ ok: false, outcome: "not-usable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("a row with no usable model is not usable", async () => {
    state.auth = { "unknown-prov": { type: "api_key", key: "k" } };
    state.rows = [keyRow("unknown-prov")];
    const answer = await run("auth", "unknown-prov");
    expect(answer).toMatchObject({ ok: false, outcome: "not-usable" });
    expect(answer.reason).toMatch(/model/i);
  });

  it("an unavailable runtime is not testable", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    ct._setCompletionDepsForTests({
      getRegistry: async () => {
        throw new Error("boom");
      },
      getRows: async () => state.rows,
      readAuth: () => state.auth,
      readProviders: () => state.providers,
      resolveAuthKey: (id) => id,
      log: () => {},
    });
    expect(await run("auth", "openai")).toMatchObject({ ok: false, outcome: "not-testable" });
  });
});

// ── Environment rows ──────────────────────────────────────────────────────────

describe("Environment rows use a test-only key", () => {
  it("E3: the call carries the server's variable value; the registry and auth.json never gain the provider", async () => {
    state.rows = [envRow("openai", { envVar: "OPENAI_API_KEY" })];
    state.env = { OPENAI_API_KEY: "sk-env-1" };

    const answer = await run("auth", "openai");

    expect(answer).toMatchObject({ ok: true, outcome: "ok" });
    expect(streamFn).toHaveBeenCalledTimes(1);
    expect(streamFn.mock.calls[0][2]).toMatchObject({ apiKey: "sk-env-1" });
    expect((await registry.getAvailable()).some((m: any) => m.provider === "openai")).toBe(false);
    expect(state.auth.openai).toBeUndefined();
  });

  it("a stored row never passes an apiKey (the runtime reads the credential itself)", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-stored" } };
    state.rows = [keyRow("openai")];
    await run("auth", "openai");
    expect("apiKey" in streamFn.mock.calls[0][2]).toBe(false);
  });
});

// ── Egress allowlist ──────────────────────────────────────────────────────────

describe("egress allowlist (D1)", () => {
  it("E6: Bedrock and an overridden ChatGPT subscription are not testable; default codex pins SSE; a custom endpoint is guarded", async () => {
    state.auth = {
      "amazon-bedrock": { type: "api_key", key: "bk" },
      "openai-codex": { type: "oauth", access: "a", refresh: "r", expires: 1 },
    };
    state.rows = [keyRow("amazon-bedrock"), oauthRow("openai-codex")];

    expect(await run("auth", "amazon-bedrock")).toMatchObject({ ok: false, outcome: "not-testable" });
    state.blocks = { "openai-codex": { baseUrl: "https://proxy.example/codex" } };
    expect(await run("auth", "openai-codex")).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();

    state.blocks = {};
    ct._resetCompletionForTests();
    expect(await run("auth", "openai-codex")).toMatchObject({ ok: true });
    expect(streamFn).toHaveBeenCalledTimes(1);
    expect(streamFn.mock.calls[0][2]).toMatchObject({ transport: "sse" });
    expect(streamFn.mock.calls[0][2].fetch).toBeUndefined(); // default host: no guard

    addCustom("local", "http://127.0.0.1:9/v1", ["m1"]);
    await rebuild();
    expect(await run("custom", "local")).toMatchObject({ ok: true });
    expect(streamFn).toHaveBeenCalledTimes(2);
    expect(typeof streamFn.mock.calls[1][2].fetch).toBe("function");
    expect(streamFn.mock.calls[1][2]).not.toHaveProperty("transport");
  });

  it("review B1: built-in azure (host set by env, not the catalogue) is not testable; no stream call", async () => {
    state.auth = { azure: { type: "api_key", key: "az-key" } };
    state.rows = [keyRow("azure")];
    expect(await run("auth", "azure")).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("review B1: an auth.json baseUrl on a built-in is an override — the call goes through the guarded fetch", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai", baseUrl: "https://elsewhere.example/v1" } as any };
    state.rows = [keyRow("openai")];
    expect(await run("auth", "openai")).toMatchObject({ ok: true });
    expect(typeof streamFn.mock.calls[0][2].fetch).toBe("function");
  });

  it("a custom endpoint through an adapter outside the vetted list is not testable", async () => {
    addCustom("weird", "https://weird.example/v1", ["m1"], {}, { api: "mistral-conversations" });
    await rebuild();
    const answer = await run("custom", "weird");
    expect(answer).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("the single attempt: maxTokens 16, 15 s timeout, no reasoning, one fixed prompt", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    await run("auth", "openai");
    const [, context, options] = streamFn.mock.calls[0];
    expect(options).toMatchObject({ maxTokens: 16, timeoutMs: 15_000 });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    expect(options).not.toHaveProperty("reasoning");
    expect(context.messages).toHaveLength(1);
    expect(context.messages[0].role).toBe("user");
  });

  it("passes a sessionId (OpenCode Go requires x-opencode-session, derived from it by pi-ai)", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    await run("auth", "openai");
    const [, , options] = streamFn.mock.calls[0];
    expect(options.sessionId).toMatch(/^provider-test-.+/);
  });
});

// ── Outcome ───────────────────────────────────────────────────────────────────

describe("a completed stream is a passing test (E8)", () => {
  it("done with stopReason length and no text is ok, with model and latency", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    impl = () => done("length", "");
    const answer = await run("auth", "openai");
    expect(answer).toMatchObject({ ok: true, outcome: "ok", provider: "openai", model: "gpt-4o-mini" });
    expect(typeof answer.latencyMs).toBe("number");
    expect(typeof answer.testedAt).toBe("number");
  });

  it("a stream that ends with an error stop reason or without done is a failure", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    impl = () => done("error", "");
    expect(await run("auth", "openai")).toMatchObject({ ok: false, outcome: "failed" });
    ct._resetCompletionForTests();
    impl = () => (async function* () {})();
    expect(await run("auth", "openai")).toMatchObject({ ok: false, outcome: "failed" });
  });

  it("a stream function that throws is a failure, never a throw", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    streamFn.mockImplementation(() => {
      throw new Error("server stopping");
    });
    expect(await run("auth", "openai")).toMatchObject({ ok: false, outcome: "failed" });
  });
});

// ── Model pick ────────────────────────────────────────────────────────────────

describe("model selection (E9)", () => {
  it("(a) a role-mapped model wins over a cheaper one", async () => {
    state.auth = { anthropic: { type: "oauth", access: "a", refresh: "r", expires: 1 } };
    state.rows = [oauthRow("anthropic")];
    state.roles = { fast: "anthropic/claude-haiku-4-5" };
    const answer = await run("auth", "anthropic");
    expect(answer.model).toBe("claude-haiku-4-5");
    expect(streamFn.mock.calls[0][0].id).toBe("claude-haiku-4-5");
  });

  it("(b) without a role the lowest listed cost wins, ties by catalogue order", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    expect((await run("auth", "openai")).model).toBe("gpt-4o-mini");
  });

  it("(c) an embedding model on a custom endpoint is skipped even when listed first at equal cost", async () => {
    addCustom("emb", "https://emb.example/v1", ["text-embedding-3-small", "llama3.2:3b"]);
    await rebuild();
    expect((await run("custom", "emb")).model).toBe("llama3.2:3b");
  });

  it("(d) an explicit usable model is used; one the row cannot use is a 400 with no call", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    expect((await run("auth", "openai", "gpt-5")).model).toBe("gpt-5");
    await expect(run("auth", "openai", "claude-opus-4-1")).rejects.toMatchObject({ status: 400 });
    expect(streamFn).toHaveBeenCalledTimes(1);
  });

  it("an env row picks among the provider's catalogue models", async () => {
    state.rows = [envRow("openai", { envVar: "OPENAI_API_KEY" })];
    state.env = { OPENAI_API_KEY: "sk-env-1" };
    expect((await run("auth", "openai")).model).toBe("gpt-4o-mini");
  });
});

describe("decision and image models on custom endpoints", () => {
  beforeEach(() => {
    kindsCatalogue = {
      openrouter: [
        model("openrouter", "glm-5.3"),
        model("openrouter", "typesafe/jev-1.13", { type: "classifier" }),
        model("openrouter", "jev-1.13", { type: "classifier" }),
        model("openrouter", "jev-1.13-free", { type: "classifier" }),
        model("openrouter", "flux-3-image", { type: "image" }),
        model("openrouter", "gpt-5.4-image-2", { type: "image" }),
        model("openrouter", "google/gemini-3-pro-image", { type: "chat" }),
        model("openrouter", "google/gemini-3-pro-image", { type: "image" }),
        model("openrouter", "gemini-3-pro-image", { type: "image" }),
        model("openrouter", "glm-5.3"),
      ],
    };
    catalogue.openrouter = kindsCatalogue.openrouter;
  });
  afterEach(() => {
    kindsCatalogue = {};
    delete catalogue.openrouter;
  });

  async function mk(name: string, ids: string[], extra: Record<string, unknown> = {}) {
    addCustom(name, `https://${name}.example/v1`, ids, extra);
    await rebuild();
    registry = new (registry.constructor as any)(fakeRuntime(), fakeAuthStorage, (registry as any).deps);
    await registry.discover();
    ct._setCompletionDepsForTests({ getRegistry: async () => registry });
  }

  it("E1: auto pick skips a decision model", async () => {
    await mk("proxy", ["openrouter/typesafe/jev-1.13", "glm/glm-5.3"]);
    const a = await run("custom", "proxy");
    expect(a.model).toBe("glm/glm-5.3");
    expect(streamFn).toHaveBeenCalledTimes(1);
  });

  it("E2/E11: picker omits decision models", async () => {
    await mk("proxy", ["openrouter/typesafe/jev-1.13", "oc/jev-1.13-free", "glm/glm-5.3"]);
    const p = await ct.listTestModels("custom", "proxy");
    expect(p.models).toEqual(["glm/glm-5.3"]);
    expect(p.auto?.model).toBe("glm/glm-5.3");
  });

  it("E3: a model the catalogue knows as chat and image stays listed", async () => {
    await mk("proxy", ["openrouter/google/gemini-3-pro-image"]);
    expect((await ct.listTestModels("custom", "proxy")).models).toEqual(["openrouter/google/gemini-3-pro-image"]);
  });

  it("E6: naming a decision model is a 400 with no call", async () => {
    await mk("proxy", ["openrouter/typesafe/jev-1.13", "glm/glm-5.3"]);
    await expect(run("custom", "proxy", "openrouter/typesafe/jev-1.13")).rejects.toMatchObject({ status: 400 });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E7/E8: only decision/image models answers not-testable, even with an explicit model", async () => {
    await mk("judge", ["typesafe/jev-1.13", "cloudflare/clef"]);
    kindsCatalogue.openrouter.push(model("openrouter", "clef", { type: "image" }));
    registry = new (registry.constructor as any)(fakeRuntime(), fakeAuthStorage, (registry as any).deps);
    await registry.discover();
    ct._setCompletionDepsForTests({ getRegistry: async () => registry });
    for (const m of [undefined, "typesafe/jev-1.13"]) {
      const a = await run("custom", "judge", m);
      expect(a).toMatchObject({ ok: false, outcome: "not-testable" });
      expect(a.reason ?? "").toMatch(/Decision and image models/);
    }
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E9: only image models answers not-testable", async () => {
    await mk("painter", ["flux-3-image", "gpt-5.4-image-2"]);
    expect(await run("custom", "painter")).toMatchObject({ ok: false, outcome: "not-testable" });
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E10: only an embedding model stays not-usable", async () => {
    await mk("emb2", ["text-embedding-3-small"]);
    expect(await run("custom", "emb2")).toMatchObject({ outcome: "not-usable" });
  });
});

describe("picker data", () => {
  it("lists the automatic pick with why and the usable text models; nothing for a row stage 0 cannot test", async () => {
    addCustom("local-llm", "https://l.example/v1", ["llama3.2:3b", "qwen2.5-coder:7b", "mistral:7b"]);
    await rebuild();
    state.rows = [envRow("google", { ambient: true })];

    const picker = await ct.listTestModels("custom", "local-llm");
    expect(picker.auto?.model).toBe("llama3.2:3b");
    expect(picker.auto?.why).toEqual(expect.any(String));
    expect(picker.models).toEqual(["llama3.2:3b", "qwen2.5-coder:7b", "mistral:7b"]);
    expect(await ct.listTestModels("auth", "google")).toEqual({ auto: null, models: [] });
    await expect(ct.listTestModels("auth", "nope")).rejects.toMatchObject({ status: 404 });
  });
});

// ── Bounds ────────────────────────────────────────────────────────────────────

describe("flight, queue, limits (D7)", () => {
  async function gatedLocal(ids: string[]) {
    addCustom("local-llm", "https://l.example/v1", ids);
    await rebuild();
    const gates = new Map<string, Gate>();
    impl = (m) =>
      (async function* () {
        const g = deferred();
        gates.set(m.id, g);
        await g.promise;
        yield* done();
      })();
    return gates;
  }

  it("E11: a double click joins the running test: one call, equal answers", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    const gate = deferred();
    impl = () =>
      (async function* () {
        await gate.promise;
        yield* done();
      })();

    const first = run("auth", "openai");
    await tick();
    const second = run("auth", "openai");
    await tick();
    gate.resolve();

    const [a, b] = await Promise.all([first, second]);
    expect(streamFn).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
  });

  it("E12: another model waits behind the running one; a third request is busy with no call", async () => {
    const gates = await gatedLocal(["llama3.2:3b", "qwen2.5-coder:7b", "mistral:7b"]);

    const llama = run("custom", "local-llm", "llama3.2:3b");
    await tick();
    const qwen = run("custom", "local-llm", "qwen2.5-coder:7b");
    await tick();
    const mistral = await run("custom", "local-llm", "mistral:7b");

    expect(mistral).toMatchObject({ ok: false, outcome: "busy" });
    expect(streamFn).toHaveBeenCalledTimes(1);

    gates.get("llama3.2:3b")?.resolve();
    await llama;
    await tick();
    expect(streamFn).toHaveBeenCalledTimes(2);
    expect(streamFn.mock.calls[1][0].id).toBe("qwen2.5-coder:7b");
    gates.get("qwen2.5-coder:7b")?.resolve();
    expect(await qwen).toMatchObject({ ok: true, model: "qwen2.5-coder:7b" });
  });

  it("a manual request still waiting for a free slot after 15 s answers busy", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const names = ["a", "b", "c", "d", "e"];
    for (const name of names) addCustom(`row-${name}`, "https://l.example/v1", ["m1"]);
    await rebuild();
    impl = () => (async function* () { await new Promise(() => {}); })(); // never answers; each call ends at its own 15 s ceiling

    const runs: Array<Promise<ProviderTestResponse>> = [];
    for (const name of names) {
      runs.push(run("custom", `row-${name}`));
      await vi.advanceTimersByTimeAsync(20);
    }
    expect(streamFn).toHaveBeenCalledTimes(2); // a and b; c, d, e wait for a free slot

    await vi.advanceTimersByTimeAsync(ct.QUEUE_WAIT_MS + 100);

    // a and b ended at their ceiling and freed their slots for c and d; e waited past 15 s.
    expect(await runs[4]).toMatchObject({ ok: false, outcome: "busy" });
    expect(streamFn).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(ct.CALL_TIMEOUT_MS * 2);
    expect((await Promise.all(runs.slice(0, 4))).every((r) => r.outcome === "timeout")).toBe(true);
  });

  it("E13: a manual repeat within 10 s returns the last result cached; after 10 s or for another model it calls", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    addCustom("local-llm", "https://l.example/v1", ["m1", "m2"]);
    await rebuild();
    const t0 = Date.now();

    const first = await run("custom", "local-llm", "m1");
    expect(first.cached).toBeUndefined();
    vi.setSystemTime(t0 + 2_000);
    await run("custom", "local-llm", "m2");
    expect(streamFn).toHaveBeenCalledTimes(2);

    vi.setSystemTime(t0 + 3_000);
    const repeat = await run("custom", "local-llm", "m1");
    expect(repeat).toMatchObject({ ok: true, cached: true });
    expect(streamFn).toHaveBeenCalledTimes(2);

    vi.setSystemTime(t0 + 10_100);
    const later = await run("custom", "local-llm", "m1");
    expect(later.cached).toBeUndefined();
    expect(streamFn).toHaveBeenCalledTimes(3);
  });

  it("E14: the seventh manual test of a row in a minute is busy without a call", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const ids = ["m1", "m2", "m3", "m4", "m5", "m6", "m7"];
    addCustom("local-llm", "https://l.example/v1", ids);
    await rebuild();

    const answers = [];
    for (const id of ids) answers.push(await run("custom", "local-llm", id));

    expect(answers.slice(0, 6).every((a) => a.ok)).toBe(true);
    expect(answers[6]).toMatchObject({ ok: false, outcome: "busy" });
    expect(streamFn).toHaveBeenCalledTimes(6);
  });

  it("E14: at most 2 stream calls are in flight at once; the third starts after one ends", async () => {
    for (const name of ["a", "b", "c"]) addCustom(`row-${name}`, "https://l.example/v1", ["m1"]);
    await rebuild();
    let inFlight = 0;
    let maxInFlight = 0;
    const gates: Array<Gate> = [];
    impl = () =>
      (async function* () {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const g = deferred();
        gates.push(g);
        await g.promise;
        inFlight -= 1;
        yield* done();
      })();

    const all = ["a", "b", "c"].map((n) => run("custom", `row-${n}`));
    await tick();
    expect(streamFn).toHaveBeenCalledTimes(2);

    gates[0].resolve();
    await tick();
    expect(streamFn).toHaveBeenCalledTimes(3);
    gates[1].resolve();
    gates[2].resolve();
    await Promise.all(all);
    expect(maxInFlight).toBe(2);
  });

  it("E15: a scheduled test runs after the running one, replaces the queued manual request and is never busy", async () => {
    const gates = await gatedLocal(["m1", "m2"]);

    const running = run("custom", "local-llm", "m1");
    await tick();
    const queued = run("custom", "local-llm", "m2");
    await tick();

    ct.scheduleCompletionTest([{ source: "custom", id: "local-llm" }]);
    await tick();

    expect(await queued).toMatchObject({ ok: false, outcome: "busy" });
    expect(streamFn).toHaveBeenCalledTimes(1);
    expect(ct.isCompletionTesting("custom", "local-llm")).toBe(true);

    gates.get("m1")?.resolve();
    await running;
    await tick();
    expect(streamFn).toHaveBeenCalledTimes(2);
    gates.get("m1")?.resolve();
    await tick();

    expect(ct.getCompletion("custom", "local-llm")).toMatchObject({ ok: true, outcome: "ok" });
    expect(ct.isCompletionTesting("custom", "local-llm")).toBe(false);
  });

  it("E16: a new credential supersedes a running test: a second call uses the new key; only its result is stored", async () => {
    state.auth = { openai: { type: "api_key", key: "key-A" } };
    state.rows = [keyRow("openai")];
    const keysUsed: string[] = [];
    const gateA = deferred();
    impl = () =>
      (async function* () {
        const key = state.auth.openai.key as string; // the runtime reads the credential when the call starts
        keysUsed.push(key);
        if (key === "key-A") {
          await gateA.promise;
          yield { type: "error", reason: "error", error: { errorMessage: "old key failed" } };
          return;
        }
        yield* done();
      })();

    const manualA = run("auth", "openai");
    await tick();
    state.auth = { openai: { type: "api_key", key: "key-B" } };
    ct.scheduleCompletionTest([{ source: "auth", id: "openai" }]);
    await tick();
    expect(streamFn).toHaveBeenCalledTimes(1); // B waits for A, never joins it

    gateA.resolve();
    expect(await manualA).toMatchObject({ ok: false, outcome: "failed" });
    await tick();
    await tick();

    expect(keysUsed).toEqual(["key-A", "key-B"]);
    expect(ct.getCompletion("auth", "openai")).toMatchObject({ ok: true, outcome: "ok" });
    expect(ct.isCompletionTesting("auth", "openai")).toBe(false);
  });

  it("E17: the testing mark clears however a scheduled test ends (error, pending, busy)", async () => {
    // thrown: the row list itself fails
    ct._setCompletionDepsForTests({
      getRows: async () => {
        throw new Error("rows failed");
      },
      readAuth: () => ({}),
      readProviders: () => ({}),
      log: () => {},
    });
    ct.scheduleCompletionTest([{ source: "auth", id: "x" }]);
    expect(ct.isCompletionTesting("auth", "x")).toBe(true);
    await tick();
    expect(ct.isCompletionTesting("auth", "x")).toBe(false);

    // 404: no such row
    state.rows = [];
    ct._setCompletionDepsForTests({
      getRows: async () => state.rows,
      readAuth: () => state.auth,
      readProviders: () => state.providers,
      resolveAuthKey: (id) => id,
      log: () => {},
    });
    ct.scheduleCompletionTest([{ source: "auth", id: "ghost" }]);
    await tick();
    expect(ct.isCompletionTesting("auth", "ghost")).toBe(false);
  });

  it("E17: pending ends the mark after the bounded retry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    registryIdleImpl = () => new Promise(() => {});

    ct.scheduleCompletionTest([{ source: "auth", id: "openai" }]);
    expect(ct.isCompletionTesting("auth", "openai")).toBe(true);
    await vi.advanceTimersByTimeAsync(ct.AUTO_IDLE_BOUND_MS + 1);
    expect(ct.isCompletionTesting("auth", "openai")).toBe(true); // waiting for the refresh to settle
    await vi.advanceTimersByTimeAsync(5 * 60_000 + 1);

    expect(ct.isCompletionTesting("auth", "openai")).toBe(false);
    expect(ct.getCompletion("auth", "openai")).toBeUndefined();
    expect(streamFn).not.toHaveBeenCalled();
  });

  it("E17: a busy manual answer leaves no mark behind", async () => {
    const gates = await gatedLocal(["m1", "m2", "m3"]);
    const first = run("custom", "local-llm", "m1");
    await tick();
    const second = run("custom", "local-llm", "m2");
    await tick();
    expect(await run("custom", "local-llm", "m3")).toMatchObject({ outcome: "busy" });
    gates.get("m1")?.resolve();
    await first;
    await tick();
    gates.get("m2")?.resolve();
    await second;
    await tick();
    expect(ct.isCompletionTesting("custom", "local-llm")).toBe(false);
  });
});

// ── Cache ─────────────────────────────────────────────────────────────────────

describe("results cache", () => {
  beforeEach(() => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
  });

  it("E18: key removal drops the row and its copies; an override save drops only the copies", async () => {
    state.providers["openai-team"] = { baseUrl: "https://team.example/v1", apiKey: "sk-team", api: "openai-completions", copyOf: "openai" };
    await run("auth", "openai");
    await run("custom", "openai-team"); // a result of any outcome is cached
    expect(ct.getCompletion("auth", "openai")).toBeDefined();
    expect(ct.getCompletion("custom", "openai-team")).toBeDefined();

    ct.invalidateCopiesOf("openai"); // override saved
    expect(ct.getCompletion("custom", "openai-team")).toBeUndefined();
    expect(ct.getCompletion("auth", "openai")).toBeDefined();

    await run("custom", "openai-team");
    ct.dropCompletionResults([{ source: "auth", id: "openai" }]); // key removed
    ct.invalidateCopiesOf("openai");
    expect(ct.getCompletion("auth", "openai")).toBeUndefined();
    expect(ct.getCompletion("custom", "openai-team")).toBeUndefined();
  });

  it("E19: a pending answer is never cached; an ok answer is, with exactly its fields", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    registryIdleImpl = () => new Promise(() => {});
    const pending = run("auth", "openai");
    await vi.advanceTimersByTimeAsync(ct.MANUAL_IDLE_BOUND_MS + 1);
    expect(await pending).toMatchObject({ outcome: "pending" });
    expect(ct.getCompletion("auth", "openai")).toBeUndefined();

    registryIdleImpl = async () => {};
    const ok = await run("auth", "openai");
    expect(ok.outcome).toBe("ok");
    const stored = ct.getCompletion("auth", "openai");
    expect(Object.keys(stored ?? {}).sort()).toEqual(["latencyMs", "model", "ok", "outcome", "provider", "testedAt"]);
  });

  it("E20: neither the reply text nor the key appears in the answer, the cache or the log; one log line per test", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-live-123" } };
    impl = () => done("stop", "OK-SECRET-REPLY");

    const answer = await run("auth", "openai");

    const everything = JSON.stringify([answer, ct.getCompletion("auth", "openai"), logs]);
    expect(everything).not.toContain("OK-SECRET-REPLY");
    expect(everything).not.toContain("sk-live-123");
    expect(logs).toHaveLength(1);
    expect(logs[0]).toMatch(/^\[provider-test\] source=auth id=openai model=\S+ outcome=ok ms=\d+$/);
  });

  it("E21: a fresh module forgets every result (restart)", async () => {
    await run("auth", "openai");
    expect(ct.decorateWithCompletion(state.rows)[0].completion).toBeDefined();

    vi.resetModules();
    const fresh = await import("../completion-test.js");

    expect(fresh.getCompletion("auth", "openai")).toBeUndefined();
    expect(fresh.decorateWithCompletion(state.rows)[0].completion).toBeUndefined();
  });

  it("decorates status rows with completion and testing, and exposes per-source maps", async () => {
    await run("auth", "openai");
    ct.scheduleCompletionTest([{ source: "custom", id: "pending-one" }]);

    const [row] = ct.decorateWithCompletion(state.rows);
    expect(row.completion?.outcome).toBe("ok");
    expect(ct.completionMaps("auth").completion.openai?.outcome).toBe("ok");
    expect(ct.completionMaps("custom").testing["pending-one"]).toBe(true);
    await tick();
  });

  it("pruning keeps only the named custom results", async () => {
    addCustom("keep", "https://k.example/v1", ["m1"]);
    addCustom("gone", "https://g.example/v1", ["m1"]);
    await rebuild();
    await run("custom", "keep");
    await run("custom", "gone");
    ct.pruneCustomCompletion(["keep"]);
    expect(ct.getCompletion("custom", "keep")).toBeDefined();
    expect(ct.getCompletion("custom", "gone")).toBeUndefined();
  });
});

// ── Fault injection through a fake upstream ──────────────────────────────────

describe("outcomes over a fake upstream", () => {
  beforeEach(() => {
    vetImpl = vetProbeTarget;
  });

  it("X1: a metadata Base URL gets no connection, manual or scheduled", async () => {
    const connect = vi.spyOn(globalThis, "fetch");
    addCustom("meta", "http://169.254.169.254/v1", ["m1"]);
    await rebuild();
    impl = sdkLike();

    const manual = await run("custom", "meta");
    ct.scheduleCompletionTest([{ source: "custom", id: "meta" }]);
    await tick();

    expect(manual).toMatchObject({ ok: false, outcome: "failed", reason: "target refused" });
    expect(connect).not.toHaveBeenCalled();
    expect(ct.getCompletion("custom", "meta")).toMatchObject({ ok: false, outcome: "failed" });
  });

  it("X2: a redirect is refused; the Location target gets no request", async () => {
    const target = await listen((_req, res) => res.writeHead(200).end("{}"));
    const origin = await listen((_req, res) => res.writeHead(302, { location: `${target.url}/` }).end());
    addCustom("redir", `${origin.url}/v1`, ["m1"]);
    await rebuild();
    impl = sdkLike();

    const answer = await run("custom", "redir");

    expect(answer).toMatchObject({ ok: false, outcome: "failed", reason: "redirect refused" });
    expect(origin.hits).toHaveLength(1);
    expect(target.hits).toEqual([]);
  });

  it("X3: a stalled reply after 200 headers is aborted at 15 s: timeout", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    const upstream = await listen((_req, res) => {
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.flushHeaders();
    });
    addCustom("stall", `${upstream.url}/v1`, ["m1"]);
    await rebuild();
    const headers = deferred();
    let aborted = false;
    impl = (m, _c, opts) =>
      (async function* () {
        const res = await opts.fetch(`${m.baseUrl}/chat/completions`, { method: "POST", body: "{}", signal: opts.signal });
        headers.resolve();
        opts.signal.addEventListener("abort", () => {
          aborted = true;
        });
        await res.text(); // never ends until the abort
        yield* done();
      })();

    const pending = run("custom", "stall");
    await headers.promise;
    await vi.advanceTimersByTimeAsync(ct.CALL_TIMEOUT_MS);
    const answer = await pending;

    expect(answer).toMatchObject({ ok: false, outcome: "timeout" });
    expect(aborted).toBe(true);
  });

  it("X3: a stream that ignores the abort still ends at 15 s", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    impl = () => (async function* () { await new Promise(() => {}); })();
    const pending = run("auth", "openai");
    await vi.advanceTimersByTimeAsync(ct.CALL_TIMEOUT_MS + 1);
    expect(await pending).toMatchObject({ ok: false, outcome: "timeout" });
  });

  it("X4: a 429 is rate-limited with the status, after exactly one request", async () => {
    const upstream = await listen((_req, res) => res.writeHead(429).end("slow down"));
    addCustom("limited", `${upstream.url}/v1`, ["m1"]);
    await rebuild();
    impl = sdkLike();

    const answer = await run("custom", "limited");

    expect(answer).toMatchObject({ ok: false, outcome: "rate-limited", status: 429 });
    expect(upstream.hits).toHaveLength(1);
  });

  it("X5: status → outcome mapping, including a 200 followed by an unknown-model stream error", async () => {
    let status = 200;
    const upstream = await listen((_req, res) => res.writeHead(status).end(status === 200 ? "{}" : "nope"));
    addCustom("mapped", `${upstream.url}/v1`, ["m1"]);
    await rebuild();

    const seen: string[] = [];
    for (const s of [401, 403, 404, 500]) {
      ct._resetCompletionForTests();
      status = s;
      impl = sdkLike();
      seen.push((await run("custom", "mapped")).outcome);
    }
    ct._resetCompletionForTests();
    status = 200;
    impl = sdkLike({
      afterOk: () =>
        (async function* () {
          yield { type: "error", reason: "error", error: { errorMessage: "model not found: m1" } };
        })(),
    });
    seen.push((await run("custom", "mapped")).outcome);

    expect(seen).toEqual(["auth-rejected", "auth-rejected", "model-unavailable", "failed", "model-unavailable"]);
  });

  it("X6: error text never carries the key, a sent header or a sent query value, and is at most 500 characters", async () => {
    const upstream = await listen((req, res) => {
      res.writeHead(401).end(
        `echo Authorization: ${req.headers.authorization} X-Team: ${req.headers["x-team"]} url=${req.url} ${"filler ".repeat(300)}`,
      );
    });
    addCustom("echoer", `${upstream.url}/v1`, ["m1"], { apiKey: "sk-sent-1" });
    await rebuild();
    impl = sdkLike({ path: "/chat/completions?key=q-9", key: "sk-sent-1", headers: { "X-Team": "s3cret" } });

    const answer = await run("custom", "echoer");

    expect(answer).toMatchObject({ ok: false, outcome: "auth-rejected" });
    for (const secret of ["sk-sent-1", "s3cret", "q-9"]) expect(answer.error).not.toContain(secret);
    expect((answer.error ?? "").length).toBeLessThanOrEqual(500);
    expect(answer.error).toContain("[REDACTED]");
  });

  it("an env key echoed by a default-host error is scrubbed too", async () => {
    state.rows = [envRow("openai", { envVar: "OPENAI_API_KEY" })];
    state.env = { OPENAI_API_KEY: "envkey-ABCDEFGH" };
    impl = () =>
      (async function* () {
        yield { type: "error", reason: "error", error: { errorMessage: "bad key envkey-ABCDEFGH" } };
      })();
    const answer = await run("auth", "openai");
    expect(answer.error).not.toContain("envkey-ABCDEFGH");
  });

  it("a status reported only through onResponse maps the same way on a default host", async () => {
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    impl = (_m, _c, opts) =>
      (async function* () {
        await opts.onResponse({ status: 429, headers: {} });
        yield { type: "error", reason: "error", error: { errorMessage: "quota" } };
      })();
    expect(await run("auth", "openai")).toMatchObject({ ok: false, outcome: "rate-limited", status: 429 });
  });
});

// ── Readiness ─────────────────────────────────────────────────────────────────

describe("runtime readiness", () => {
  it("X7: a registry that never becomes idle answers pending after 15 s; no call, no cache entry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    state.auth = { openai: { type: "api_key", key: "sk-openai" } };
    state.rows = [keyRow("openai")];
    registryIdleImpl = () => new Promise(() => {});

    const pending = run("auth", "openai");
    await vi.advanceTimersByTimeAsync(15_000);

    expect(await pending).toMatchObject({ ok: false, outcome: "pending" });
    expect(streamFn).not.toHaveBeenCalled();
    expect(ct.getCompletion("auth", "openai")).toBeUndefined();
  });

  it("X9: the test reads the registry only after it is idle: no false no-credential after a sign-in", async () => {
    // The registry still reports the pre-sign-in state until the refresh in flight completes.
    let loaded = false;
    const stale = {
      getAllAnnotated: () => registry.getAllAnnotated().map((a) => (loaded ? a : { ...a, excludedReason: "no-credential" as const })),
      getMissingOAuthProviders: () => registry.getMissingOAuthProviders(),
      getBuiltinIds: () => registry.getBuiltinIds(),
      getCatalogueModelKinds: () => registry.getCatalogueModelKinds(),
    };
    ct._setCompletionDepsForTests({ getRegistry: async () => stale as never });
    const refresh = deferred();
    registryIdleImpl = async () => {
      await refresh.promise;
      loaded = true;
    };
    state.rows = [oauthRow("anthropic")];
    state.auth = { anthropic: { type: "oauth", access: "a", refresh: "r", expires: 1 } }; // written while the earlier refresh runs

    ct.scheduleCompletionTest([{ source: "auth", id: "anthropic" }]);
    await tick();
    expect(streamFn).not.toHaveBeenCalled();

    refresh.resolve();
    await tick();
    await tick();

    expect(streamFn).toHaveBeenCalledTimes(1);
    expect(streamFn.mock.calls[0][0].provider).toBe("anthropic");
    expect(ct.getCompletion("auth", "anthropic")).toMatchObject({ ok: true, outcome: "ok" });
  });
});

// Task 1.6 (change: extract-roles-from-core): completion-test model selection
// golden per parity-corpus config — the role pick (`@ghost` → `nope/missing-model`
// in `standard`) versus the lowest-cost fallback. Since P4 the roles reach the
// pick through the alias provider double's `defaultRefs("completion-test")` + expansion.
describe("completion-test model selection goldens", () => {
  const fixture = loadAliasFixture();
  for (const config of Object.keys(fixture.configs)) {
    it(`entry-completion/${config}`, async () => {
      state.roles = fixtureRoleMap(config);
      addCustom("nope", "https://nope.example/v1", ["zz-cheap", "missing-model"], {}, {});
      state.discovered[0].cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
      state.discovered[1].cost = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 };
      await rebuild();
      assertGolden(`entry-completion/${config}`, await ct.listTestModels("custom", "nope"));
    });
  }
});

// See change: extract-roles-from-core (test-plan #B16, task 4.18): the pick
// follows the provider's `defaultRefs("completion-test")`; without a provider
// it falls back to the lowest-cost usable text model.
describe("completion-test pick via the alias seam (B16)", () => {
  const pick = async (aliases: ct.CompletionTestDeps["aliases"]) => {
    ct._setCompletionDepsForTests({ aliases });
    state.auth = {
      anthropic: { type: "oauth", access: "a", refresh: "r", expires: 1 },
      openai: { type: "api_key", key: "sk-openai" },
    };
    state.rows = [oauthRow("anthropic"), keyRow("openai")];
    return { anthropic: await ct.listTestModels("auth", "anthropic"), openai: await ct.listTestModels("auth", "openai") };
  };

  it("with a provider: @fast's model on its provider (1.6 why), lowest cost elsewhere", async () => {
    const provider = createMapServerAliasProvider(() => ({ fast: "anthropic/claude-haiku-4-5" }));
    expect(provider.defaultRefs("completion-test")).toEqual(["@fast"]);
    const out = await pick(() => provider);
    expect(out.anthropic.auto).toEqual({ model: "claude-haiku-4-5", why: "the model your @fast role uses" });
    expect(out.openai.auto?.model).toBe("gpt-4o-mini");
  });

  it("without a provider: lowest-cost usable text model, ties by catalogue order", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const empty = createAliasProviderRegistry({ log: () => {}, warn: () => {} }).facade;
    const out = await pick(() => empty);
    expect(out.anthropic.auto?.model).toBe("claude-opus-4-1");
    expect(out.openai.auto?.model).toBe("gpt-4o-mini");
  });
});
