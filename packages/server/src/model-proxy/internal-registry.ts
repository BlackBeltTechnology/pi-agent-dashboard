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
 * Global package provider registrations (`deps.packageProviders`) are reconciled
 * in the same pass under the name guard and the command rule; the registry is
 * the only writer of the runtime's provider map.
 *
 * See changes: add-dashboard-model-proxy (design §1), collapse-model-proxy-onto-modelruntime (D3, D5),
 * package-registered-provider-loading (D4, D5).
 */
import { parseModelId } from "@blackbelt-technology/pi-dashboard-shared/model-id.js";
import type {
  PackageProviderOwnerKind,
  PackageProviderWarning,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { InternalAuthStorage } from "./internal-auth-storage.js";
import { applyBlockToModels, authSideConfig, type BlockModelsResult, literalConfigValue, resolveBlockValue } from "./models-block-apply.js";
import { isOauthIncompatible } from "./oauth-compat.js";
import type {
  NativeProviderLike,
  PackageGroupSnapshot,
  PackageProviderApplyState,
  PackageProviderConfig,
  PackageProviderRegistry,
  PackageProviderSource,
} from "./package-provider-contract.js";
import { type BlockError, ValidatorMissingError, validateProviderBlocks } from "./pi-models-validator.js";
import type { RuntimeProviderConfig, ServerModelRuntime } from "./server-model-runtime.js";

/**
 * The runtime slice the registry reads. `registerProvider` /
 * `unregisterProvider` are optional so catalogue-only fakes stay valid; without
 * them custom providers are listed but not projected.
 */
export type RuntimeCatalogue = Pick<ServerModelRuntime, "getProviders" | "getModels"> &
  Partial<
    Pick<ServerModelRuntime, "registerProvider" | "unregisterProvider" | "getAllModels" | "getError" | "registerNativeProvider" | "hasConfiguredAuth">
  >;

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
  /**
   * True when `contextWindow` was SYNTHESIZED (a floor/default, not a configured or
   * advertised value). Internal: never projected to `/api/models`. A defaulted window
   * never feeds a session's context window. See change: authoritative-context-window (D5).
   */
  contextWindowDefaulted?: boolean;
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
  /**
   * Global package provider registrations (the loader). Read on every reconcile.
   * Optional: absent → no package providers. See change: package-registered-provider-loading (D4).
   */
  packageProviders?: PackageProviderSource;
}

/** Owner label reported in a `name_taken` warning for a dashboard-owned name. */
const DASHBOARD_OWNER_LABEL: Record<Exclude<PackageProviderOwnerKind, "package">, string> = {
  builtin: "built-in",
  providers_json: "providers.json",
  models_json: "models.json",
};

/** First header whose value is a `!command`, as `<prefix><name>`. */
function commandHeader(headers: unknown, prefix: string): string | undefined {
  if (!headers || typeof headers !== "object") return undefined;
  for (const [k, v] of Object.entries(headers as Record<string, unknown>)) {
    if (typeof v === "string" && v.startsWith("!")) return `${prefix}${k}`;
  }
  return undefined;
}

/** First model header holding a `!command`, as `models.<id>.headers.<name>`. */
function commandModelHeader(models: readonly any[] | undefined): string | undefined {
  for (const m of models ?? []) {
    const f = commandHeader(m?.headers, `models.${m?.id}.headers.`);
    if (f) return f;
  }
  return undefined;
}

/** Field of a package config that would make pi run a command (`apiKey`, provider or model header). */
function packageCommandField(config: PackageProviderConfig): string | undefined {
  if (typeof config.apiKey === "string" && config.apiKey.startsWith("!")) return "apiKey";
  return commandHeader(config.headers, "headers.") ?? commandModelHeader(config.models);
}

/** Same package config: same object, or same data and the same function members. */
function samePackageConfig(a: PackageProviderConfig, b: PackageProviderConfig): boolean {
  if (a === b) return true;
  return a.refreshModels === b.refreshModels && a.oauth === b.oauth && JSON.stringify(a) === JSON.stringify(b);
}

/** Same package entry: configs compare by value, native providers by object identity (D15). */
function samePackageEntry(a: DesiredPackage, b: DesiredPackage): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind === "native" ? a.provider === b.provider : samePackageConfig(a.config, b.config);
}

function dropKeysNotIn(map: Map<string, unknown>, keep: ReadonlyMap<string, unknown>): void {
  for (const k of [...map.keys()]) if (!keep.has(k)) map.delete(k);
}

interface PackageHolder {
  groupId: string;
  label: string;
  config: PackageProviderConfig;
  /** Set for a complete provider object; wins over a config registration of the same name in the group. */
  native?: NativeProviderLike;
}

/** Name → groups registering it (source order), each with its latest registration. */
function packageHolders(groups: readonly PackageGroupSnapshot[]): Map<string, PackageHolder[]> {
  const holders = new Map<string, PackageHolder[]>();
  for (const group of groups) {
    for (const { name, config, native } of group.registrations) {
      const list = holders.get(name) ?? [];
      const own = list.find((h) => h.groupId === group.groupId);
      if (own) {
        if (native || !own.native) {
          own.config = config;
          own.native = native;
        }
      } else list.push({ groupId: group.groupId, label: group.label, config, native });
      holders.set(name, list);
    }
  }
  return holders;
}

/** One desired package entry: a name + configuration registration, or a complete provider object. */
interface DesiredPackage {
  groupId: string;
  kind: "config" | "native";
  config: PackageProviderConfig;
  provider?: NativeProviderLike;
}

/** Why a model is listed in diagnostics but not routable. */
export type ExcludedReason = null | "no-credential" | "oauth-incompatible" | "command_value";

// `literalConfigValue` lives in the leaf `models-block-apply.ts` (no import cycle); re-exported for callers.
export { literalConfigValue } from "./models-block-apply.js";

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

export class InternalRegistry implements PackageProviderRegistry {
  private runtime: RuntimeCatalogue;
  private authStorage: InternalAuthStorage;
  private deps: InternalRegistryDeps;
  private cachedModels: any[] | null = null;
  private cachedAllModels: any[] | null = null;
  private cachedKinds: { chat: Set<string>; nonChat: Set<string> } | null = null;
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
  /** Package name → group holding it (first registrant, kept while it keeps registering the name). */
  private pkgOwners = new Map<string, string>();
  /** Package entries in effect on the runtime: name → config as given (the last good one), group, apply time. */
  private pkgApplied = new Map<string, DesiredPackage & { at: string }>();
  /** Package configs pi rejected: name → config + pi's message; not retried until the config changes. */
  private pkgRejected = new Map<string, { entry: DesiredPackage; error: string }>();
  /** Package configs whose refreshed models carry a `!command` header: name → config + field. */
  private pkgRefreshCommand = new Map<string, { config: PackageProviderConfig; field: string }>();
  /** Per-name outcome of the last reconcile. */
  private pkgStates: PackageProviderApplyState[] = [];

  constructor(runtime: RuntimeCatalogue, authStorage: InternalAuthStorage, deps: InternalRegistryDeps) {
    this.runtime = runtime;
    this.authStorage = authStorage;
    this.deps = deps;
    this.builtinIds = new Set(runtime.getProviders().map((p) => p.id));
  }

  /**
   * Model ids pi's built-in catalogue knows as chat vs decision/image-only models.
   * Read-only; other model types are ignored. See change: fix-completion-test-model-types.
   */
  getCatalogueModelKinds(): { chat: ReadonlySet<string>; nonChat: ReadonlySet<string> } {
    if (this.cachedKinds) return this.cachedKinds;
    const chat = new Set<string>();
    const nonChat = new Set<string>();
    if (typeof this.runtime.getAllModels === "function") {
      for (const provider of this.builtinIds) {
        let list: readonly any[] = [];
        try {
          list = this.runtime.getAllModels(provider);
        } catch {
          // Provider may not have models registered
        }
        for (const m of list) {
          const type = m?.type;
          if (type === "classifier" || type === "image") nonChat.add(String(m.id));
          else if (type === undefined || type === "chat") chat.add(String(m.id));
        }
      }
    }
    this.cachedKinds = { chat, nonChat };
    return this.cachedKinds;
  }

  /** Provider ids pi ships before any projection (the built-in set). */
  getBuiltinIds(): ReadonlySet<string> {
    return this.builtinIds;
  }

  /**
   * Recompute the desired map (dashboard providers first, then package registrations
   * under the name guard and the command rule) and apply it. Drops both model caches.
   * See change: package-registered-provider-loading (D4).
   */
  reconcilePackages(): void {
    this.cachedModels = null;
    this.cachedAllModels = null;
    this.cachedKinds = null;
    this.getAllModels();
  }

  getPackageApplyStates(): readonly PackageProviderApplyState[] {
    return this.pkgStates;
  }

  getAppliedPackageProviderIds(): ReadonlySet<string> {
    return new Set(this.pkgApplied.keys());
  }

  /**
   * Lookup, read once per call, of names the server already knows: built-in, `providers.json`,
   * `models.json` or registered by a global-load group. A catalogue id outside it is a
   * session-reported (folder) provider. See change: package-registered-provider-loading (D6).
   */
  knownProviderLookup(): (name: string) => boolean {
    const owner = this.dashboardOwners();
    const loaderNames = new Set(
      (this.deps.packageProviders?.getGroups() ?? []).flatMap((g) => g.registrations.map((r) => r.name)),
    );
    return (name) => owner(name) !== undefined || loaderNames.has(name);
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

  async getApiKeyAndHeaders(model: any, signal?: AbortSignal): Promise<{ apiKey: string; headers: Record<string, string>; baseUrl?: string }> {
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
    this.cachedKinds = null;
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
    this.cachedKinds = null;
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

  /**
   * api_key credentials of applied package providers whose registered `apiKey` resolves
   * (`$NAME`, `${NAME}` with every variable set, or a literal). Stored credentials win:
   * spread UNDER `auth.json`. See change: package-registered-provider-loading (D5).
   */
  private packageCreds(): Record<string, { type: "api_key"; key: string }> {
    const out: Record<string, { type: "api_key"; key: string }> = {};
    const env = this.deps.env ?? process.env;
    for (const [name, { kind, config }] of this.pkgApplied) {
      if (kind === "native" || typeof config.apiKey !== "string") continue;
      const r = resolveBlockValue(config.apiKey, env);
      if (r.kind === "value" && r.value) out[name] = { type: "api_key", key: r.value };
    }
    return out;
  }

  /**
   * A native package provider that reports itself configured (its own `resolve`) counts as an
   * `api_key`-kind credential for kind filtering. Read live from the runtime, never cached; the
   * marker is a label, not a key, and is never used for a request.
   */
  private nativeConfiguredCreds(): Record<string, { type: "api_key"; key: string }> {
    const out: Record<string, { type: "api_key"; key: string }> = {};
    const has = this.runtime.hasConfiguredAuth;
    if (!has) return out;
    for (const [name, { kind }] of this.pkgApplied) {
      if (kind !== "native") continue;
      try {
        if (has.call(this.runtime, name)) out[name] = { type: "api_key", key: "(resolved by the package)" };
      } catch {
        // provider threw while checking: not configured
      }
    }
    return out;
  }

  private authNow(): Record<string, any> {
    const own = { ...this.packageCreds(), ...this.nativeConfiguredCreds(), ...this.getBlockCreds(), ...this.deps.readAuth() };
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
    this.cachedKinds = null;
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

    // Package entries the dashboard now owns leave the runtime BEFORE the projections
    // below register over them (`registerProvider` merges). See change: package-registered-provider-loading (D4.2).
    const desiredPackages = this.planPackages();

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
        // Per field: native value → not defaulted; else the discovery entry's own marker;
        // else this 128000 is synthesized. See change: authoritative-context-window (D5).
        contextWindowDefaulted:
          caps?.contextWindow != null
            ? false
            : routing?.contextWindow != null
              ? (routing.contextWindowDefaulted ?? false)
              : true,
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

    this.projectCustomProviders(deduped);

    // 3. Package providers, applied after the dashboard projections (one pass: a name an
    //    owner just released is applied here). Listed from the runtime's composed models.
    this.applyPackages(desiredPackages);
    deduped.push(...this.packageModels(seen));

    this.cachedAllModels = deduped;
    return deduped;
  }

  /** Models of applied package providers as the runtime composed them, minus fqids in `seen` (added to it). */
  private packageModels(seen: Set<string>): any[] {
    const out: any[] = [];
    for (const name of this.pkgApplied.keys()) {
      let list: readonly any[] = [];
      try {
        list = this.runtime.getModels(name);
      } catch {
        // provider without models
      }
      for (const m of list) {
        if (seen.has(`${name}/${m.id}`)) continue;
        seen.add(`${name}/${m.id}`);
        out.push({ ...m, provider: name });
      }
    }
    return out;
  }

  /** Lookup of the dashboard-side owner of a name (built-in, providers.json, models.json), read once per pass. */
  private dashboardOwners(): (name: string) => Exclude<PackageProviderOwnerKind, "package"> | undefined {
    const providers = this.deps.readProviders();
    const modelsJson = new Set([
      ...Object.keys(this.blocks),
      ...this.blockErrors.map((e) => e.provider),
      ...this.deps.readModels().map((m) => m.provider),
    ]);
    return (name) => {
      if (this.builtinIds.has(name)) return "builtin";
      // `<builtin>-api` is the API-key twin row of a built-in: the Add key / Remove key routes
      // resolve the suffix, so a package may not hold such a name (D15).
      if (name.endsWith("-api") && this.builtinIds.has(name.slice(0, -4))) return "builtin";
      if (Object.hasOwn(providers, name)) return "providers_json";
      if (modelsJson.has(name)) return "models_json";
      return undefined;
    };
  }

  /**
   * Desired package entries: owner group per name (first registrant keeps it; source order
   * breaks ties), minus dashboard-owned names (`name_taken`) and command values
   * (`command_value`, incl. headers of models a `refreshModels` returned). Unregisters
   * applied entries no longer desired. Records non-applied states. Never runs a command.
   */
  private planPackages(): Map<string, DesiredPackage> {
    const holders = packageHolders(this.deps.packageProviders?.getGroups() ?? []);
    for (const map of [this.pkgOwners, this.pkgRejected, this.pkgRefreshCommand]) dropKeysNotIn(map, holders);

    const states: PackageProviderApplyState[] = [];
    const desired = new Map<string, DesiredPackage>();
    const dashboardOwner = holders.size > 0 ? this.dashboardOwners() : () => undefined;
    for (const [name, list] of holders) {
      const owner = list.find((h) => h.groupId === this.pkgOwners.get(name)) ?? list[0];
      this.pkgOwners.set(name, owner.groupId);
      const taken = { kind: "name_taken", ownerKind: "package", owner: owner.label } as const;
      for (const h of list) if (h !== owner) states.push({ name, groupId: h.groupId, applied: false, warning: taken });
      const entry: DesiredPackage = owner.native
        ? { groupId: owner.groupId, kind: "native", config: owner.config, provider: owner.native }
        : { groupId: owner.groupId, kind: "config", config: owner.config };
      this.forgetStaleMarks(name, entry);
      const warning = this.packageWarning(name, entry, dashboardOwner(name));
      if (warning) states.push({ name, groupId: owner.groupId, applied: false, warning });
      else desired.set(name, entry);
    }
    this.pkgStates = states;
    this.dropUndesiredPackages(desired);
    return desired;
  }

  /** Unregister applied package entries no longer desired (before the dashboard projections run). */
  private dropUndesiredPackages(desired: Map<string, DesiredPackage>): void {
    for (const name of [...this.pkgApplied.keys()]) {
      if (desired.has(name)) continue;
      this.pkgApplied.delete(name);
      this.unregisterPackage(name);
    }
  }

  /** Why the owner group's entry is not desired: a dashboard owner (`name_taken`) or a command value. */
  private packageWarning(
    name: string,
    entry: DesiredPackage,
    ownerKind: Exclude<PackageProviderOwnerKind, "package"> | undefined,
  ): PackageProviderWarning | undefined {
    if (ownerKind) return { kind: "name_taken", ownerKind, owner: DASHBOARD_OWNER_LABEL[ownerKind] };
    // The command rule is for configuration registrations; a native provider resolves in its own code.
    if (entry.kind === "native") return undefined;
    const field = packageCommandField(entry.config) ?? this.pkgRefreshCommand.get(name)?.field;
    return field ? { kind: "command_value", field } : undefined;
  }

  /**
   * Drop rejected / refresh-command marks of an older config; mark an applied entry whose
   * refreshed models (`refreshModels`) carry a `!command` header, like registered ones.
   */
  private forgetStaleMarks(name: string, entry: DesiredPackage): void {
    const rejected = this.pkgRejected.get(name);
    if (rejected && !samePackageEntry(rejected.entry, entry)) this.pkgRejected.delete(name);
    if (entry.kind === "native") {
      this.pkgRefreshCommand.delete(name);
      return;
    }
    const { config } = entry;
    const refreshCmd = this.pkgRefreshCommand.get(name);
    if (refreshCmd && !samePackageConfig(refreshCmd.config, config)) this.pkgRefreshCommand.delete(name);
    const applied = this.pkgApplied.get(name);
    if (!applied || applied.kind !== "config" || this.pkgRefreshCommand.has(name) || !samePackageConfig(applied.config, config)) return;
    const field = commandModelHeader(this.runtime.getModels(name));
    if (field) this.pkgRefreshCommand.set(name, { config, field });
  }

  /**
   * Apply desired package entries as given. A changed entry is unregistered then registered;
   * a `Provider "<id>":` line in `runtime.getError()` (or a throw) = rejected: unregister,
   * re-register the last good config, report `rejected`. Appends the desired names' states.
   */
  private applyPackages(desired: Map<string, DesiredPackage>): void {
    const { registerProvider, registerNativeProvider } = this.runtime;
    for (const [name, d] of desired) {
      const prev = this.pkgApplied.get(name);
      // A native counts as unchanged by object identity: a reconcile never re-registers it.
      const unchanged = prev && prev.groupId === d.groupId && samePackageEntry(prev, d);
      const knownBad = this.pkgRejected.get(name);
      // A custom projection holding the name (stale discovery) wins: never merge over it.
      if (this.registered.has(name)) {
        this.pkgStates.push({
          name,
          groupId: d.groupId,
          applied: false,
          warning: { kind: "name_taken", ownerKind: "providers_json", owner: DASHBOARD_OWNER_LABEL.providers_json },
        });
        continue;
      }
      const canApply = d.kind === "native" ? !!registerNativeProvider : !!registerProvider;
      if (canApply && !unchanged && !knownBad) this.applyPackage(name, d, prev);
      const cur = this.pkgApplied.get(name);
      const rejected = this.pkgRejected.get(name);
      this.pkgStates.push({
        name,
        groupId: d.groupId,
        applied: cur?.groupId === d.groupId,
        ...(cur ? { lastGoodAt: cur.at } : {}),
        ...(rejected ? { warning: { kind: "rejected", error: rejected.error } } : {}),
      });
    }
  }

  /** (Re-)register one changed package entry; on rejection restore the same group's last good config. */
  private applyPackage(name: string, d: DesiredPackage, prev: (DesiredPackage & { at: string }) | undefined): void {
    const restore = prev?.groupId === d.groupId ? prev : undefined;
    if (prev) this.unregisterPackage(name);
    this.pkgApplied.delete(name);
    const error = this.registerPackage(name, d);
    if (error === undefined) {
      this.pkgApplied.set(name, { ...d, at: new Date().toISOString() });
      return;
    }
    console.warn(`[model-proxy] package provider "${name}" rejected: ${error.split("\n")[0]}`);
    this.pkgRejected.set(name, { entry: d, error });
    this.unregisterPackage(name);
    if (!restore) return;
    if (this.registerPackage(name, restore) === undefined) this.pkgApplied.set(name, restore);
    else this.unregisterPackage(name);
  }

  /** Register a package entry as given (config, or the native provider object); returns pi's rejection message, or undefined when accepted. */
  private registerPackage(name: string, entry: DesiredPackage): string | undefined {
    try {
      if (entry.kind === "native") this.runtime.registerNativeProvider?.call(this.runtime, entry.provider as never);
      else this.runtime.registerProvider?.call(this.runtime, name, entry.config as RuntimeProviderConfig);
    } catch (err) {
      return (err as Error)?.message ?? "unknown error";
    }
    const prefix = `Provider "${name}":`;
    const line = (this.runtime.getError?.call(this.runtime) ?? "").split("\n\n").find((l) => l.startsWith(prefix));
    return line === undefined ? undefined : line.slice(prefix.length).trim();
  }

  private unregisterPackage(name: string): void {
    try {
      this.runtime.unregisterProvider?.call(this.runtime, name);
    } catch (err) {
      console.warn(`[model-proxy] package provider "${name}" unregister failed: ${(err as Error)?.message ?? "unknown error"}`);
    }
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
    // Applied package entries are never re-projected as custom providers (D4.4).
    const notCustom = new Set([...this.builtinIds, ...this.pkgApplied.keys()]);
    for (const m of models) {
      if (notCustom.has(m.provider)) continue;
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
