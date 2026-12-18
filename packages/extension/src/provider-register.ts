/**
 * Provider Extension (Dashboard)
 *
 * Registers custom LLM providers with auto-discovered models.
 * Config: ~/.pi/agent/providers.json (providers section only — preserves other fields)
 *
 * Providers are configured via the dashboard settings UI or by editing
 * ~/.pi/agent/providers.json directly. No TUI commands.
 *
 * Event API:
 *   model:resolve            — primary universal resolver (capability
 *                              `dashboard-model-resolution`). Handles
 *                              `@role`, `provider/model[:thinking]`, and
 *                              bare `model-id`. Cooperative early-return
 *                              when `probe.model` is already set.
 *   models:get-available     — list models known to the registry.
 *   roles:*                  — owned by the roles plugin's bridge entry
 *                              (capability `dashboard-roles-ownership`); not
 *                              registered here.
 *
 * `flow:resolve-model` (deprecated alias) was DELETED in
 * `add-agent-role-model-tools` (design D11): zero in-repo emitters, fully
 * covered by `model:resolve`.
 */

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolvePiAgentDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import {
  type AliasProvidersProbe,
  type ExpandAliasProbe,
  MODEL_ALIAS_PROVIDERS,
  MODEL_EXPAND_ALIAS,
  noAliasProviderError,
} from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import { splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import {
  flattenModelsJson,
  type NativeModelEntry,
  parsePiJson,
  readProviderBlocks,
} from "@blackbelt-technology/pi-dashboard-shared/models-json-reader.js";
import {
  type AdvertisedModelMetadata,
  isFullyAdvertised,
  mapAdvertisedModels,
} from "@blackbelt-technology/pi-dashboard-shared/provider-model-metadata.js";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { ProviderInfo } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { readProviderModelCache, recordProviderModelCache } from "./provider-model-cache.js";
import { loadRoleConfig, lookupRole } from "./role-manager.js";

// -- Types ----------------------------------------------------------------

interface ProviderEntry {
  baseUrl: string;
  apiKey: string;
  api?: string;
  /** pi provider-config fields (headers, authHeader, compat, modelOverrides, models, copy baseUrl). */
  block?: ProviderBlock;
  /** Built-in base provider id: this entry is a copy of it (no discovery). */
  copyOf?: string;
  /** Optional display name of a copy (else derived from the id). */
  name?: string;
}

/** What `reloadProviders` diffs: the entry's identity fields + block hash + copy base fingerprint. */
interface RegisteredSnapshot {
  baseUrl: string;
  apiKey: string;
  api: string;
  blockHash: string;
  copyOf?: string;
  baseFp?: string;
  /** Copy without its own key: the base's resolved key, compared as-is (in memory only, like `apiKey`; never hashed). */
  baseKey?: string;
}

/** Copy-row state surfaced on the catalogue (`copyOf`, `rowWarning`). */
export interface CopyRowState {
  copyOf: string;
  warning?: "needs_key" | "name_taken";
}

type InputModality = "text" | "image";

export interface ModelMetadata {
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  input: InputModality[];
  /**
   * `"catalog"` when the probe resolved the model against pi's registry (real
   * capabilities); `"endpoint"` when the custom provider advertised every
   * projected field itself; `"fallback"` when defaults were forced because no
   * catalog match (and `input` is the image-capable DEFAULT_INPUT assumption,
   * not a verified capability). A mixed-tier model reports its WEAKEST tier.
   * See changes: enrich-model-selector-capabilities-favorites,
   * fix-custom-provider-model-metadata.
   */
  metadataSource: "catalog" | "endpoint" | "fallback";
  /**
   * Native per-model thinking-level override table + opaque request-formatting
   * hints, present only when the metadata came from the user-authored native
   * `~/.pi/agent/models.json`. Carried through `pi.registerProvider` so pi's
   * clamp + request formatting operate on true native capabilities.
   * See change: honor-native-models-json-metadata.
   */
  thinkingLevelMap?: Record<string, unknown>;
  compat?: Record<string, unknown>;
  /**
   * Arbitrary OpenAI-compatible sampling parameters (pi 0.84.0), incl. opt-in
   * vLLM `thinking_token_budget`. Opaque passthrough: pi owns validation, and
   * a pre-0.84 pi ignores the field. Omitted entirely when the native entry
   * declares none. See change: update-pi-core-0-84-adopt-apis.
   */
  samplingParams?: Record<string, unknown>;
  /** Per-thinking-level sampling params (pi 1.1.0). Opaque passthrough; omitted when absent. See change: update-pi-core-1-1-adopt-apis. */
  samplingParamsByThinkingLevel?: Record<string, Record<string, unknown>>;
}

/**
 * A catalog probe: given (provider, id), return the catalog entry or null.
 * In production this is `modelRegistry.find(provider, id)` from pi's
 * ModelRegistry (which knows both built-in pi-ai models AND user-configured
 * custom models). Exposed as a parameter so unit tests can supply a fake
 * catalog without needing pi-ai installed.
 */
export type CatalogProbe = (provider: string, modelId: string) => {
  contextWindow: number;
  maxTokens: number;
  reasoning: boolean;
  cost: { input: number; output: number; cacheRead: number; cacheWrite: number };
  input: readonly ("text" | "image")[];
} | null | undefined;

// -- Model metadata enrichment --------------------------------------------
//
// Custom-provider `/v1/models` endpoints return only { id, object, ... } —
// they do not advertise context_window, max_tokens, cost, or reasoning
// capability. Rather than hardcode 200k / 16k / $0 / no-reasoning for every
// discovered model (the prior behavior, which was wrong for Opus 4.6+/Sonnet
// 4.6+/GPT-5/Gemini 2.5), we consult pi's `modelRegistry.find(provider, id)`
// — which surfaces pi-ai's bundled catalog plus any custom models — for
// accurate metadata and fall back to api-appropriate defaults when the
// catalog has no match.
//
// See change: enrich-custom-provider-model-metadata.

// API type → ordered list of candidate providers in pi's catalog.
// Provider keys match pi-ai's MODELS export as surfaced by modelRegistry.
// Order matters: first match wins.
const CANDIDATE_PROVIDERS: Record<string, readonly string[]> = {
  "anthropic-messages": ["anthropic", "opencode"],
  "google-generative-ai": ["google", "google-vertex"],
  "openai-completions": ["openai", "openrouter", "groq", "xai", "mistral"],
};

// Api-typed fallback defaults when the catalog has no match. Modern floors:
//   - anthropic-messages: 200k ctx (Claude 3/4 floor), 64k maxTok
//   - google-generative-ai: 1M ctx (Gemini 1.5+/2.x floor), 65k maxTok
//   - openai-completions (default): 128k ctx (GPT-4o floor), 16k maxTok
const FALLBACK_DEFAULTS: Record<string, Omit<ModelMetadata, "input" | "metadataSource">> = {
  "anthropic-messages": {
    contextWindow: 200_000,
    maxTokens: 64_000,
    reasoning: false,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  },
  "google-generative-ai": {
    contextWindow: 1_000_000,
    maxTokens: 65_536,
    reasoning: false,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  },
  "openai-completions": {
    contextWindow: 128_000,
    maxTokens: 16_384,
    reasoning: false,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  },
};

const DEFAULT_INPUT: InputModality[] = ["text", "image"];

/**
 * Resolve a discovered custom-provider model id to full metadata by consulting
 * pi's model catalog via the supplied `probe` function. Falls back to
 * api-appropriate defaults when no catalog entry matches OR when no probe is
 * available (e.g., modelRegistry not yet captured from spawn-context).
 *
 * Strips common proxy-prefix path segments (`cc/`, `anthropic/`,
 * `openrouter/anthropic/…`) before lookup so prefixed ids resolve to the same
 * catalog entry as the bare id.
 *
 * Exported (with the `probe` parameter) for unit testing. Production callers
 * use `registerEntry()` which injects `modelRegistry.find`.
 */
export function enrichModelMetadata(
  discoveredId: string,
  api?: string,
  probe?: CatalogProbe | null,
): ModelMetadata {
  const resolvedApi = api && api in CANDIDATE_PROVIDERS ? api : "openai-completions";
  const candidates = CANDIDATE_PROVIDERS[resolvedApi] ?? CANDIDATE_PROVIDERS["openai-completions"];

  // Build dedup'd list of ids to try: full, then everything after the last `/`.
  const lookupIds: string[] = [discoveredId];
  const lastSlash = discoveredId.lastIndexOf("/");
  if (lastSlash >= 0 && lastSlash < discoveredId.length - 1) {
    const bare = discoveredId.slice(lastSlash + 1);
    if (bare && bare !== discoveredId) lookupIds.push(bare);
  }

  if (probe) {
    for (const id of lookupIds) {
      for (const provider of candidates) {
        let match: ReturnType<CatalogProbe> | undefined;
        try {
          match = probe(provider, id);
        } catch {
          match = undefined;
        }
        if (match) {
          return {
            contextWindow: match.contextWindow,
            maxTokens: match.maxTokens,
            reasoning: match.reasoning,
            cost: match.cost,
            input: [...match.input] as InputModality[],
            metadataSource: "catalog",
          };
        }
      }
    }
  }

  // No probe, or no catalog match — use api-appropriate fallback with
  // image-capable default (see change: enable-image-input-custom-providers).
  const fallback = FALLBACK_DEFAULTS[resolvedApi] ?? FALLBACK_DEFAULTS["openai-completions"];
  return {
    ...fallback,
    input: [...DEFAULT_INPUT],
    metadataSource: "fallback",
  };
}

// -- Native models.json metadata (user-authored) --------------------------
//
// A native Pi install can attach rich capability metadata to a custom-provider
// model in `~/.pi/agent/models.json` (`providers.<name>.models[]` with
// `contextWindow`, `maxTokens`, `reasoning`, `thinkingLevelMap`, `compat`,
// `input`, `cost`). That native metadata is the AUTHORITY for a matching
// `provider/id` — it wins over the api-typed enrichment fallback so the session
// and the web thinking-level selector see the true capabilities.
// See change: honor-native-models-json-metadata.

function nativeModelsPath(): string {
  return join(homedir(), ".pi", "agent", "models.json");
}

/**
 * Read + flatten the user-authored `~/.pi/agent/models.json` via the shared
 * reader. Read-only and defensive: a missing/invalid file yields `[]` (a syntax
 * error is warned, not thrown), so the enrichment fallback chain still applies.
 */
function loadNativeModels(): NativeModelEntry[] {
  const path = nativeModelsPath();
  if (!existsSync(path)) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf-8"));
  } catch (err: any) {
    console.warn(`[dashboard] models.json parse failed: ${err?.message ?? String(err)}`);
    return [];
  }
  return flattenModelsJson(raw);
}

/** Turn a native `models.json` entry into `ModelMetadata`, filling gaps with api-typed floors. */
export function metadataFromNative(native: NativeModelEntry, api?: string): ModelMetadata {
  const resolvedApi = api && api in FALLBACK_DEFAULTS ? api : "openai-completions";
  const fb = FALLBACK_DEFAULTS[resolvedApi] ?? FALLBACK_DEFAULTS["openai-completions"];
  return {
    contextWindow: native.contextWindow ?? fb.contextWindow,
    maxTokens: native.maxTokens ?? fb.maxTokens,
    reasoning: native.reasoning ?? fb.reasoning,
    cost: native.cost
      ? {
          input: native.cost.input,
          output: native.cost.output,
          cacheRead: native.cost.cacheRead ?? 0,
          cacheWrite: native.cost.cacheWrite ?? 0,
        }
      : { ...fb.cost },
    input: (native.input as InputModality[] | undefined) ?? [...DEFAULT_INPUT],
    metadataSource: "catalog",
    ...(native.thinkingLevelMap ? { thinkingLevelMap: native.thinkingLevelMap } : {}),
    ...(native.compat ? { compat: native.compat } : {}),
    // pi 0.84.0 advanced custom-model sampling. Omitted when absent, so a
    // floor-pi session sees exactly the pre-0.84 metadata shape.
    // See change: update-pi-core-0-84-adopt-apis.
    ...(native.samplingParams ? { samplingParams: native.samplingParams } : {}),
    ...(native.samplingParamsByThinkingLevel
      ? { samplingParamsByThinkingLevel: native.samplingParamsByThinkingLevel }
      : {}),
  };
}

/**
 * Resolve a discovered/authored model id to metadata in precedence order,
 * PER FIELD, first hit wins: (1) the native `models.json` entry for `name/id`;
 * (2) the metadata the provider advertised in its own model list; (3) the
 * session registry's own `find(name, id)` for the custom provider name;
 * (4) the api-typed `enrichModelMetadata` fallback (which itself probes
 * built-in candidate catalogs). Only path 1 supplies
 * `thinkingLevelMap`/`compat`.
 *
 * Tier 2 outranks the name-matched catalog probe because the probe cannot
 * resolve prefixed/hybrid ids (`ag/claude-opus-4-6-thinking`, `glm/glm-5.3`)
 * and is not conservative when it does match — it would report that model at
 * 1M while the provider advertises 200k. Only the endpoint knows what a given
 * proxy route serves.
 * See changes: honor-native-models-json-metadata (D-E1),
 * fix-custom-provider-model-metadata (design D3).
 */
function resolveMetadata(
  name: string,
  id: string,
  api: string | undefined,
  probe: CatalogProbe | null,
  native: NativeModelEntry | undefined,
  advertised: AdvertisedModelMetadata = {},
): ModelMetadata {
  // Path 1: native user-authored models.json.
  if (native) return metadataFromNative(native, api);
  // Path 2: fields the provider advertised, overlaid on the lower tiers so a
  // partially-advertising model keeps BOTH its advertised values and the
  // catalog/floor values for the fields it omitted.
  const lower = resolveLowerTiers(name, id, api, probe);
  if (Object.keys(advertised).length > 0) {
    return {
      ...lower,
      ...(advertised.contextWindow !== undefined ? { contextWindow: advertised.contextWindow } : {}),
      ...(advertised.maxTokens !== undefined ? { maxTokens: advertised.maxTokens } : {}),
      ...(advertised.reasoning !== undefined ? { reasoning: advertised.reasoning } : {}),
      ...(advertised.input !== undefined ? { input: [...advertised.input] } : {}),
      // Weakest adopted tier: only a fully-advertised model is "endpoint";
      // otherwise the lower tier that filled the gap owns the provenance.
      metadataSource: isFullyAdvertised(advertised) ? "endpoint" : lower.metadataSource,
    };
  }
  return lower;
}

/** Tiers 3 + 4 of `resolveMetadata`: session-registry probe, then api-typed floors. */
function resolveLowerTiers(
  name: string,
  id: string,
  api: string | undefined,
  probe: CatalogProbe | null,
): ModelMetadata {
  // Path 3: the session registry's own entry for the custom provider name.
  if (probe) {
    let hit: ReturnType<CatalogProbe> | undefined;
    try {
      hit = probe(name, id);
    } catch {
      hit = undefined;
    }
    if (hit) {
      return {
        contextWindow: hit.contextWindow,
        maxTokens: hit.maxTokens,
        reasoning: hit.reasoning,
        cost: hit.cost,
        input: [...hit.input] as InputModality[],
        metadataSource: "catalog",
      };
    }
  }
  // Path 4: api-typed enrichment fallback (built-in candidate probe → floors).
  return enrichModelMetadata(id, api, probe);
}

// -- Config path ----------------------------------------------------------

// Resolved lazily so HOME can be changed in tests.
function configPath(): string {
  return join(homedir(), ".pi", "agent", "providers.json");
}
const CONFIG_PATH = configPath();

// Snapshot of last-registered provider entries so reloadProviders can diff.
const lastRegistered = new Map<string, RegisteredSnapshot>();

// Per-copy catalogue state (`copyOf`, warning). Rebuilt on every copy registration.
const copyRowStates = new Map<string, CopyRowState>();
// Copy ids the bridge itself registered: a registry hit on such an id is ours, not a pi built-in.
const ownedCopyIds = new Set<string>();

/** Copy rows' state for the catalogue (needs-a-key / name-taken warnings). */
export function getCopyRowStates(): ReadonlyMap<string, CopyRowState> {
  return copyRowStates;
}

/** True when providers.json holds at least one copy (drives the post-refresh re-registration pass). */
export function hasRegisteredCopies(): boolean {
  for (const s of lastRegistered.values()) if (s.copyOf) return true;
  return false;
}

// Records the enrichment outcome ("catalog" vs "fallback") for each model the
// bridge registers from a custom provider, keyed by `provider/id`. Built-in
// catalog models are NOT in this map — they carry real pi-ai metadata, so the
// push helper defaults them to "catalog".
// See change: enrich-model-selector-capabilities-favorites.
const enrichmentSource = new Map<string, "catalog" | "endpoint" | "fallback">();

// Canonical thinking-level order. Extends pi 0.75.5's EXTENDED_THINKING_LEVELS
// (off..xhigh) with the opt-in, runtime-gated `max` tier (reachable on newer
// session runtimes, e.g. pi 0.80.10). See change: honor-native-models-json-metadata.
const EXTENDED_THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * Mirror of pi's `getSupportedThinkingLevels` (from @earendil-works/pi-ai) —
 * the same rule pi core uses to clamp thinking level. Inlined rather than
 * imported: pi-ai ships `.d.ts` files that re-export via explicit `.ts`
 * extensions (`export * from "./models.ts"`), which the base tsconfig (no
 * `allowImportingTsExtensions`) cannot follow — so no import path (main entry or
 * `/compat`, 0.75.5 or 0.80.x) resolves the symbol at type-check time. The rule
 * is a tiny stable pure function; the spec pins the contract.
 *
 * `thinkingLevelMap` is a SPARSE override table, NOT an allowlist: an
 * unmentioned level stays supported, a `null` entry disables that level, and
 * `xhigh` is supported only when declared with a non-null entry.
 * See change: fix-thinking-level-supported-projection.
 */
export function deriveSupportedThinkingLevels(
  reasoning: boolean,
  thinkingLevelMap: Record<string, unknown> | null | undefined,
  maxSupported: boolean,
): string[] {
  if (!reasoning) return ["off"];
  return EXTENDED_THINKING_LEVELS.filter((level) => {
    const mapped = thinkingLevelMap?.[level];
    if (mapped === null) return false;
    if (level === "xhigh") return mapped !== undefined;
    // `max` is fail-CLOSED: opt-in (declared non-null) AND the session runtime
    // must advertise `max`. Without this explicit branch, appending `max` to
    // the list would fail OPEN (`undefined !== null` is true).
    if (level === "max") return maxSupported && mapped != null;
    return true;
  });
}

// Whether the SESSION's pi runtime advertises `max` in its canonical
// thinking-level set. Probed lazily from the runtime's own
// `getSupportedThinkingLevels` (pi 0.75.5 has no `max`; 0.80.10 does). Fails
// CLOSED (false) when the runtime helper is unavailable or the probe throws.
// See change: honor-native-models-json-metadata (D-E3 / §3b.1).
let _maxRuntimeSupported: boolean | null = null;
function getMaxSupported(): boolean {
  if (_maxRuntimeSupported !== null) return _maxRuntimeSupported;
  const fn = _piAiModule?.getSupportedThinkingLevels;
  if (typeof fn !== "function") return false; // not loaded yet — fail closed, don't cache
  try {
    const levels = fn({ reasoning: true, thinkingLevelMap: { max: "max" } });
    _maxRuntimeSupported = Array.isArray(levels) && levels.includes("max");
  } catch {
    _maxRuntimeSupported = false;
  }
  return _maxRuntimeSupported;
}

/**
 * Build a `ModelInfo` wire object from a pi registry `Model`, deriving the
 * `vision` flag from `input` and resolving `metadataSource` from the
 * enrichment record (custom providers) or defaulting to "catalog" (built-in
 * models carry verified pi-ai metadata). Used by all `models_list` push sites
 * to replace the prior lossy `{provider,id}` projection.
 * See change: enrich-model-selector-capabilities-favorites.
 */
export function toModelInfo(m: any): {
  provider: string;
  id: string;
  name?: string;
  reasoning?: boolean;
  vision?: boolean;
  contextWindow?: number;
  metadataSource?: "catalog" | "endpoint" | "fallback";
  supportedThinkingLevels?: string[];
} {
  const provider = m?.provider ?? "";
  const id = m?.id ?? "";
  const source = enrichmentSource.get(`${provider}/${id}`) ?? "catalog";
  // Pi 0.72+ per-model thinking levels. Emit only when the model carries thinking
  // metadata; pre-0.72 models (no reasoning flag, no map) → undefined so the
  // client falls back to all six levels. See change:
  // fix-thinking-level-supported-projection.
  const hasThinkingMetadata =
    typeof m?.reasoning === "boolean" ||
    (m?.thinkingLevelMap != null && typeof m.thinkingLevelMap === "object");
  const supportedThinkingLevels = hasThinkingMetadata
    ? deriveSupportedThinkingLevels(m?.reasoning === true, m?.thinkingLevelMap, getMaxSupported())
    : undefined;
  return {
    provider,
    id,
    name: typeof m?.name === "string" ? m.name : undefined,
    reasoning: typeof m?.reasoning === "boolean" ? m.reasoning : undefined,
    vision: Array.isArray(m?.input) ? m.input.includes("image") : undefined,
    contextWindow: typeof m?.contextWindow === "number" ? m.contextWindow : undefined,
    metadataSource: source,
    ...(supportedThinkingLevels ? { supportedThinkingLevels } : {}),
  };
}

function stableJson(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).sort().filter((k) => o[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`).join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

function hashOf(v: unknown): string {
  return createHash("sha256").update(stableJson(v)).digest("hex").slice(0, 16);
}

function snapshotOf(entry: ProviderEntry, baseFp?: string, baseKey?: string): RegisteredSnapshot {
  return {
    baseUrl: entry.baseUrl,
    apiKey: entry.apiKey,
    api: entry.api ?? "openai-completions",
    blockHash: hashOf(entry.block ?? null),
    ...(entry.copyOf ? { copyOf: entry.copyOf } : {}),
    ...(baseFp !== undefined ? { baseFp } : {}),
    ...(baseKey !== undefined ? { baseKey } : {}),
  };
}

function entriesEqual(a: RegisteredSnapshot, b: RegisteredSnapshot): boolean {
  return (
    a.baseUrl === b.baseUrl &&
    a.apiKey === b.apiKey &&
    a.api === b.api &&
    a.blockHash === b.blockHash &&
    a.copyOf === b.copyOf &&
    a.baseFp === b.baseFp &&
    a.baseKey === b.baseKey
  );
}

// -- Config I/O (read-only — providers section) ----------------------------

/**
 * Tri-state read of providers.json. `unreadable` (IO/parse error, `providers`
 * absent or not a plain object, or any non-plain-object entry) is never treated
 * as an empty map: a re-sync on an unreadable file must not unregister every
 * custom provider (e.g. mid-save of a non-atomic hand-edit). Only a fully
 * well-formed `providers` (including `{}`) is `ok`.
 * See change: list-models-auto-resync (design D5).
 */
type LoadedProviders =
  | { kind: "absent" }
  | { kind: "ok"; providers: Record<string, ProviderEntry> }
  | { kind: "unreadable"; error: string };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function loadProviders(): LoadedProviders {
  const path = configPath();
  if (!existsSync(path)) {
    lastUnreadableError = undefined;
    return { kind: "absent" };
  }
  let error: string;
  try {
    const raw = JSON.parse(readFileSync(path, "utf-8"));
    if (!isPlainObject(raw) || !isPlainObject(raw.providers)) {
      error = "`providers` is missing or not an object";
    } else {
      const bad = Object.entries(raw.providers).find(([, e]) => !isPlainObject(e));
      if (bad) {
        error = `provider entry "${bad[0]}" is not an object`;
      } else {
        const providers = { ...raw.providers } as Record<string, ProviderEntry>;
        for (const [, entry] of Object.entries(providers) as [string, any][]) {
          if (entry.apiKeyEnv && !entry.apiKey) {
            entry.apiKey = "$" + entry.apiKeyEnv;
            delete entry.apiKeyEnv;
          }
          delete (entry as any).modelIds;
          // A copy's endpoint comes from base + block.baseUrl: baseUrl/apiKey may be absent.
          if (typeof entry.copyOf === "string" && entry.copyOf) {
            if (typeof entry.baseUrl !== "string") entry.baseUrl = "";
            if (typeof entry.apiKey !== "string") entry.apiKey = "";
          }
        }
        lastUnreadableError = undefined;
        return { kind: "ok", providers };
      }
    }
  } catch (err: any) {
    error = err?.message ?? String(err);
  }
  // Log once per distinct error: a roles-only file (no `providers` key) is
  // re-read on every resync and must not spam the TUI.
  if (error !== lastUnreadableError) {
    console.error(`[dashboard] providers.json reload failed (keeping current providers): ${error}`);
    lastUnreadableError = error;
  }
  return { kind: "unreadable", error };
}
let lastUnreadableError: string | undefined;

// -- API key resolution ---------------------------------------------------

function resolveApiKey(apiKey: string): string | undefined {
  if (apiKey.startsWith("$")) {
    return process.env[apiKey.slice(1)];
  }
  return apiKey;
}

/**
 * Turn a custom-provider apiKey (from providers.json) into the value handed to
 * `pi.registerProvider(...)`. pi resolves this field natively at request time
 * (`authStorage.getApiKey() ?? resolveConfigValue(apiKey)`), where `$ENV` /
 * `${ENV}` are env references and everything else is a literal. So we pass the
 * value straight through — no synthetic env var, no `process.env` mutation:
 *   - `$ENV` user input is already an env reference — keep it verbatim.
 *   - a literal key is returned as-is, with `$` escaped to `$$` (and a leading
 *     `!` escaped to `$!`) so pi's resolver does not interpret an embedded
 *     `$xyz` as an env reference or a leading `!` as a shell command and
 *     corrupt the key.
 * See change: fix-custom-provider-save-and-auth.
 */
export function toRegisterApiKey(apiKey: string): string {
  if (apiKey.startsWith("$")) return apiKey; // env reference — pass through
  let literal = apiKey.replace(/\$/g, "$$$$"); // escape $ so pi treats it literally
  if (literal.startsWith("!")) literal = `$${literal}`; // $! resolves to a literal !
  return literal;
}

function hasApiKey(_providerName: string, entry: ProviderEntry): boolean {
  if (entry.apiKey.startsWith("$")) {
    return !!process.env[entry.apiKey.slice(1)];
  }
  return true;
}

// -- Model discovery from /v1/models endpoint -----------------------------

interface DiscoveredModel {
  id: string;
  owned_by?: string;
  /**
   * Capability fields this provider advertised in its model list. An absent
   * key = not advertised, so the catalog probe / api-typed floor supplies it
   * (per-field fallback). See change: fix-custom-provider-model-metadata.
   */
  advertised: AdvertisedModelMetadata;
}

async function discoverModels(baseUrl: string, apiKey: string): Promise<DiscoveredModel[]> {
  return (await tryDiscoverModels(baseUrl, apiKey)) ?? [];
}

/**
 * Like `discoverModels`, but `null` on a failed fetch (unresolved key, non-2xx,
 * bad shape, network/timeout) so a forced refresh can keep the working
 * registration instead of replacing it with an empty model set.
 * See change: add-provider-models-refresh (CodeRabbit #894).
 */
async function tryDiscoverModels(
  baseUrl: string,
  apiKey: string,
  signal?: AbortSignal,
): Promise<DiscoveredModel[] | null> {
  const resolved = resolveApiKey(apiKey);
  if (!resolved) return null;
  if (signal?.aborted) return null;

  const url = baseUrl.endsWith("/") ? `${baseUrl}models` : `${baseUrl}/models`;

  try {
    const own = AbortSignal.timeout(10_000);
    const response = await fetch(url, {
      headers: {
        "Authorization": `Bearer ${resolved}`,
        "Content-Type": "application/json",
      },
      // Caller signal (startup bound, design D2) joined to the 10 s ceiling.
      signal: signal ? AbortSignal.any([own, signal]) : own,
    });

    if (!response.ok) {
      console.warn(`[provider] Model discovery failed for ${url}: HTTP ${response.status}`);
      return null;
    }

    const body = await response.json() as unknown;
    // Shape-keyed mapping preserving every advertised capability field. The
    // former `{ id, owned_by }` projection discarded the metadata one function
    // too early. See change: fix-custom-provider-model-metadata (design D2).
    const shaped = body as { data?: unknown; models?: unknown } | null;
    if (!Array.isArray(shaped?.data) && !Array.isArray(shaped?.models)) {
      console.warn(`[provider] Model discovery: unexpected response format from ${url}`);
      return null;
    }
    return mapAdvertisedModels(body);
  } catch (err: any) {
    console.warn(`[provider] Model discovery failed for ${url}: ${err.message}`);
    return null;
  }
}

// -- Mutable state --------------------------------------------------------

let currentSessionProvider = "";
let currentSessionModelId = "";

let piRef: ExtensionAPI | null = null;

// Captured from any pi event handler's ctx.modelRegistry (first available wins).
// Used by getModelRegistry() to probe pi's catalog for model metadata enrichment.
// See change: enrich-custom-provider-model-metadata.
let modelRegistryRef: any = null;

// Callback for notifying the bridge when providers change
let onProvidersChanged: (() => void) | null = null;

export function getSessionInfo(): { provider: string; modelId: string } {
  return { provider: currentSessionProvider, modelId: currentSessionModelId };
}

/**
 * Names of custom providers the bridge registered from providers.json via
 * `pi.registerProvider()`. Used by `list_models` to flag custom-provider
 * models with `custom: true`. See change: add-agent-role-model-tools.
 */
export function getCustomProviderNames(): Set<string> {
  return new Set(lastRegistered.keys());
}

// -- Provider catalogue (for dashboard /api/provider-auth/status) -------
//
// Pure derivation: given a captured `ModelRegistry` and the pi-ai
// helpers (`findEnvKeys`, `getEnvApiKey`), build a flat ProviderInfo[]
// covering every OAuth provider plus every distinct provider id from
// `getAll()`. The bridge pushes this to the server alongside
// `models_list`. See change: replace-hardcoded-provider-lists.

type PiAiHelpers = {
  findEnvKeys?: (id: string) => string[] | undefined;
  getEnvApiKey?: (id: string) => string | undefined;
  /**
   * The session runtime's own thinking-level clamp rule. Probed to detect
   * whether this pi advertises `max` in its canonical set. See getMaxSupported.
   */
  getSupportedThinkingLevels?: (model: {
    reasoning?: boolean;
    thinkingLevelMap?: Record<string, unknown>;
  }) => string[];
};

export function _buildProviderCatalogue(
  modelRegistry: any,
  piAi: PiAiHelpers,
  customIds: ReadonlySet<string> = new Set(),
  copyStates: ReadonlyMap<string, CopyRowState> = new Map(),
): ProviderInfo[] {
  if (!modelRegistry) return [];
  const oauthIds = new Set<string>(
    (modelRegistry.authStorage?.getOAuthProviders?.() ?? []).map((p: any) => p.id),
  );
  // The catalogue is the complete picture of what pi knows about —
  // built-in providers, OAuth providers, AND custom providers registered
  // by the dashboard via pi.registerProvider() from ~/.pi/agent/providers.json.
  // Custom providers carry `custom: true` so consumers can decide what
  // to surface where (e.g. the auth UI suppresses their API-key rows
  // because they're managed by the LLM Providers settings section).
  // Filtering decisions belong to consumers, not to this function.
  // See change: replace-hardcoded-provider-lists.
  const allIds = new Set<string>(oauthIds);
  for (const m of (modelRegistry.getAll?.() ?? []) as Array<{ provider?: string }>) {
    if (m.provider) allIds.add(m.provider);
  }
  // A copy with no registered models (needs a key) still has a row.
  for (const id of copyStates.keys()) allIds.add(id);
  return [...allIds].map((id) => {
    let displayName = id;
    try {
      displayName = modelRegistry.getProviderDisplayName?.(id) ?? id;
    } catch { /* fallback to id */ }
    let configured = false;
    let source: ProviderInfo["source"];
    let authLabel: string | undefined;
    try {
      // Registry-level status (pi-ai 0.80.x) sees keys supplied via
      // pi.registerProvider() (held in providerRequestConfigs), which
      // authStorage is blind to. Prefer it; fall back to authStorage only
      // when the method is absent (older pi).
      // See change: fix-custom-provider-save-and-auth.
      if (typeof modelRegistry.getProviderAuthStatus === "function") {
        const regStatus = modelRegistry.getProviderAuthStatus(id);
        if (regStatus) {
          configured = !!regStatus.configured;
          source = regStatus.source;
          // pi >= 0.99.2 labels environment auth (e.g. "workload identity
          // federation", which no env-key probe can see). See change:
          // update-pi-core-1-0-adopt-apis (D7).
          if (typeof regStatus.label === "string" && regStatus.label) authLabel = regStatus.label;
        }
      } else {
        const status = modelRegistry.authStorage?.getAuthStatus?.(id);
        if (status) {
          configured = !!status.configured;
          source = status.source;
        } else if (modelRegistry.authStorage?.has?.(id)) {
          configured = true;
        }
      }
    } catch { /* ignore */ }
    let expires: number | undefined;
    try {
      const cred = modelRegistry.authStorage?.get?.(id);
      if (cred?.type === "oauth" && typeof cred.expires === "number") {
        expires = cred.expires;
      }
    } catch { /* ignore */ }
    let envVar: string | undefined;
    let ambient: boolean | undefined;
    try {
      const keys = piAi.findEnvKeys?.(id);
      if (keys && keys.length > 0) envVar = keys[0];
      if (piAi.getEnvApiKey?.(id) === "<authenticated>") ambient = true;
    } catch { /* ignore */ }
    // Another extension set this provider's models (registered with `models` or
    // `oauth.modifyModels`): Endpoint/Models/JSON are read-only. The bridge's own
    // registrations are excluded. See change: add-provider-advanced-settings (D2).
    let modelsSetByExtension = false;
    if (!customIds.has(id)) {
      try {
        const cfg = modelRegistry.getRegisteredProviderConfig?.(id);
        modelsSetByExtension =
          (Array.isArray(cfg?.models) && cfg.models.length > 0) ||
          typeof cfg?.oauth?.modifyModels === "function";
      } catch { /* ignore */ }
    }
    const copy = copyStates.get(id);
    return {
      id,
      displayName,
      hasOAuth: oauthIds.has(id),
      configured,
      source,
      envVar,
      ambient,
      ...(authLabel ? { authLabel } : {}),
      expires,
      custom: customIds.has(id) || undefined,
      ...(modelsSetByExtension ? { modelsSetByExtension: true as const } : {}),
      ...(copy ? { copyOf: copy.copyOf, ...(copy.warning ? { rowWarning: copy.warning } : {}) } : {}),
    };
  });
}

// Lazy-cached pi-ai module (in scope inside pi's process).
let _piAiModule: PiAiHelpers | null = null;
let _piAiLoadAttempted = false;
async function loadPiAi(): Promise<PiAiHelpers> {
  if (_piAiModule) return _piAiModule;
  if (_piAiLoadAttempted) return {};
  _piAiLoadAttempted = true;
  try {
    const mod: any = await import("@earendil-works/pi-ai");
    _piAiModule = {
      findEnvKeys: mod.findEnvKeys,
      getEnvApiKey: mod.getEnvApiKey,
      getSupportedThinkingLevels: mod.getSupportedThinkingLevels,
    };
    return _piAiModule;
  } catch {
    return {};
  }
}

// Eagerly kick off pi-ai load at module import time so env-var hints
// are populated by the time the first session_register fires. Failure
// is silent; `buildProviderCatalogue` falls back to {} which still
// produces a valid catalogue minus envVar/ambient hints.
void loadPiAi();

/**
 * Public wrapper: returns the current provider catalogue, or [] when
 * the model registry has not been captured yet. Marks providers the
 * bridge itself registered (from `~/.pi/agent/providers.json` via
 * `pi.registerProvider()`) with `custom: true` so consumers can
 * suppress their API-key auth rows (those are managed by the LLM
 * Providers settings section). The catalogue itself is complete —
 * including custom providers — so other consumers (e.g. diagnostics)
 * see the full picture.
 */
export function buildProviderCatalogue(): ProviderInfo[] {
  const mr = getModelRegistry();
  if (!mr) return [];
  const piAi = _piAiModule ?? {};
  // A copy whose id a pi built-in took is not ours: keep the built-in's auth row.
  const customIds = new Set<string>(
    [...lastRegistered.keys()].filter((n) => copyRowStates.get(n)?.warning !== "name_taken"),
  );
  return _buildProviderCatalogue(mr, piAi, customIds, copyRowStates);
}

export function getModelDisplayName(modelId: string): string {
  if (piRef) {
    const data: any = {};
    piRef.events.emit("models:get-available", data);
    if (data.models && Array.isArray(data.models)) {
      const match = data.models.find((m: any) => m.id === modelId || `${m.provider}/${m.id}` === modelId);
      if (match?.name) return match.name;
    }
  }
  return modelId;
}

/** Register a callback for when providers change (used by bridge for models_list push). */
export function onProviderChanged(callback: () => void): void {
  onProvidersChanged = callback;
}

// -- Helper: get modelRegistry --------------------------------------------
//
// pi's ModelRegistry is passed as `ctx.modelRegistry` to every extension
// event handler (see ExtensionContext in pi's types). We lazily capture the
// first reference we see in `session_start` / `model_select` and reuse it
// thereafter. Resolution runs in the PARENT session (the subagents harness's
// `resolveModelFromRef` emits `model:resolve` mid-session), so a captured
// `ctx.modelRegistry` is always available parent-side.
//
// The only source is the `ctx.modelRegistry`-captured `modelRegistryRef`.
// The former `(piRef as any).modelRegistry` fallback was DEAD — that property
// does NOT exist on `ExtensionAPI` in pi 0.80 (it lives on ExtensionContext).
// When no handle is captured, callers set probe.error rather than throw.
// See change: add-agent-role-model-tools (spec dashboard-model-resolution).
function getModelRegistry(): any {
  return modelRegistryRef;
}

// -- Provider registration (with auto-discovery) --------------------------

/**
 * Synchronously register a provider's AUTH config (no models) on the current
 * session's ModelRegistry. Stores `providerRequestConfigs[name] = { apiKey }`
 * via pi's `storeProviderRequestConfig` immediately, without waiting for the
 * async `/v1/models` discovery that `registerEntry` performs.
 *
 * Rationale: spawned flow/subagent sessions inherit the parent session's
 * ModelRegistry instance. If the flow spawns before discovery resolves, the
 * child registry has no auth for the provider and requests fail with
 * `No API key found for <provider>`. Pre-registering the auth closes that
 * window. `models` is omitted (ProviderConfig.models is optional) so the
 * existing catalog is untouched; `registerEntry` adds models once discovery
 * resolves. See change: fix-flow-agent-model-resolution.
 */
export function preRegisterProviderAuth(pi: ExtensionAPI, name: string, entry: ProviderEntry): void {
  try {
    pi.registerProvider(name, {
      baseUrl: entry.baseUrl,
      apiKey: toRegisterApiKey(entry.apiKey),
      api: (entry.api ?? "openai-completions") as any,
      ...blockAuthFields(entry.block),
    });
  } catch (err: any) {
    console.error(
      `[dashboard] preRegisterProviderAuth("${name}") failed: ${err?.message ?? String(err)}`,
    );
  }
}

// -- Block application (custom endpoint + copy) ----------------------------

/** `headers` / `authHeader` of a block, as `registerProvider` config fields. */
function blockAuthFields(block?: ProviderBlock): { headers?: Record<string, string>; authHeader?: boolean } {
  return {
    ...(block?.headers && Object.keys(block.headers).length > 0 ? { headers: { ...block.headers } } : {}),
    ...(typeof block?.authHeader === "boolean" ? { authHeader: block.authHeader } : {}),
  };
}

/** Merge a block's `compat` then its per-model `modelOverrides[id]` into one model definition. */
function applyBlockToModel(model: any, block: ProviderBlock): any {
  let out = { ...model };
  if (block.compat && Object.keys(block.compat).length > 0) {
    out.compat = { ...(out.compat ?? {}), ...block.compat };
  }
  const ov = block.modelOverrides?.[model.id] as Record<string, any> | undefined;
  if (ov && typeof ov === "object") {
    out = { ...out, ...ov };
    if (ov.cost && typeof ov.cost === "object") out.cost = { ...(model.cost ?? {}), ...ov.cost };
    if (ov.compat && typeof ov.compat === "object") out.compat = { ...(out.compat ?? {}), ...ov.compat };
  }
  return out;
}

/** `block.models[]` entries replace a same-id model or are appended; `defaults(id)` fills required fields. */
function mergeBlockModels(models: any[], block: ProviderBlock, defaults: (id: string) => any): any[] {
  const out = [...models];
  for (const def of block.models ?? []) {
    if (!def || typeof (def as any).id !== "string") continue;
    const merged = { ...defaults((def as any).id), ...def };
    const at = out.findIndex((m) => m.id === merged.id);
    if (at >= 0) out[at] = merged;
    else out.push(merged);
  }
  return out;
}

function readBaseBlock(base: string): ProviderBlock {
  try {
    const path = join(resolvePiAgentDir(), "models.json");
    if (!existsSync(path)) return {};
    return readProviderBlocks(parsePiJson(readFileSync(path, "utf-8")))[base] ?? {};
  } catch {
    return {};
  }
}

/**
 * Resolve the base provider's key as a pi session does. pi's
 * `ModelRegistry.getApiKeyForProvider` (async) runs `runtime.getAuth(base)`:
 * stored credential first, else the models.json `apiKey` through
 * `resolveConfigValueOrThrow` — `$NAME`/`${NAME}` read from the session env and a
 * `!command` is EXECUTED — returning the resolved plain key; any throw → undefined.
 */
async function resolveSharedKey(registry: any, base: string): Promise<string | undefined> {
  try {
    const key = await registry?.getApiKeyForProvider?.(base);
    return typeof key === "string" && key ? key : undefined;
  } catch {
    return undefined;
  }
}

/** Fingerprint of a copy's base: key source (own / shared / none), base block, base model ids. The shared key itself is compared via `RegisteredSnapshot.baseKey`. */
function baseFingerprint(registry: any, entry: ProviderEntry, sharedKey: string | undefined): string {
  const base = entry.copyOf!;
  let ids: string[] = [];
  try {
    ids = ((registry?.getAll?.() ?? []) as Array<{ provider?: string; id?: string }>)
      .filter((m) => m.provider === base && typeof m.id === "string")
      .map((m) => m.id as string)
      .sort();
  } catch { /* none */ }
  return hashOf({
    key: entry.apiKey ? "own" : sharedKey === undefined ? null : "shared",
    block: readBaseBlock(base),
    ids,
  });
}

const COPY_MODEL_FIELDS = [
  "id", "name", "api", "reasoning", "thinkingLevelMap", "input", "cost", "contextWindow", "maxTokens",
  "compat", "samplingParams", "samplingParamsByThinkingLevel",
] as const;

/**
 * Register a copy (`copyOf`) from its base: no discovery. Models = the session
 * registry's effective base models stripped of `baseUrl`/`headers`; config = the
 * base's models.json block fields overlaid by the copy block; key = own `apiKey`
 * else the base's resolved key. Records the snapshot + catalogue row state.
 * See change: add-provider-advanced-settings (D6).
 */
async function registerCopy(pi: ExtensionAPI, name: string, entry: ProviderEntry): Promise<number> {
  const base = entry.copyOf!;
  const registry = getModelRegistry();
  const ownKey = !!entry.apiKey;
  const sharedKey = ownKey ? undefined : await resolveSharedKey(registry, base);
  lastRegistered.set(name, snapshotOf(entry, baseFingerprint(registry, entry, sharedKey), entry.apiKey ? undefined : sharedKey));
  copyRowStates.delete(name);
  if (!registry) return 0; // session_start re-registers once the registry is captured

  const all = (registry.getAll?.() ?? []) as any[];
  if (!ownedCopyIds.has(name) && all.some((m) => m?.provider === name)) {
    copyRowStates.set(name, { copyOf: base, warning: "name_taken" });
    console.warn(`[dashboard] copy "${name}" not registered: id is used by a pi built-in`);
    return 0;
  }
  const apiKey = ownKey ? toRegisterApiKey(entry.apiKey) : sharedKey ? toRegisterApiKey(sharedKey) : undefined;
  if (!apiKey) {
    copyRowStates.set(name, { copyOf: base, warning: "needs_key" });
    return 0;
  }
  const baseModels = all.filter((m) => m?.provider === base);
  if (baseModels.length === 0) {
    copyRowStates.set(name, { copyOf: base });
    return 0;
  }

  const baseBlock = readBaseBlock(base);
  const block: ProviderBlock = entry.block ?? {};
  let models: any[] = baseModels.map((m) => {
    const stripped: Record<string, unknown> = {};
    for (const f of COPY_MODEL_FIELDS) if (m[f] !== undefined) stripped[f] = m[f];
    return applyBlockToModel(applyBlockToModel(stripped, baseBlock), block);
  });
  const probe: CatalogProbe | null = typeof registry.find === "function" ? (p, id) => registry.find(p, id) ?? null : null;
  const api = block.api ?? baseModels[0].api;
  models = mergeBlockModels(models, block, (id) => ({ id, name: id, ...resolveLowerTiers(name, id, api, probe) }));

  const baseUrl = block.baseUrl ?? baseBlock.baseUrl ?? baseModels[0].baseUrl;
  const headers = { ...(baseBlock.headers ?? {}), ...(block.headers ?? {}) };
  const authHeader = block.authHeader ?? baseBlock.authHeader;
  let baseName = base;
  try { baseName = registry.getProviderDisplayName?.(base) ?? base; } catch { /* id */ }
  const suffix = entry.name ?? (name.startsWith(`${base}-`) ? name.slice(base.length + 1) : name);
  pi.registerProvider(name, {
    name: `${baseName} · ${suffix}`,
    ...(baseUrl ? { baseUrl } : {}),
    apiKey,
    ...(api ? { api: api as any } : {}),
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    ...(typeof authHeader === "boolean" ? { authHeader } : {}),
    models,
  } as any);
  ownedCopyIds.add(name);
  copyRowStates.set(name, { copyOf: base });
  onProvidersChanged?.();
  return models.length;
}

async function registerEntry(
  pi: ExtensionAPI,
  name: string,
  entry: ProviderEntry,
  prediscovered?: DiscoveredModel[],
): Promise<number> {
  // Record snapshot SYNCHRONOUSLY before awaiting discovery so the very
  // first providers_list push (typically fired from `session_start`
  // shortly after `activate()` kicked off async registerEntry calls) carries
  // the correct `custom: true` flags. Otherwise a slow / unreachable
  // /v1/models endpoint causes custom providers from
  // `~/.pi/agent/providers.json` to leak into Settings → Provider
  // Authentication → API Keys until the discovery probe resolves.
  // See change: fix-custom-provider-flag-race.
  if (entry.copyOf) return registerCopy(pi, name, entry);
  lastRegistered.set(name, snapshotOf(entry));

  // `prediscovered` (cache, startup or forced discovery) → NO `await` before
  // `pi.registerProvider` below, so a cache hit registers synchronously inside
  // `activate()`. A live discovery here records to the cache on success only;
  // a failure keeps today's `[]` ∪ native fallback and leaves the cache alone.
  // See change: register-custom-provider-models-at-activation (D2, D3).
  let discovered: DiscoveredModel[];
  if (prediscovered) {
    discovered = prediscovered;
  } else {
    const found = await tryDiscoverModels(entry.baseUrl, entry.apiKey);
    recordProviderModelCache(name, entry, found);
    discovered = found ?? [];
  }

  // Native user-authored `~/.pi/agent/models.json` entries for THIS provider
  // (read-only). These are the capability AUTHORITY — native metadata wins over
  // the api-typed enrichment fallback for a matching id. See change:
  // honor-native-models-json-metadata.
  const nativeForProvider = new Map<string, NativeModelEntry>();
  for (const e of loadNativeModels()) {
    if (e.provider === name) nativeForProvider.set(e.id, e);
  }

  // Metadata precedence per id: native models.json → registry probe
  // (`find(provider, id)`) → api-typed `enrichModelMetadata` fallback. The
  // former hardcoded 200k / 16k / $0 / no-reasoning was silently wrong for
  // Opus 4.6+/Sonnet 4.6+/GPT-5/Gemini-2.x proxied via OpenAI-compatible
  // endpoints. See resolveMetadata above, and changes:
  // enrich-custom-provider-model-metadata, honor-native-models-json-metadata.
  const registry = getModelRegistry();
  const probe: CatalogProbe | null =
    registry && typeof registry.find === "function"
      ? (provider, modelId) => registry.find(provider, modelId) ?? null
      : null;

  // Register the UNION of discovered ids and user-authored native ids, so a
  // model authored under `providers.<name>.models[]` but absent from
  // `/v1/models` (or when `/v1/models` is unreachable) still reaches the
  // session and the web UI — matching the server path (AC5).
  const advertisedById = new Map<string, AdvertisedModelMetadata>();
  for (const d of discovered) advertisedById.set(d.id, d.advertised);

  const unionIds: string[] = [];
  const seenIds = new Set<string>();
  for (const id of [...discovered.map((d) => d.id), ...nativeForProvider.keys()]) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    unionIds.push(id);
  }

  let models: any[] = unionIds.map((id) => {
    const meta = resolveMetadata(name, id, entry.api, probe, nativeForProvider.get(id), advertisedById.get(id));
    // Record enrichment confidence so models_list push sites can flag
    // assumed-vs-verified capabilities. Keyed by the registered provider name.
    enrichmentSource.set(`${name}/${id}`, meta.metadataSource);
    return { id, name: id, ...meta };
  });

  // Block: compat / modelOverrides merged into each model; models[] entries
  // added or replacing by id. See change: add-provider-advanced-settings (D6).
  const block = entry.block;
  if (block) {
    models = models.map((m) => applyBlockToModel(m, block));
    models = mergeBlockModels(models, block, (id) => {
      const meta = resolveLowerTiers(name, id, entry.api, probe);
      enrichmentSource.set(`${name}/${id}`, meta.metadataSource);
      return { id, name: id, ...meta };
    });
  }

  pi.registerProvider(name, {
    baseUrl: entry.baseUrl,
    apiKey: toRegisterApiKey(entry.apiKey),
    api: (entry.api ?? "openai-completions") as any,
    ...blockAuthFields(block),
    models,
  });

  // Notify bridge directly (same package — no cross-package event needed)
  onProvidersChanged?.();

  return models.length;
}

/**
 * Diff the current providers.json against the last-registered snapshot and
 * apply add / remove / change operations via `pi.registerProvider` and
 * `pi.unregisterProvider`. Called by the bridge's `credentials_updated`
 * handler so adding/editing/removing providers in the dashboard UI takes
 * effect without a session restart.
 *
 * Malformed providers.json or IO errors produce an empty diff and do not
 * throw, so the caller can still run `modelRegistry.refresh()` for other
 * credential updates.
 *
 * Serialized: each call runs after the previous one completed. Callers race
 * (`request_models` bypasses the inbound pump), and `registerEntry` records
 * `lastRegistered` before awaiting discovery -- an overlapping call would see
 * "no diff" and push a list missing the in-flight provider.
 * See change: refresh-models-on-provider-change (D4).
 *
 * `opts.force` names providers to treat as changed even when their entry is
 * unchanged — re-registering re-fetches `/models` and re-reads native
 * `models.json`. Names absent from providers.json are ignored.
 * See change: add-provider-models-refresh (D2).
 */
let reloadChain: Promise<unknown> = Promise.resolve();
export function reloadProviders(
  pi: ExtensionAPI,
  opts: { force?: readonly string[] } = {},
): Promise<{ added: string[]; removed: string[]; changed: string[] }> {
  const run = reloadChain.then(() => reloadProvidersNow(pi, new Set(opts.force ?? [])));
  reloadChain = run.catch(() => {});
  return run;
}

async function reloadProvidersNow(
  pi: ExtensionAPI,
  force: ReadonlySet<string>,
): Promise<{ added: string[]; removed: string[]; changed: string[] }> {
  piRef = pi;
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];

  let current: Record<string, ProviderEntry>;
  try {
    const loaded = loadProviders();
    // Unreadable → empty diff, `lastRegistered` untouched (design D5).
    if (loaded.kind === "unreadable") return { added, removed, changed };
    current = loaded.kind === "ok" ? loaded.providers : {};
  } catch {
    return { added, removed, changed };
  }

  // Next-state snapshots; a copy's carries its base fingerprint (resolved key,
  // base models.json block, base model ids). See change: add-provider-advanced-settings (D6).
  const nextSnap = new Map<string, RegisteredSnapshot>();
  const registry = getModelRegistry();
  for (const [name, entry] of Object.entries(current)) {
    const sharedKey = entry.copyOf && !entry.apiKey ? await resolveSharedKey(registry, entry.copyOf) : undefined;
    nextSnap.set(name, entry.copyOf ? snapshotOf(entry, baseFingerprint(registry, entry, sharedKey), entry.apiKey ? undefined : sharedKey) : snapshotOf(entry));
  }

  // Forced refresh: discover BEFORE unregistering; a failed fetch keeps the
  // working registration (a transient /models outage must not wipe a live
  // session's models). See change: add-provider-models-refresh.
  const forcedModels = new Map<string, DiscoveredModel[]>();
  for (const name of force) {
    const prev = lastRegistered.get(name);
    const next = current[name];
    if (!prev || !next || next.copyOf || !entriesEqual(prev, nextSnap.get(name)!)) continue;
    const found = await tryDiscoverModels(next.baseUrl, next.apiKey);
    recordProviderModelCache(name, next, found);
    if (found) forcedModels.set(name, found);
    else console.warn(`[dashboard] refresh of "${name}" skipped: model discovery failed; keeping current models`);
  }

  // Detect removals and changes against previous snapshot.
  for (const [name, prev] of lastRegistered) {
    const next = current[name];
    if (!next) {
      try {
        pi.unregisterProvider(name);
      } catch (err: any) {
        console.error(`[dashboard] unregisterProvider("${name}") failed: ${err?.message ?? String(err)}`);
      }
      lastRegistered.delete(name);
      copyRowStates.delete(name);
      removed.push(name);
    } else if (forcedModels.has(name) || !entriesEqual(prev, nextSnap.get(name)!)) {
      try {
        pi.unregisterProvider(name);
      } catch (err: any) {
        console.error(`[dashboard] unregisterProvider("${name}") failed: ${err?.message ?? String(err)}`);
      }
      lastRegistered.delete(name);
      changed.push(name);
    }
  }

  // Register new entries and changed entries (order-dependent: unregister ran first above).
  for (const [name, entry] of Object.entries(current)) {
    if (lastRegistered.has(name)) continue;
    try {
      await registerEntry(pi, name, entry, forcedModels.get(name));
      if (!added.includes(name) && !changed.includes(name)) {
        added.push(name);
      }
    } catch (err: any) {
      console.error(`[dashboard] registerProvider("${name}") failed: ${err?.message ?? String(err)}`);
    }
  }

  return { added, removed, changed };
}

// -- model:resolve helper -------------------------------------------------
//
// Unified resolver invoked by both the new `model:resolve` event handler and
// (potentially) other dashboard code paths. The single source of truth for
// turning a frontmatter/CLI ref into a Model object + auth.
//
// Probe shape (matches @blackbelt-technology/pi-dashboard-subagents):
//   { ref, resolved?, model?, thinkingLevel?, auth?, error?, available? }

type ThinkingLevel = "minimal" | "low" | "medium" | "high" | "xhigh" | "off";
const MODEL_RESOLVE_THINKING_LEVELS: readonly ThinkingLevel[] = [
  "minimal", "low", "medium", "high", "xhigh", "off",
];
const MODEL_RESOLVE_AVAILABLE_CAP = 20;

function splitThinkingSuffix(s: string): { base: string; thinking?: ThinkingLevel } {
  const i = s.lastIndexOf(":");
  if (i <= 0) return { base: s };
  const suffix = s.slice(i + 1).toLowerCase() as ThinkingLevel;
  if (MODEL_RESOLVE_THINKING_LEVELS.includes(suffix)) {
    return { base: s.slice(0, i), thinking: suffix };
  }
  return { base: s };
}

/** Minimal synchronous bus surface the alias seam needs (pi `pi.events`). */
interface AliasBus {
  emit(channel: string, data: unknown): void;
}

/** True when a bus listener pushed a prefix `ref` starts with on the presence probe. */
function aliasProviderPresent(events: AliasBus, ref: string): boolean {
  const presence: AliasProvidersProbe = { prefixes: [] };
  events.emit(MODEL_ALIAS_PROVIDERS, presence);
  return presence.prefixes.some((p) => typeof p === "string" && p !== "" && ref.startsWith(p));
}

/**
 * Expand an alias ref through the synchronous `model:expand-alias` sub-event.
 * Returns the literal (ref level beats literal level) or sets `probe.error` /
 * merges diagnostics into `probe.available` and returns undefined. No `await`
 * — `probe.model` must be set in the emitter's synchronous tick.
 * See change: extract-roles-from-core (design D1).
 */
function expandAliasOnBus(events: AliasBus, probe: any, ref: string): { literal: string; level?: string } | undefined {
  const { base, level } = splitCanonicalLevel(ref);
  const expansion: ExpandAliasProbe = { ref: base };
  events.emit(MODEL_EXPAND_ALIAS, expansion);
  if (typeof expansion.literal === "string" && expansion.literal.trim() !== "") {
    return { literal: expansion.literal.trim(), level };
  }
  if (expansion.available) probe.available = { ...(probe.available ?? {}), ...expansion.available };
  if (typeof expansion.error === "string" && expansion.error !== "") {
    probe.error = expansion.error;
  } else {
    probe.error = noAliasProviderError(ref);
    console.warn(`[dashboard] model:resolve: ${probe.error}`);
  }
  return undefined;
}

let aliasProviderOnly = false;

/**
 * TEST FLAG (P3-P6): disable the in-core `@` fallback so every `@` ref goes
 * through `model:expand-alias` (no provider → the generic error, as after P7).
 * Provider-path tests also run in this mode. Deleted with the fallback in P7.
 * See change: extract-roles-from-core (design "Phases" P2/P3).
 */
export function __setAliasProviderOnlyForTests(on: boolean): void {
  aliasProviderOnly = on;
}

async function resolveModelProbe(probe: any, ref: string, events?: AliasBus): Promise<void> {
  // 1) Alias indirection. A present bus alias provider (presence probe) owns
  //    `@` refs; the in-core role reader below is the P2-P6 fallback used only
  //    when NO provider is present. See change: extract-roles-from-core (D1).
  let literal = ref;
  let refLevel: string | undefined;
  if (literal.startsWith("@") && events && (aliasProviderOnly || aliasProviderPresent(events, literal))) {
    const expanded = expandAliasOnBus(events, probe, ref);
    if (!expanded) return;
    literal = expanded.literal;
    refLevel = expanded.level;
  } else if (literal.startsWith("@")) {
    const roleName = literal.slice(1);
    if (!roleName) {
      probe.error = `Invalid role alias "${ref}": empty role name.`;
      return;
    }
    // Single source of truth for role reads: role-manager's lookupRole()
    // accessor owns the providers.json#roles slice. See spec
    // dashboard-roles-ownership + design D10.
    const { literal: mapped } = lookupRole(literal);
    if (!mapped) {
      probe.error = `Role "${ref}" is not assigned in ~/.pi/agent/providers.json#roles.`;
      probe.available = { ...(probe.available ?? {}), roles: loadRoleConfig().roles };
      return;
    }
    literal = mapped;
  }

  // 2) Parse :thinking suffix.
  const { base, thinking } = splitThinkingSuffix(literal);
  if (refLevel) probe.thinkingLevel = refLevel;
  else if (thinking) probe.thinkingLevel = thinking;

  // 3) Resolve to a Model via registry.
  const registry = getModelRegistry();
  if (!registry) {
    probe.error = `Model registry unavailable — cannot resolve "${ref}".`;
    return;
  }

  let model: any | undefined;
  if (base.includes("/")) {
    const slash = base.indexOf("/");
    const provider = base.slice(0, slash);
    const id = base.slice(slash + 1);
    model = registry.find(provider, id);
  } else {
    const all = registry.getAll?.() ?? [];
    model = all.find((m: any) => m && m.id === base);
  }

  if (!model) {
    probe.error = `No model matched "${ref}"${literal !== ref ? ` (resolved to "${literal}")` : ""}.`;
    const all = registry.getAll?.() ?? [];
    const ids = all
      .map((m: any) => m && m.id)
      .filter((s: any): s is string => typeof s === "string" && s.length > 0)
      .slice(0, MODEL_RESOLVE_AVAILABLE_CAP);
    if (ids.length > 0) {
      probe.available = { ...(probe.available ?? {}), models: ids };
    }
    return;
  }

  // 4) Populate probe.
  probe.model = model;
  probe.resolved = `${model.provider ?? base.split("/")[0]}/${model.id ?? base}`;
  try {
    probe.auth = await registry.getApiKeyAndHeaders(model);
  } catch {
    probe.auth = { ok: false, error: "Auth resolution failed" };
  }
}

// -- Startup registration (pi resolves --model after factories settle) ----
//
// pi awaits every extension factory and flushes queued `registerProvider`
// calls before resolving `--model`. A cached list is registered synchronously;
// the provider pi itself will resolve, when custom and uncached, gets ONE live
// discovery bounded by STARTUP_DISCOVERY_TIMEOUT_MS that the bridge factory
// awaits. See change: register-custom-provider-models-at-activation (D1, D2).

export const STARTUP_DISCOVERY_TIMEOUT_MS = 5_000;

let startupPromise: Promise<void> = Promise.resolve();

/** The startup registration promise of the last `activate()`. Never rejects. */
export function awaitStartupProviderModels(): Promise<void> {
  return startupPromise;
}

/**
 * The custom provider pi will resolve at startup, parsed from argv as pi does:
 * `--provider <p>` wins; else `--model <p>/<id>` (text before the FIRST `/`);
 * a bare id (fuzzy match) or a non-custom provider → `undefined`. Compared
 * case-insensitively; returns the providers.json spelling.
 */
export function startupTargetProvider(
  argv: readonly string[],
  customNames: Iterable<string>,
): string | undefined {
  let provider: string | undefined;
  let model: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") break;
    if (a === "--provider" && i + 1 < argv.length) provider = argv[++i];
    else if (a === "--model" && i + 1 < argv.length) model = argv[++i];
  }
  let wanted = provider;
  if (!wanted && model) {
    const slash = model.indexOf("/");
    if (slash > 0) wanted = model.slice(0, slash);
  }
  if (!wanted) return undefined;
  const lower = wanted.toLowerCase();
  for (const n of customNames) if (n.toLowerCase() === lower) return n;
  return undefined;
}

/** Live discovery under a hard wall-clock bound; `null` on failure/timeout. */
function boundedDiscovery(entry: ProviderEntry, ms: number): Promise<DiscoveredModel[] | null> {
  const ctrl = new AbortController();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      ctrl.abort();
      resolve(null);
    }, ms);
    tryDiscoverModels(entry.baseUrl, entry.apiKey, ctrl.signal).then(
      (found) => { clearTimeout(timer); resolve(found); },
      () => { clearTimeout(timer); resolve(null); },
    );
  });
}

// -- Extension entry point ------------------------------------------------

export function activate(pi: ExtensionAPI, argv: readonly string[] = process.argv) {
  piRef = pi;
  // Unreadable is treated like absent here: nothing is registered yet, so
  // nothing is lost. See change: list-models-auto-resync (design D5).
  const loaded = loadProviders();
  const providers = loaded.kind === "ok" ? loaded.providers : {};

  // Register providers (async discovery, fire-and-forget at startup).
  // Startup registrations join `reloadChain` so a re-sync arriving during
  // discovery waits instead of seeing "no diff". See change:
  // refresh-models-on-provider-change (D4).
  const startup: Promise<unknown>[] = [];
  for (const [name, entry] of Object.entries(providers)) {
    // Register the auth config SYNCHRONOUSLY, before kicking off the async
    // registerEntry() (which awaits a up-to-10s /v1/models discovery). This
    // populates `providerRequestConfigs` with the apiKey the instant the
    // session starts, so spawned flow/subagent sessions — which inherit THIS
    // session's ModelRegistry instance (pi-flows via `options.modelRegistry`,
    // pi-dashboard-subagents via `ctx.modelRegistry`) — never spawn into the
    // discovery window and fail with `No API key found for <provider>`.
    // `models` is intentionally OMITTED (ProviderConfig.models is optional):
    // this stores only the auth (storeProviderRequestConfig) and leaves any
    // existing catalog untouched (the model-replacement branch is guarded by
    // models.length > 0). registerEntry() below then adds the discovered
    // models via a full re-registration. See change: fix-flow-agent-model-resolution.
    // A copy has no discovery and no own endpoint: it registers from its base in registerEntry.
    if (entry.copyOf) continue;
    preRegisterProviderAuth(pi, name, entry);

    // Usable cache entry → register its models now, synchronously (no await
    // precedes `pi.registerProvider` on the prediscovered path).
    const cached = readProviderModelCache(name, entry);
    if (cached) {
      registerEntry(pi, name, entry, cached).catch((err: any) => {
        console.error(
          `[dashboard] cached registration of "${name}" failed during activate(): ${err?.message ?? String(err)}`,
        );
      });
    }
  }

  const startupTarget = startupTargetProvider(argv, Object.keys(providers));
  const target = startupTarget && !providers[startupTarget]?.copyOf ? startupTarget : undefined;
  const targetCached = target !== undefined && readProviderModelCache(target, providers[target]) !== null;
  let awaited: Promise<void> = Promise.resolve();

  for (const [name, entry] of Object.entries(providers)) {
    const background = () =>
      registerEntry(pi, name, entry).catch((err: any) => {
        console.error(
          `[dashboard] registerEntry("${name}") failed during activate(): ${err?.message ?? String(err)}`,
        );
      });
    if (name === target && !targetCached) {
      // The startup discovery IS this provider's discovery: success registers
      // + records; failure falls back to the unchanged background path.
      const startupDiscovery = boundedDiscovery(entry, STARTUP_DISCOVERY_TIMEOUT_MS).then(async (found) => {
        if (found && found.length > 0) {
          recordProviderModelCache(name, entry, found);
          await registerEntry(pi, name, entry, found);
          return null;
        }
        console.warn(`[dashboard] startup discovery for "${name}" failed; falling back to background discovery`);
        return background;
      }).catch((err: any) => {
        console.warn(`[dashboard] startup discovery for "${name}" failed: ${err?.message ?? String(err)}`);
        return background;
      });
      awaited = startupDiscovery.then(() => undefined);
      startup.push(startupDiscovery.then((fallback) => fallback?.()));
    } else {
      startup.push(background());
    }
  }
  startupPromise = awaited.catch(() => undefined);
  reloadChain = reloadChain.then(() => Promise.all(startup));

  // ── Event API: Model Resolution ─────────────────────────────────────
  //
  // Primary handler resolves any model reference — `@role`, literal
  // `provider/model[:thinking]`, or bare `model-id` — against the registry
  // and providers.json#roles.

  // Spec: dashboard-model-resolution — "One listener at activation",
  // "Cooperative early-return", "Thinking suffix parsed before registry
  // lookup". The :thinking suffix is parsed inside resolveModelProbe via
  // splitThinkingSuffix() BEFORE the registry.find / registry.getAll call.
  pi.events.on("model:resolve", async (probe: any) => {
    if (!probe || probe.model) return; // cooperative early-return
    const ref: unknown = probe.ref;
    if (typeof ref !== "string" || ref.trim() === "") return;
    await resolveModelProbe(probe, ref.trim(), pi.events);
  });

  pi.events.on("models:get-available", (data: any) => {
    const registry = getModelRegistry();
    if (!registry) {
      data.models = [];
      return;
    }
    try {
      const available = registry.getAvailable?.() ?? registry.getAll?.() ?? [];
      data.models = available.map((m: any) => ({
        provider: m.provider,
        id: m.id,
        name: m.name ?? m.id,
      }));
    } catch {
      data.models = [];
    }
  });

  // ── Session lifecycle ──────────────────────────────────────────────

  pi.on("model_select", async (_event, ctx) => {
    // Also capture modelRegistry here as a belt-and-suspenders in case
    // session_start ran before activate() finished in some edge case.
    if (!modelRegistryRef && ctx.modelRegistry) {
      modelRegistryRef = ctx.modelRegistry;
    }
    if (ctx.model) {
      currentSessionProvider = ctx.model.provider ?? "";
      currentSessionModelId = ctx.model.id ?? "";
    }
  });

  pi.on("session_start", async (_event, ctx) => {
    // Capture the modelRegistry reference the first time we see it, then
    // re-register already-registered providers so their model metadata gets
    // enriched from pi's catalog (they were registered at activate() before
    // any ctx was available, so they currently carry fallback defaults).
    // See change: enrich-custom-provider-model-metadata.
    if (!modelRegistryRef && ctx.modelRegistry) {
      modelRegistryRef = ctx.modelRegistry;
      if (lastRegistered.size > 0) {
        // Force re-registration: clear snapshot so reloadProviders re-adds all
        // entries (which will now probe the captured registry).
        const names = Array.from(lastRegistered.keys());
        // Runs on `reloadChain` so an overlapping re-sync (selector open)
        // waits instead of reading the cleared-then-restored snapshot as
        // "no diff". See change: refresh-models-on-provider-change (D4).
        const reenrich = reloadChain.then(async () => {
          lastRegistered.clear();
          for (const name of names) {
            const entry = providers[name];
            if (entry) {
              try {
                await registerEntry(pi, name, entry);
              } catch (err: any) {
                console.error(`[dashboard] re-registerProvider("${name}") failed: ${err?.message ?? String(err)}`);
              }
            }
          }
        });
        reloadChain = reenrich;
        await reenrich;

        // If the session's currently-selected model belongs to one of the
        // providers we just re-registered, re-apply it via pi.setModel() so
        // the snapshot on agent.state.model picks up the enriched metadata
        // (reasoning / contextWindow / cost). Without this, pi's session
        // still holds the pre-enrichment descriptor with reasoning: false,
        // causing setThinkingLevel to clamp to "off" even though the registry
        // now has reasoning: true. See change: enrich-custom-provider-model-metadata.
        const current = ctx.model as any;
        if (current?.provider && current?.id && names.includes(current.provider)) {
          try {
            const refreshed = ctx.modelRegistry.find(current.provider, current.id);
            if (refreshed && (pi as any).setModel) {
              await (pi as any).setModel(refreshed);
            }
          } catch (err: any) {
            console.error(`[dashboard] re-setModel after enrichment failed: ${err?.message ?? String(err)}`);
          }
        }
      }
    }

    if (ctx.model) {
      currentSessionProvider = ctx.model.provider ?? "";
      currentSessionModelId = ctx.model.id ?? "";
    }

    // Warn about providers missing API keys
    for (const [name, entry] of Object.entries(providers)) {
      if (!entry.copyOf && !hasApiKey(name, entry)) {
        const hint = entry.apiKey.startsWith("$")
          ? `Set ${entry.apiKey}`
          : "Check API key";
        ctx.ui.notify(
          `${name}: ${hint} or add "${name}" to ~/.pi/agent/auth.json`,
          "warning",
        );
      }
    }
  });
}
