/**
 * Server-resident model registry facade over the server's single pi
 * `ModelRuntime`.
 *
 * Composes the runtime's built-in catalogue with custom providers
 * (~/.pi/agent/providers.json), custom models (~/.pi/agent/models.json), and
 * auth state (~/.pi/agent/auth.json). Only models whose provider has valid
 * auth in auth.json are exposed — the runtime's own availability (which counts
 * ambient env keys) is NOT used for listing. The merged non-built-in providers
 * are projected onto the runtime (`registerProvider`) so it can route them.
 *
 * See changes: add-dashboard-model-proxy (design §1), collapse-model-proxy-onto-modelruntime (D3, D5).
 */
import { parseModelId } from "@blackbelt-technology/pi-dashboard-shared/model-id.js";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { InternalAuthStorage } from "./internal-auth-storage.js";
import { applyBlockToModels, authSideConfig, type BlockModelsResult, resolveBlockValue } from "./models-block-apply.js";
import { isOauthIncompatible } from "./oauth-compat.js";
import { type BlockError, ValidatorMissingError, validateProviderBlocks } from "./pi-models-validator.js";
import type { RuntimeProviderConfig, ServerModelRuntime } from "./server-model-runtime.js";

/**
 * The runtime slice the registry reads. `registerProvider` /
 * `unregisterProvider` are optional so catalogue-only fakes stay valid; without
 * them custom providers are listed but not projected.
 */
export type RuntimeCatalogue = Pick<ServerModelRuntime, "getProviders" | "getModels"> &
  Partial<Pick<ServerModelRuntime, "registerProvider" | "unregisterProvider">>;

export interface CustomProviderEntry {
  baseUrl: string;
  apiKey: string;
  api?: string;
  /** Advanced settings (pi provider-config shape). See change: add-provider-advanced-settings. */
  block?: ProviderBlock;
  /** Built-in provider id this entry copies: no discovery, models come from the base. */
  copyOf?: string;
  /** A copy's display name. */
  name?: string;
}

export interface CustomModelEntry {
  id: string;
  provider: string;
  api?: string;
  baseUrl?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  /** Native per-model thinking-level override table (pi 0.72+). See change: honor-native-models-json-metadata. */
  thinkingLevelMap?: Record<string, unknown>;
  /** Opaque runtime request-formatting hints. Carried for proxy routing; NEVER emitted over /api/models. See change: honor-native-models-json-metadata. */
  compat?: Record<string, unknown>;
  /** Arbitrary OpenAI-compatible sampling params (pi 0.84.0). Opaque passthrough. See change: update-pi-core-0-84-adopt-apis. */
  samplingParams?: Record<string, unknown>;
  /** Per-thinking-level sampling params (pi 1.1.0). Opaque passthrough. See change: update-pi-core-1-1-adopt-apis. */
  samplingParamsByThinkingLevel?: Record<string, Record<string, unknown>>;
  cost?: { input: number; output: number; cacheRead?: number; cacheWrite?: number };
  input?: string[];
  headers?: Record<string, string>;
  /**
   * Provenance of the capability fields, weakest adopted tier first:
   * `"catalog"` = user-authored native `models.json`; `"endpoint"` = every
   * projected field came from the provider's advertised metadata;
   * `"fallback"` = at least one field is an api-typed floor.
   * See change: fix-custom-provider-model-metadata (design D6).
   */
  metadataSource?: "catalog" | "endpoint" | "fallback";
  /** Routable over an OAuth credential. Default true when absent. See change: filter-oauth-incompatible-models. */
  oauthCompatible?: boolean;
}

export interface InternalRegistryDeps {
  readProviders: () => Record<string, CustomProviderEntry>;
  readModels: () => CustomModelEntry[];
  readAuth: () => Record<string, any>;
  /**
   * Discover models for every custom provider in `providers.json#providers`
   * (live `/v1/models` fetch). Optional so tests can inject a fake; when
   * absent the registry only exposes built-in + `readModels()` models.
   * See change: add-agent-role-model-tools.
   */
  discoverCustomProviders?: (
    providers: Record<string, CustomProviderEntry>,
  ) => Promise<CustomModelEntry[]>;
  /**
   * Every raw provider block of `models.json` (shared reader, pi syntax). Read on
   * each `refresh()`/`loadBlocks()`, validated per block (pi's two layers); a failing
   * block is skipped with a registry error. Optional: absent → no blocks.
   * See change: add-provider-advanced-settings (D4).
   */
  readBlocks?: () => Record<string, ProviderBlock> | Promise<Record<string, ProviderBlock>>;
  /** Environment `$NAME` resolves from. Default `process.env`; test seam. */
  env?: NodeJS.ProcessEnv;
}

/** Why a model is listed in diagnostics but not routable. */
export type ExcludedReason = null | "no-credential" | "oauth-incompatible" | "command_value";

/**
 * Escape a resolved literal for pi's config-value syntax. pi reads a
 * registered `apiKey` / header value as a TEMPLATE: a leading `!` runs a
 * shell command and `$NAME` interpolates the environment (and a failed
 * resolution echoes the value into its error). `$$` and `$!` are pi's escapes
 * for a literal `$` / `!`. See change: collapse-model-proxy-onto-modelruntime (D3).
 */
export function literalConfigValue(value: string): string {
  const escaped = value.replace(/\$/g, "$$$$");
  return escaped.startsWith("!") ? `$${escaped}` : escaped;
}

function literalHeaders(headers: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, literalConfigValue(String(v))]));
}

/** pi `ProviderModelConfig` projection of one merged custom model. */
function toRuntimeModel(m: any): Record<string, unknown> {
  return {
    id: m.id,
    name: m.name ?? m.id,
    api: m.api,
    ...(m.baseUrl ? { baseUrl: m.baseUrl } : {}),
    reasoning: m.reasoning ?? false,
    input: m.input ?? ["text"],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...(m.cost ?? {}) },
    contextWindow: m.contextWindow,
    maxTokens: m.maxTokens,
    ...(m.headers ? { headers: literalHeaders(m.headers) } : {}),
    ...(m.thinkingLevelMap ? { thinkingLevelMap: m.thinkingLevelMap } : {}),
    ...(m.compat ? { compat: m.compat } : {}),
    ...(m.samplingParams ? { samplingParams: m.samplingParams } : {}),
    ...(m.samplingParamsByThinkingLevel ? { samplingParamsByThinkingLevel: m.samplingParamsByThinkingLevel } : {}),
  };
}

export class InternalRegistry {
  private runtime: RuntimeCatalogue;
  private authStorage: InternalAuthStorage;
  private deps: InternalRegistryDeps;
  private cachedModels: any[] | null = null;
  private cachedAllModels: any[] | null = null;
  /** Custom-provider models discovered from providers.json (Approach C). */
  private discoveredCustomModels: CustomModelEntry[] = [];
  /** Provider ids the runtime ships before any projection — the built-in set. */
  private builtinIds: ReadonlySet<string>;
  /** Projected custom providers: id → fingerprint of the registered config. */
  private registered = new Map<string, string>();
  /** Providers already reported as unprojectable (one log line each). */
  private reportedUnroutable = new Set<string>();
  /** Provider id → fingerprint of a config the runtime rejected: one log line, no per-lookup retry until the config changes. */
  private rejected = new Map<string, string>();
  /** Valid `models.json` blocks (both pi layers passed) from the last `loadBlocks()`. */
  private blocks: Record<string, ProviderBlock> = {};
  /** Blocks skipped by validation or composition, with pi's message. */
  private blockErrors: BlockError[] = [];
  /** Built-in provider projections (auth-side block fields), tracked apart from `registered` (custom). id → fingerprint. */
  private registeredBuiltin = new Map<string, string>();
  /** Built-in provider id → fingerprint of an auth-side config the runtime rejected. */
  private rejectedBuiltin = new Map<string, string>();
  /** Providers whose block holds a `!command` header / `apiKey`, and models whose own headers do. See `command_value`. */
  private commandHeaderProviders = new Set<string>();
  private commandKeyProviders = new Set<string>();
  private commandModels = new Set<string>();
  /** Copy id → provider-level config (base auth fields overlaid by the copy block), from the last `getAllModels()`. */
  private copyConfigs = new Map<string, { headers?: Record<string, string>; authHeader?: boolean }>();

  constructor(runtime: RuntimeCatalogue, authStorage: InternalAuthStorage, deps: InternalRegistryDeps) {
    this.runtime = runtime;
    this.authStorage = authStorage;
    this.deps = deps;
    this.builtinIds = new Set(runtime.getProviders().map((p) => p.id));
  }

  /** Provider ids pi ships before any projection (the built-in set). */
  getBuiltinIds(): ReadonlySet<string> {
    return this.builtinIds;
  }

  /**
   * Models with valid auth (api_key or oauth) in auth.json.
   */
  async getAvailable(): Promise<any[]> {
    // Re-project on every lookup (fingerprint-checked, so a no-op when
    // unchanged): an edited or removed custom key takes effect on the next
    // request, as when the key was read per request — for routing AND, by
    // dropping the filtered cache on any projection change, for listing.
    // See change: collapse-model-proxy-onto-modelruntime (D3).
    if (this.cachedModels && !this.projectCustomProviders(this.getAllModels())) return this.cachedModels;
    const all = this.getAllModels();
    const auth = this.authNow();
    const filtered = all.filter((m: any) => this.canRouteModel(m, auth[m.provider]));
    this.cachedModels = filtered;
    return filtered;
  }

  async find(provider: string, modelId: string): Promise<any | null> {
    const available = await this.getAvailable();
    return available.find((m: any) => m.provider === provider && m.id === modelId) ?? null;
  }

  /**
   * Walk an ordered list of fully-qualified `provider/id`s, returning the first
   * entry present in `getAvailable()`. Bare labels (no provider) are skipped.
   * Returns null for an empty list or when none is available.
   * See change: fix-and-prefer-model-proxy-resolution.
   */
  async firstAvailable(preferred: string[]): Promise<any | null> {
    if (!preferred || preferred.length === 0) return null;
    const available = await this.getAvailable();
    for (const label of preferred) {
      const { provider, modelId } = parseModelId(label);
      if (!provider) continue;
      const m = available.find((x: any) => x.provider === provider && x.id === modelId);
      if (m) return m;
    }
    return null;
  }

  async getApiKeyAndHeaders(model: any, signal?: AbortSignal): Promise<{ apiKey: string; headers: Record<string, string> }> {
    return this.authStorage.getApiKeyAndHeaders(model, signal);
  }

  /**
   * Providers holding an OAuth credential the runtime cannot refresh (no
   * `auth.oauth`). Diagnostics only. See change: collapse-model-proxy-onto-modelruntime (D5).
   */
  getMissingOAuthProviders(): string[] {
    return this.authStorage.getMissingOAuthProviders();
  }

  async refresh(): Promise<void> {
    this.cachedModels = null;
    this.cachedAllModels = null;
    await this.loadBlocks();
    await this.discover();
    // Re-project eagerly so a removed custom provider / field leaves the
    // runtime now, not at the next listing. See change: collapse-model-proxy-onto-modelruntime (D3).
    this.getAllModels();
  }

  /**
   * Re-read `models.json` blocks and validate each (pi's two layers). A failing
   * block is skipped (the bare built-in stays) and reported by `getBlockErrors()`;
   * a missing validator skips every block (fail closed). Invalidates the caches.
   */
  async loadBlocks(): Promise<void> {
    this.blockErrors = [];
    this.blocks = {};
    this.cachedModels = null;
    this.cachedAllModels = null;
    if (!this.deps.readBlocks) return;
    let raw: Record<string, ProviderBlock>;
    try {
      raw = await this.deps.readBlocks();
    } catch (err) {
      console.warn(`[model-proxy] models.json blocks unreadable: ${(err as Error)?.message ?? "unknown error"}`);
      return;
    }
    try {
      const { valid, errors } = await validateProviderBlocks(raw, (id) => this.builtinIds.has(id));
      this.blocks = valid;
      this.blockErrors = errors;
    } catch (err) {
      if (!(err instanceof ValidatorMissingError)) throw err;
      this.blockErrors = Object.keys(raw).map((provider) => ({ provider, message: `validator_missing: ${err.message}` }));
    }
    for (const e of this.blockErrors) {
      console.warn(`[model-proxy] models.json block "${e.provider}" skipped: ${e.message.split("\n")[0]}`);
    }
  }

  /** Registry errors: blocks skipped by validation or composition. Never holds a value. */
  getBlockErrors(): BlockError[] {
    return [...this.blockErrors];
  }

  /**
   * api_key credentials implied by blocks holding a resolvable (non-command) `apiKey`.
   * Stored credentials win: callers spread these UNDER `auth.json`.
   */
  getBlockCreds(): Record<string, { type: "api_key"; key: string }> {
    const out: Record<string, { type: "api_key"; key: string }> = {};
    const env = this.deps.env ?? process.env;
    for (const [id, block] of Object.entries(this.blocks)) {
      if (typeof block.apiKey !== "string") continue;
      const r = resolveBlockValue(block.apiKey, env);
      if (r.kind === "value" && r.value) out[id] = { type: "api_key", key: r.value };
    }
    return out;
  }

  private authNow(): Record<string, any> {
    const own = { ...this.getBlockCreds(), ...this.deps.readAuth() };
    return { ...this.sharedCopyCreds(own), ...own };
  }

  /** Copies of a built-in (ids outside the built-in set) with their base id. */
  private copyEntries(): Array<[string, CustomProviderEntry, string]> {
    const out: Array<[string, CustomProviderEntry, string]> = [];
    for (const [id, e] of Object.entries(this.deps.readProviders())) {
      if (e?.copyOf && !this.builtinIds.has(id) && this.builtinIds.has(e.copyOf)) out.push([id, e, e.copyOf]);
    }
    return out;
  }

  /** api_key credentials key-less copies share from their base (for the auth storage's extra creds). */
  getSharedCopyCreds(): Record<string, { type: "api_key"; key: string }> {
    return this.sharedCopyCreds({ ...this.getBlockCreds(), ...this.deps.readAuth() });
  }

  /** A key-less copy shares its base's usable (non-command) api_key credential. */
  private sharedCopyCreds(auth: Record<string, any>): Record<string, { type: "api_key"; key: string }> {
    const out: Record<string, { type: "api_key"; key: string }> = {};
    for (const [id, e, base] of this.copyEntries()) {
      if (e.apiKey) continue;
      const c = auth[base];
      if (c?.type === "api_key" && typeof c.key === "string" && c.key && !c.key.startsWith("!")) {
        out[id] = { type: "api_key", key: c.key };
      }
    }
    return out;
  }

  /**
   * Discover custom-provider models from providers.json and cache them.
   * No-op when no `discoverCustomProviders` dep is supplied. Invalidates the
   * model caches so the next `getAllModels()` merges the fresh set.
   * See change: add-agent-role-model-tools.
   */
  async discover(): Promise<void> {
    if (!this.deps.discoverCustomProviders) return;
    try {
      this.discoveredCustomModels = await this.deps.discoverCustomProviders(this.deps.readProviders());
    } catch {
      this.discoveredCustomModels = [];
    }
    this.cachedModels = null;
    this.cachedAllModels = null;
  }

  /** All models regardless of auth state (diagnostics). */
  getAll(): any[] {
    return this.getAllModels();
  }

  /**
   * All models annotated with the reason each is excluded from getAvailable().
   * null = included; "no-credential" = provider has no usable credential;
   * "oauth-incompatible" = only an OAuth credential and model flagged
   * oauthCompatible:false. Diagnostics only. See change: filter-oauth-incompatible-models.
   */
  getAllAnnotated(): Array<{ model: any; excludedReason: ExcludedReason }> {
    const all = this.getAllModels();
    const auth = this.authNow();
    return all.map((model: any) => {
      let excludedReason: ExcludedReason = null;
      if (!this.hasAuth(model.provider, auth)) {
        excludedReason = this.commandKeyProviders.has(model.provider) ? "command_value" : "no-credential";
      } else if (this.needsCommand(model)) {
        excludedReason = "command_value";
      } else if (!this.canRouteModel(model, auth[model.provider])) {
        excludedReason = "oauth-incompatible";
      }
      return { model, excludedReason };
    });
  }

  // ── Private ─────────────────────────────────────────────────────────

  private getAllModels(): any[] {
    if (this.cachedAllModels) return this.cachedAllModels;

    const models: any[] = [];

    // 1. Built-in models from the runtime (shallow-copied so we can annotate
    //    oauthCompatible without mutating the runtime's shared model objects).
    //    A built-in's own `models.json` block is applied first (auth-side → pi,
    //    model-side here, in pi's order). See change: add-provider-advanced-settings (D4).
    const composed = this.composeBuiltinBlocks();
    this.projectBuiltinBlocks(composed);
    for (const provider of this.builtinIds) {
      try {
        const list = composed.get(provider)?.models ?? this.runtime.getModels(provider);
        for (const model of list) {
          models.push({ ...model, oauthCompatible: !isOauthIncompatible(provider, model.id) });
        }
      } catch {
        // Provider may not have models registered
      }
    }

    // 1b. Copies of a built-in: the base's effective models (after its own block) stripped of
    //     `baseUrl`/`headers`, then the copy block applied. See change: add-provider-advanced-settings (D7).
    models.push(...this.composeCopies(composed));

    // 2. Custom-provider models — field-level outer join on `provider/id`.
    //    Routing (`baseUrl`, `api`, `oauthCompatible`) comes from live
    //    `/v1/models` discovery; capabilities (`contextWindow`, `maxTokens`,
    //    `reasoning`, `thinkingLevelMap`, `compat`, `input`, `cost`) come from
    //    the user-authored native `models.json` and WIN on overlap. Capability
    //    precedence is per field, first hit wins: native `models.json` →
    //    endpoint-advertised → api-typed floor — the last two already resolved
    //    inside the discovery entry, so the `??` chain below expresses the whole
    //    ladder. Native-only entries still surface (outer join, routing from
    //    providers.json); a discovered entry keeps api-typed floors only for the
    //    fields its provider did not advertise. A native
    //    `models.json` entry NEVER overrides `oauthCompatible` (the native
    //    format has no such field — defaulting it true would bypass the
    //    OAuth-incompat filter). See change: honor-native-models-json-metadata.
    const customProviders = this.deps.readProviders();
    const discoveredByKey = new Map<string, CustomModelEntry>();
    for (const d of this.discoveredCustomModels) discoveredByKey.set(`${d.provider}/${d.id}`, d);
    const nativeByKey = new Map<string, CustomModelEntry>();
    const failed = new Set(this.blockErrors.map((e) => e.provider));
    for (const n of this.deps.readModels()) {
      if (!failed.has(n.provider)) nativeByKey.set(`${n.provider}/${n.id}`, n);
    }

    for (const key of new Set([...discoveredByKey.keys(), ...nativeByKey.keys()])) {
      const routing = discoveredByKey.get(key); // discovery = routing authority (+ fallback floors)
      const caps = nativeByKey.get(key); // native models.json = capabilities (win)
      const base = (routing ?? caps) as CustomModelEntry;
      const provider = base.provider;
      const id = base.id;
      const providerEntry = customProviders[provider];
      const block = this.blocks[provider];
      const baseUrl = routing?.baseUrl || providerEntry?.baseUrl || caps?.baseUrl || block?.baseUrl || "";
      const api = routing?.api || providerEntry?.api || caps?.api || block?.api || "openai-completions";

      const headers = caps?.headers ?? routing?.headers;
      // Provenance by WEAKEST adopted tier over the projected capability
      // fields. Native supplies every one → "catalog"; otherwise at least one
      // field comes from discovery, whose own stamp is already the weakest tier
      // across the endpoint's fields. See change: fix-custom-provider-model-metadata.
      const nativeCoversAll =
        caps?.contextWindow !== undefined &&
        caps?.maxTokens !== undefined &&
        caps?.reasoning !== undefined &&
        caps?.input !== undefined;
      const metadataSource: "catalog" | "endpoint" | "fallback" = nativeCoversAll
        ? "catalog"
        : (routing?.metadataSource ?? "fallback");
      const model: any = {
        id,
        name: id,
        api,
        provider,
        baseUrl,
        reasoning: caps?.reasoning ?? routing?.reasoning ?? false,
        input: caps?.input ?? routing?.input ?? ["text"],
        cost: caps?.cost ?? routing?.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
        contextWindow: caps?.contextWindow ?? routing?.contextWindow ?? 128000,
        maxTokens: caps?.maxTokens ?? routing?.maxTokens ?? 8192,
        // oauthCompatible is a ROUTING field: from discovery when the model was
        // discovered, else the native-only entry's own value (default true).
        // Never taken from native to override a discovered value.
        oauthCompatible: routing ? (routing.oauthCompatible ?? true) : (caps?.oauthCompatible ?? true),
        metadataSource,
        ...(caps?.thinkingLevelMap ? { thinkingLevelMap: caps.thinkingLevelMap } : {}),
        ...(caps?.compat ? { compat: caps.compat } : {}),
        // pi 0.84.0 advanced custom-model sampling. Omitted when absent, so an
        // older pi sees exactly the pre-0.84 model shape.
        ...(caps?.samplingParams ? { samplingParams: caps.samplingParams } : {}),
        ...(caps?.samplingParamsByThinkingLevel
          ? { samplingParamsByThinkingLevel: caps.samplingParamsByThinkingLevel }
          : {}),
        ...(headers ? { headers } : {}),
      };
      models.push(model);
    }

    // Dedup by fully-qualified `provider/id`, keeping the FIRST occurrence.
    // Push order above encodes precedence: built-in → merged-custom (each
    // custom fqid already unique post-merge). Guarantees at most one entry per
    // fqid and makes `find` deterministic by design, so a custom `models.json`
    // entry authored under a built-in provider name never overrides the
    // built-in. See change: fix-and-prefer-model-proxy-resolution.
    const seen = new Set<string>();
    const deduped: any[] = [];
    for (const m of models) {
      const fqid = `${m.provider}/${m.id}`;
      if (seen.has(fqid)) continue;
      seen.add(fqid);
      deduped.push(m);
    }

    this.cachedAllModels = deduped;
    this.projectCustomProviders(deduped);
    return deduped;
  }

  /**
   * Models of every copy, same input → same copy as the bridge: base effective models without
   * `baseUrl`/`headers`; endpoint = copy `block.baseUrl`, else the base's effective one; provider
   * headers/authHeader = base block auth fields overlaid by the copy block. A key-less copy whose
   * shared key is a command gets exclusion reason `command_value`.
   */
  private composeCopies(composed: Map<string, BlockModelsResult>): any[] {
    this.copyConfigs.clear();
    const out: any[] = [];
    const env = this.deps.env ?? process.env;
    const auth = { ...this.getBlockCreds(), ...this.deps.readAuth() };
    const shared = this.sharedCopyCreds(auth);
    for (const [id, entry, base] of this.copyEntries()) {
      try {
        const baseModels: any[] = [...(composed.get(base)?.models ?? this.runtime.getModels(base))];
        if (baseModels.length === 0) continue;
        const block: ProviderBlock = entry.block ?? {};
        const baseAuth = this.blocks[base] ? authSideConfig(this.blocks[base], env) : undefined;
        const copyAuth = authSideConfig(block, env);
        const headers = { ...(baseAuth?.headers ?? {}), ...(copyAuth.headers ?? {}) };
        const authHeader = copyAuth.authHeader ?? baseAuth?.authHeader;
        this.copyConfigs.set(id, {
          ...(Object.keys(headers).length > 0 ? { headers } : {}),
          ...(typeof authHeader === "boolean" ? { authHeader } : {}),
        });
        if (baseAuth?.commandFields.some((f) => f.startsWith("headers.")) || copyAuth.commandFields.some((f) => f.startsWith("headers."))) {
          this.commandHeaderProviders.add(id);
        }
        const baseCred = auth[base];
        const sharedIsCommand =
          !entry.apiKey &&
          !shared[id] &&
          ((baseCred?.type === "api_key" && typeof baseCred.key === "string" && baseCred.key.startsWith("!")) || this.commandKeyProviders.has(base));
        if (sharedIsCommand) this.commandKeyProviders.add(id);

        const stripped = baseModels.map((m) => {
          const { baseUrl: _u, headers: _h, ...rest } = m;
          return { ...rest, provider: id };
        });
        const res = applyBlockToModels(id, stripped, { ...block, baseUrl: block.baseUrl ?? baseModels[0].baseUrl }, env);
        for (const m of res.commandModelIds) this.commandModels.add(`${id}/${m}`);
        for (const m of res.models) out.push({ ...m, provider: id, oauthCompatible: !isOauthIncompatible(base, m.id) });
      } catch (err) {
        const message = (err as Error)?.message ?? "unknown error";
        this.blockErrors.push({ provider: id, message });
        console.warn(`[model-proxy] copy "${id}" skipped: ${message.split("\n")[0]}`);
      }
    }
    return out;
  }

  /**
   * Compose each built-in's valid block onto the runtime's model copies (pi's order).
   * A block that cannot compose (pi's message) is skipped with a registry error — the
   * bare built-in stays. Also records which providers/models need a `!command`.
   */
  private composeBuiltinBlocks(): Map<string, BlockModelsResult> {
    const out = new Map<string, BlockModelsResult>();
    this.commandHeaderProviders.clear();
    this.commandKeyProviders.clear();
    this.commandModels.clear();
    const env = this.deps.env ?? process.env;
    for (const [id, block] of Object.entries(this.blocks)) {
      if (typeof block.apiKey === "string" && block.apiKey.startsWith("!")) this.commandKeyProviders.add(id);
      if (!this.builtinIds.has(id)) continue;
      try {
        const res = applyBlockToModels(id, this.runtime.getModels(id), block, env);
        out.set(id, res);
        for (const m of res.commandModelIds) this.commandModels.add(`${id}/${m}`);
        const auth = authSideConfig(block, env);
        if (auth.commandFields.some((f) => f.startsWith("headers."))) this.commandHeaderProviders.add(id);
      } catch (err) {
        const message = (err as Error)?.message ?? "unknown error";
        this.blockErrors.push({ provider: id, message });
        console.warn(`[model-proxy] models.json block "${id}" skipped: ${message.split("\n")[0]}`);
      }
    }
    return out;
  }

  /**
   * Register each composed built-in block's auth-side fields on the runtime; unregister
   * a built-in whose block is gone or was skipped (back to the bare built-in). Tracked in
   * `registeredBuiltin`, apart from the custom projections in `registered`.
   */
  private projectBuiltinBlocks(composed: Map<string, BlockModelsResult>): void {
    const { registerProvider, unregisterProvider } = this.runtime;
    if (!registerProvider || !unregisterProvider) return;
    const env = this.deps.env ?? process.env;
    const desired = new Map<string, ReturnType<typeof authSideConfig>>();
    for (const id of composed.keys()) desired.set(id, authSideConfig(this.blocks[id], env));

    for (const id of [...this.rejectedBuiltin.keys()]) if (!desired.has(id)) this.rejectedBuiltin.delete(id);
    for (const id of [...this.registeredBuiltin.keys()]) {
      if (desired.has(id)) continue;
      this.registeredBuiltin.delete(id);
      try {
        unregisterProvider.call(this.runtime, id);
      } catch (err) {
        console.warn(`[model-proxy] built-in provider "${id}" unregister failed: ${(err as Error)?.message ?? "unknown error"}`);
      }
    }
    for (const [id, side] of desired) {
      const { commandFields, unsetFields, ...config } = side;
      for (const f of unsetFields) {
        console.warn(`[model-proxy] models.json block "${id}": ${f} references an unset environment variable; not applied`);
      }
      const fingerprint = JSON.stringify(config);
      if (this.registeredBuiltin.get(id) === fingerprint || this.rejectedBuiltin.get(id) === fingerprint) continue;
      try {
        if (this.registeredBuiltin.has(id)) unregisterProvider.call(this.runtime, id);
        this.registeredBuiltin.delete(id);
        if (Object.keys(config).length === 0) continue; // nothing auth-side (e.g. models-only block)
        registerProvider.call(this.runtime, id, config);
        this.registeredBuiltin.set(id, fingerprint);
        this.rejectedBuiltin.delete(id);
      } catch (err) {
        this.rejectedBuiltin.set(id, fingerprint);
        console.warn(`[model-proxy] built-in provider "${id}" block registration failed: ${(err as Error)?.message ?? "unknown error"}`);
      }
    }
  }

  /**
   * Project the merged non-built-in providers onto the runtime so
   * `streamSimple` can route them. A changed provider is UNREGISTERED first
   * (`registerProvider` merges, so a plain re-register would keep removed
   * fields such as an `apiKey`); a removed one is unregistered. A provider
   * with no resolvable api key (e.g. an unset `$ENV`) is skipped before
   * registration — still listed per the auth rules, not routable.
   * See change: collapse-model-proxy-onto-modelruntime (D3).
   */
  /** Returns whether the projected provider set changed. */
  private projectCustomProviders(models: any[]): boolean {
    const { registerProvider, unregisterProvider } = this.runtime;
    if (!registerProvider || !unregisterProvider) return false;
    const desired = this.desiredProjection(models);
    let changed = false;

    for (const id of [...this.rejected.keys()]) if (!desired.has(id)) this.rejected.delete(id);
    for (const id of [...this.registered.keys()]) {
      if (desired.has(id)) continue;
      changed = true;
      this.registered.delete(id);
      try {
        unregisterProvider.call(this.runtime, id);
      } catch (err) {
        console.warn(`[model-proxy] custom provider "${id}" unregister failed: ${(err as Error)?.message ?? "unknown error"}`);
      }
    }
    for (const [id, config] of desired) {
      const fingerprint = JSON.stringify(config);
      if (this.registered.get(id) === fingerprint || this.rejected.get(id) === fingerprint) continue;
      changed = true;
      try {
        if (this.registered.has(id)) unregisterProvider.call(this.runtime, id);
        this.registered.delete(id);
        registerProvider.call(this.runtime, id, config);
        this.registered.set(id, fingerprint);
        this.rejected.delete(id);
      } catch (err) {
        this.rejected.set(id, fingerprint);
        console.warn(`[model-proxy] custom provider "${id}" registration failed: ${(err as Error)?.message ?? "unknown error"}`);
      }
    }
    return changed;
  }

  /** Non-built-in providers of the merged catalogue that hold a resolvable api key → their runtime config. */
  private desiredProjection(models: any[]): Map<string, RuntimeProviderConfig> {
    const byProvider = new Map<string, any[]>();
    for (const m of models) {
      if (this.builtinIds.has(m.provider)) continue;
      byProvider.set(m.provider, [...(byProvider.get(m.provider) ?? []), m]);
    }

    const auth = this.authNow();
    const desired = new Map<string, RuntimeProviderConfig>();
    for (const [id, list] of byProvider) {
      const cred = auth[id];
      const key = cred?.type === "api_key" && typeof cred.key === "string" ? cred.key : "";
      if (!key) {
        this.reportUnroutable(id);
        continue;
      }
      this.reportedUnroutable.delete(id);
      const copy = this.copyConfigs.get(id);
      desired.set(id, {
        ...(list[0].baseUrl ? { baseUrl: list[0].baseUrl } : {}),
        api: list[0].api,
        apiKey: literalConfigValue(key),
        ...(copy?.headers ? { headers: copy.headers } : {}),
        ...(typeof copy?.authHeader === "boolean" ? { authHeader: copy.authHeader } : {}),
        models: list.map(toRuntimeModel),
      });
    }
    return desired;
  }

  /** One log line per unprojectable provider; names the provider only, never a key. */
  private reportUnroutable(id: string): void {
    if (this.reportedUnroutable.has(id)) return;
    this.reportedUnroutable.add(id);
    console.warn(`[model-proxy] custom provider "${id}" has no resolvable API key; not registered for routing`);
  }

  /** The model's request needs a `!command` header the server never runs. */
  private needsCommand(model: any): boolean {
    return this.commandHeaderProviders.has(model.provider) || this.commandModels.has(`${model.provider}/${model.id}`);
  }

  private hasAuth(provider: string, auth: Record<string, any>): boolean {
    const cred = auth[provider];
    if (!cred) return false;
    if (cred.type === "api_key" && cred.key) return true;
    if (cred.type === "oauth" && (cred.access || cred.refresh)) return true;
    return false;
  }

  /**
   * Can the given provider credential route this model?
   * api_key routes everything; oauth routes only when the model is not flagged
   * OAuth-incompatible (oauthCompatible !== false). See change: filter-oauth-incompatible-models, design §D1.
   */
  private canRouteModel(model: any, cred: any): boolean {
    if (!cred) return false;
    if (this.needsCommand(model)) return false;
    if (cred.type === "api_key" && cred.key) return true;
    if (cred.type === "oauth" && (cred.access || cred.refresh)) {
      return model.oauthCompatible !== false;
    }
    return false;
  }
}
