/**
 * Tests for InternalRegistry credential-kind-aware filtering.
 *
 * Uses a fake model-runtime catalogue + injected deps — no real runtime.
 *
 * See change: filter-oauth-incompatible-models, tasks 4.1 / 4.2.
 */
import { describe, expect, it } from "vitest";
import {
  type CustomModelEntry,
  InternalRegistry,
  type InternalRegistryDeps,
  type RuntimeCatalogue,
} from "../internal-registry.js";
import { OAUTH_INCOMPATIBLE } from "../oauth-compat.js";

// ── Fakes ────────────────────────────────────────────────────────────────

/** Catalogue-only model-runtime fake. See change: collapse-model-proxy-onto-modelruntime. */
function makePiAi(builtins: Record<string, any[]>): RuntimeCatalogue {
  return {
    getProviders: () => Object.keys(builtins).map((id) => ({ id })),
    getModels: (provider?: string) => (provider ? (builtins[provider] ?? []) : Object.values(builtins).flat()),
  };
}

function makeRegistry(opts: {
  builtins?: Record<string, any[]>;
  auth?: Record<string, any>;
  customModels?: CustomModelEntry[];
}): InternalRegistry {
  const piAi = makePiAi(opts.builtins ?? {});
  const deps: InternalRegistryDeps = {
    readProviders: () => ({}),
    readModels: () => opts.customModels ?? [],
    readAuth: () => opts.auth ?? {},
  };
  return new InternalRegistry(piAi, {} as any, deps);
}

const OAUTH = { type: "oauth", access: "tok" };
const API_KEY = { type: "api_key", key: "sk-test" };

const anthropicBuiltins = [
  { id: "claude-3-5-haiku-20241022", provider: "anthropic" }, // legacy → OAuth-incompatible
  { id: "claude-haiku-4-5", provider: "anthropic" }, // current allowlist
];

function ids(models: any[]): string[] {
  return models.map((m) => m.id).sort();
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe("InternalRegistry.getAvailable — credential-kind filtering", () => {
  it("OAuth-only credential excludes legacy snapshot, keeps current model", async () => {
    const reg = makeRegistry({ builtins: { anthropic: anthropicBuiltins }, auth: { anthropic: OAUTH } });
    const available = await reg.getAvailable();
    expect(ids(available)).toEqual(["claude-haiku-4-5"]);
    expect(await reg.find("anthropic", "claude-3-5-haiku-20241022")).toBeNull();
    expect(await reg.find("anthropic", "claude-haiku-4-5")).not.toBeNull();
  });

  it("api_key credential routes every model of its provider", async () => {
    const reg = makeRegistry({ builtins: { anthropic: anthropicBuiltins }, auth: { anthropic: API_KEY } });
    const available = await reg.getAvailable();
    expect(ids(available)).toEqual(["claude-3-5-haiku-20241022", "claude-haiku-4-5"]);
  });

  it("no credential excludes the provider entirely", async () => {
    const reg = makeRegistry({ builtins: { openai: [{ id: "gpt-4o", provider: "openai" }] }, auth: {} });
    expect(await reg.getAvailable()).toHaveLength(0);
  });

  it("honors custom model oauthCompatible:false under OAuth", async () => {
    const reg = makeRegistry({
      builtins: {},
      auth: { acme: OAUTH },
      customModels: [
        { id: "acme-oauth-ok", provider: "acme" },
        { id: "acme-oauth-no", provider: "acme", oauthCompatible: false },
      ],
    });
    expect(ids(await reg.getAvailable())).toEqual(["acme-oauth-ok"]);
  });
});

describe("InternalRegistry — samplingParamsByThinkingLevel passthrough (E12)", () => {
  it("carries the per-thinking-level sampling map; omitted when absent", async () => {
    const byLevel = { high: { temperature: 0.2 } };
    const reg = makeRegistry({
      builtins: {},
      auth: { acme: API_KEY },
      customModels: [
        { id: "with", provider: "acme", samplingParamsByThinkingLevel: byLevel },
        { id: "without", provider: "acme" },
      ],
    });
    const available = await reg.getAvailable();
    expect(available.find((m: any) => m.id === "with")).toMatchObject({ samplingParamsByThinkingLevel: byLevel });
    expect(available.find((m: any) => m.id === "without")).not.toHaveProperty("samplingParamsByThinkingLevel");
  });
});

describe("InternalRegistry — deterministic source precedence (dedup by fqid)", () => {
  it("collision between built-in and models.json → one entry, built-in wins", async () => {
    // Both sources produce fqid `openai/gpt-4o`; built-in carries a marker.
    const reg = makeRegistry({
      builtins: { openai: [{ id: "gpt-4o", provider: "openai", __src: "builtin" }] },
      auth: { openai: API_KEY },
      customModels: [{ id: "gpt-4o", provider: "openai" }],
    });
    const all = reg.getAll().filter((m) => m.provider === "openai" && m.id === "gpt-4o");
    expect(all).toHaveLength(1);
    expect(all[0].__src).toBe("builtin");

    const available = (await reg.getAvailable()).filter(
      (m) => m.provider === "openai" && m.id === "gpt-4o",
    );
    expect(available).toHaveLength(1);
    expect(await reg.find("openai", "gpt-4o")).toMatchObject({ __src: "builtin" });
  });
});

describe("InternalRegistry.firstAvailable", () => {
  it("walks the ordered list, returns the first entry present in getAvailable()", async () => {
    const reg = makeRegistry({
      builtins: {
        anthropic: [{ id: "claude-haiku-4-5", provider: "anthropic" }],
        openai: [{ id: "gpt-4o", provider: "openai" }],
      },
      // anthropic has NO credential → unavailable; openai available.
      auth: { openai: API_KEY },
    });
    const pick = await reg.firstAvailable(["anthropic/claude-haiku-4-5", "openai/gpt-4o"]);
    expect(pick).toMatchObject({ provider: "openai", id: "gpt-4o" });
  });

  it("returns null for empty list or when no entry is available", async () => {
    const reg = makeRegistry({
      builtins: { openai: [{ id: "gpt-4o", provider: "openai" }] },
      auth: { openai: API_KEY },
    });
    expect(await reg.firstAvailable([])).toBeNull();
    expect(await reg.firstAvailable(["ghost/none", "bare"])).toBeNull();
  });
});

describe("InternalRegistry.getAllAnnotated — excluded reasons", () => {
  it("annotates oauth-incompatible, included, and no-credential entries", async () => {
    const reg = makeRegistry({
      builtins: { anthropic: anthropicBuiltins, openai: [{ id: "gpt-4o", provider: "openai" }] },
      auth: { anthropic: OAUTH }, // no openai credential
    });
    const byId = new Map(reg.getAllAnnotated().map((e) => [e.model.id, e.excludedReason]));
    expect(byId.get("claude-3-5-haiku-20241022")).toBe("oauth-incompatible");
    expect(byId.get("claude-haiku-4-5")).toBeNull();
    expect(byId.get("gpt-4o")).toBe("no-credential");
  });
});

// ── GPT-6 Astra provider-key routing (E9, X6) ────────────────────────────
//
// The 0.85.1 catalog publishes `gpt-6-astra` once per channel, each entry
// carrying its OWN provider (verified against the installed catalog):
//   openai / openai-codex / github-copilot / azure-openai-responses
// The registry keys credentials on `model.provider` EQUALITY, so an
// `openai-codex`-only credential routes the `openai-codex` entry and nothing
// else — no provider-key remap.
describe("GPT-6 Astra provider-key routing (E9, X6)", () => {
  const ASTRA = [
    { id: "gpt-6-astra", provider: "openai" },
    { id: "gpt-6-astra", provider: "openai-codex" },
    { id: "gpt-6-astra", provider: "github-copilot" },
    { id: "gpt-6-astra", provider: "azure-openai-responses" },
  ];

  function astraRegistry(auth: Record<string, any>): InternalRegistry {
    return makeRegistry({
      builtins: {
        openai: [ASTRA[0]],
        "openai-codex": [ASTRA[1]],
        "github-copilot": [ASTRA[2]],
        "azure-openai-responses": [ASTRA[3]],
      },
      auth,
    });
  }

  it("E9: an openai-codex-only credential lists ONLY the openai-codex entry", async () => {
    const reg = astraRegistry({ "openai-codex": OAUTH });
    const available = await reg.getAvailable();
    expect(available.map((m) => `${m.provider}/${m.id}`)).toEqual([
      "openai-codex/gpt-6-astra",
    ]);
    expect(await reg.find("openai", "gpt-6-astra")).toBeNull();
    expect(await reg.find("github-copilot", "gpt-6-astra")).toBeNull();
    expect(await reg.find("azure-openai-responses", "gpt-6-astra")).toBeNull();
  });

  it("X6: provider matching is EQUALITY, not prefix/substring", async () => {
    // A prefix/substring matcher (`openai` matched by an `openai-codex` cred)
    // would over-grant the credential across providers. The `openai` entry of
    // the SAME model id must stay uncovered.
    const reg = astraRegistry({ "openai-codex": OAUTH });
    const annotated = new Map(
      reg.getAllAnnotated().map((e) => [`${e.model.provider}/${e.model.id}`, e.excludedReason]),
    );
    expect(annotated.get("openai-codex/gpt-6-astra")).toBeNull();
    expect(annotated.get("openai/gpt-6-astra")).toBe("no-credential");
    expect(annotated.get("github-copilot/gpt-6-astra")).toBe("no-credential");
    expect(annotated.get("azure-openai-responses/gpt-6-astra")).toBe("no-credential");
  });

  it("an openai API key lists only the openai entry of the same id", async () => {
    const reg = astraRegistry({ openai: API_KEY });
    const available = await reg.getAvailable();
    expect(available.map((m) => `${m.provider}/${m.id}`)).toEqual(["openai/gpt-6-astra"]);
  });
});

describe("OAUTH_INCOMPATIBLE regression — current Claude-Code allowlist stays routable", () => {
  // Pin the live allowlist so a future edit never accidentally adds one here.
  const allowlist = ["claude-sonnet-4-5", "claude-opus-4-5", "claude-haiku-4-5", "claude-sonnet-4-6", "claude-haiku-4-6"];

  it("no current allowlist model is flagged OAuth-incompatible", () => {
    for (const id of allowlist) {
      expect(OAUTH_INCOMPATIBLE.anthropic.has(id)).toBe(false);
    }
  });

  it("allowlist models keep oauthCompatible !== false and route over OAuth", async () => {
    const builtins = { anthropic: allowlist.map((id) => ({ id, provider: "anthropic" })) };
    const reg = makeRegistry({ builtins, auth: { anthropic: OAUTH } });
    for (const m of reg.getAll()) {
      expect(m.oauthCompatible).not.toBe(false);
    }
    expect(ids(await reg.getAvailable())).toEqual([...allowlist].sort());
  });
});

// ── Custom-provider metadata discovery containment ────────────────────────
//
// Discovery iterates only providers.json#providers; built-in pi-ai models are
// populated separately and must be bit-for-bit unaffected. One unreachable
// provider must not break the catalogue.
// See change: fix-custom-provider-model-metadata (test-plan E17, X1, X4).

describe("custom-provider discovery containment (E17, X1, X4)", () => {
  const BUILTIN = {
    id: "claude-opus-4-8",
    provider: "anthropic",
    contextWindow: 1_000_000,
    maxTokens: 128_000,
    reasoning: true,
    input: ["text", "image"],
    cost: { input: 5, output: 25 },
  };

  async function buildWith(discovered: CustomModelEntry[]): Promise<InternalRegistry> {
    const deps: InternalRegistryDeps = {
      readProviders: () => ({ proxy: { baseUrl: "https://p/v1", apiKey: "k" } }),
      readModels: () => [],
      readAuth: () => ({}),
      discoverCustomProviders: async () => discovered,
    };
    const reg = new InternalRegistry(makePiAi({ anthropic: [BUILTIN] }), {} as any, deps);
    await reg.discover();
    return reg;
  }

  it("leaves built-in model metadata identical to its pre-discovery snapshot (E17)", async () => {
    const snapshot = JSON.parse(JSON.stringify(BUILTIN));
    const reg = await buildWith([
      {
        id: "cc/claude-opus-5",
        provider: "proxy",
        contextWindow: 1_000_000,
        maxTokens: 128_000,
        reasoning: true,
        input: ["text", "image"],
        metadataSource: "endpoint",
      },
    ]);

    const builtin = reg.getAll().find((m) => m.provider === "anthropic" && m.id === "claude-opus-4-8");
    for (const [k, v] of Object.entries(snapshot)) {
      expect(builtin[k]).toEqual(v);
    }
    // Built-ins are not routed through custom discovery, so they carry no
    // custom-provider provenance stamp.
    expect(builtin.metadataSource).toBeUndefined();
  });

  it("an unreachable provider yields no models and does not throw (X1)", async () => {
    const deps: InternalRegistryDeps = {
      readProviders: () => ({ proxy: { baseUrl: "https://p/v1", apiKey: "k" } }),
      readModels: () => [],
      readAuth: () => ({}),
      // discoverAllCustomProviders swallows per-provider failures → [].
      discoverCustomProviders: async () => [],
    };
    const reg = new InternalRegistry(makePiAi({ anthropic: [BUILTIN] }), {} as any, deps);
    await expect(reg.discover()).resolves.toBeUndefined();
    expect(reg.getAll().filter((m) => m.provider === "proxy")).toHaveLength(0);
    expect(reg.getAll().find((m) => m.provider === "anthropic")).toBeDefined();
  });

  it("a rejecting discovery leaves the catalogue intact rather than throwing (X4)", async () => {
    const deps: InternalRegistryDeps = {
      readProviders: () => ({ bad: { baseUrl: "https://b/v1", apiKey: "k" } }),
      readModels: () => [],
      readAuth: () => ({}),
      discoverCustomProviders: async () => {
        throw new Error("provider blew up");
      },
    };
    const reg = new InternalRegistry(makePiAi({ anthropic: [BUILTIN] }), {} as any, deps);
    await expect(reg.discover()).resolves.toBeUndefined();
    expect(reg.getAll().find((m) => m.provider === "anthropic")).toBeDefined();
  });

  it("a healthy provider still surfaces when a sibling provider failed (X4)", async () => {
    // discoverAllCustomProviders returns [] for the broken one and the mapped
    // records for the healthy one; the registry sees only the union.
    const reg = await buildWith([
      {
        id: "good-model",
        provider: "good",
        contextWindow: 1_000_000,
        maxTokens: 128_000,
        reasoning: true,
        input: ["text", "image"],
        metadataSource: "endpoint",
      },
    ]);
    const m = reg.getAll().find((x) => x.provider === "good" && x.id === "good-model");
    expect(m.contextWindow).toBe(1_000_000);
    expect(m.metadataSource).toBe("endpoint");
  });
});

/**
 * test-plan #E9 — listing stays auth.json-based: an ambient env key the
 * runtime would resolve does NOT make a provider listed.
 * See change: collapse-model-proxy-onto-modelruntime (D5).
 */
describe("ambient environment keys do not change the listed catalogue (E9)", () => {
  it("E9: OPENAI_API_KEY exported, no openai credential in auth.json → no openai/* listed", async () => {
    const previous = process.env.OPENAI_API_KEY;
    process.env.OPENAI_API_KEY = "sk-ambient";
    try {
      const reg = makeRegistry({
        builtins: {
          openai: [{ id: "gpt-5", provider: "openai", api: "openai-responses" }],
          anthropic: [{ id: "claude", provider: "anthropic", api: "anthropic-messages" }],
        },
        auth: { anthropic: { type: "api_key", key: "sk-ant" } },
      });
      const available = await reg.getAvailable();
      expect(available.some((m: any) => m.provider === "openai")).toBe(false);
      expect(available.some((m: any) => m.provider === "anthropic")).toBe(true);
      const annotated = reg.getAllAnnotated().find(({ model }) => model.provider === "openai");
      expect(annotated?.excludedReason).toBe("no-credential");
    } finally {
      if (previous === undefined) delete process.env.OPENAI_API_KEY;
      else process.env.OPENAI_API_KEY = previous;
    }
  });
});

describe("InternalRegistry.getCatalogueModelKinds", () => {
  const withAll = (builtins: Record<string, any[]>, counter?: { n: number }): RuntimeCatalogue => ({
    ...makePiAi(builtins),
    getAllModels: (p?: string) => {
      if (counter) counter.n++;
      return p ? (builtins[p] ?? []) : Object.values(builtins).flat();
    },
  });
  const build = (rt: RuntimeCatalogue) =>
    new InternalRegistry(rt, {} as any, { readProviders: () => ({}), readModels: () => [], readAuth: () => ({}) });

  it("E12: splits chat from decision/image models; custom entries are ignored", () => {
    const reg = build(
      withAll({
        openrouter: [
          { id: "glm-x", provider: "openrouter" },
          { id: "typesafe/jev-1.13", provider: "openrouter", type: "classifier" },
          { id: "flux-3-image", provider: "openrouter", type: "image" },
          { id: "google/gemini-3-pro-image", provider: "openrouter", type: "chat" },
          { id: "google/gemini-3-pro-image", provider: "openrouter", type: "image" },
        ],
      }),
    );
    const { chat, nonChat } = reg.getCatalogueModelKinds();
    expect([...chat].sort()).toEqual(["glm-x", "google/gemini-3-pro-image"]);
    expect(nonChat.has("typesafe/jev-1.13")).toBe(true);
    expect(nonChat.has("flux-3-image")).toBe(true);
    expect(chat.has("judge")).toBe(false);
  });

  it("E13: other model types are in neither set", () => {
    const reg = build(withAll({ p: [{ id: "voice", provider: "p", type: "speech" }] }));
    const { chat, nonChat } = reg.getCatalogueModelKinds();
    expect(chat.has("voice") || nonChat.has("voice")).toBe(false);
  });

  it("X1: a runtime without getAllModels yields empty sets", () => {
    const { chat, nonChat } = build(makePiAi({ p: [{ id: "a", provider: "p" }] })).getCatalogueModelKinds();
    expect(chat.size + nonChat.size).toBe(0);
  });

  it("X2: cached until refresh()", async () => {
    const counter = { n: 0 };
    const reg = build(withAll({ p: [{ id: "a", provider: "p" }] }, counter));
    reg.getCatalogueModelKinds();
    reg.getCatalogueModelKinds();
    const before = counter.n;
    await reg.refresh();
    reg.getCatalogueModelKinds();
    expect(before).toBe(1);
    expect(counter.n).toBe(2);
  });
});
