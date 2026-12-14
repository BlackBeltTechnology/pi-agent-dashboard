/**
 * Server-side application of a built-in provider's `models.json` block.
 *
 * Two halves (design D4):
 *   - `authSideConfig` → the `{ baseUrl, headers, authHeader, apiKey }` handed to
 *     `runtime.registerProvider`; pi's composer applies it in `getAuth`.
 *   - `applyBlockToModels` → the model-side fields (`baseUrl`, `compat`, `models[]`,
 *     `modelOverrides`) applied to the built-in model copies, a port of pi's
 *     `provider-composer.js` (`applyModelsJson` + overrides) kept in pi's order and
 *     parity-tested against pi.
 *
 * The server never runs a `!command`: such a value is dropped and reported.
 * `$NAME` is resolved from the server env, `$$`/`$!` are pi's escapes.
 *
 * See change: add-provider-advanced-settings (D4, tasks 1.3 / 1.9).
 */
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";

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

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const ENV_NAME_PREFIX = /^[A-Za-z_][A-Za-z0-9_]*/;

export type ResolvedValue =
  | { kind: "value"; value: string }
  | { kind: "command" }
  | { kind: "unset"; names: string[] };

/** Resolve a pi config value (literal / `$NAME` / `${NAME}` / `$$` / `$!`) — never runs a command. */
export function resolveBlockValue(config: string, env: NodeJS.ProcessEnv = process.env): ResolvedValue {
  if (config.startsWith("!")) return { kind: "command" };
  let out = "";
  const missing: string[] = [];
  let i = 0;
  while (i < config.length) {
    const d = config.indexOf("$", i);
    if (d < 0) {
      out += config.slice(i);
      break;
    }
    out += config.slice(i, d);
    const next = config[d + 1];
    if (next === "$" || next === "!") {
      out += next;
      i = d + 2;
      continue;
    }
    if (next === "{") {
      const end = config.indexOf("}", d + 2);
      if (end < 0) {
        out += "$";
        i = d + 1;
        continue;
      }
      const name = config.slice(d + 2, end);
      if (ENV_NAME.test(name)) {
        const v = env[name];
        if (v) out += v;
        else missing.push(name);
      } else out += config.slice(d, end + 1);
      i = end + 1;
      continue;
    }
    const m = config.slice(d + 1).match(ENV_NAME_PREFIX);
    if (m) {
      const v = env[m[0]];
      if (v) out += v;
      else missing.push(m[0]);
      i = d + 1 + m[0].length;
      continue;
    }
    out += "$";
    i = d + 1;
  }
  return missing.length ? { kind: "unset", names: missing } : { kind: "value", value: out };
}

export interface AuthSide {
  baseUrl?: string;
  headers?: Record<string, string>;
  authHeader?: boolean;
  apiKey?: string;
  /** Fields dropped because they hold a `!command` (`apiKey` | `headers.<name>`). */
  commandFields: string[];
  /** Fields dropped because a referenced `$NAME` is unset on the server. */
  unsetFields: string[];
}

/** Auth-side fields of a built-in block, resolved and literal-escaped for `registerProvider`. */
export function authSideConfig(block: ProviderBlock, env: NodeJS.ProcessEnv = process.env): AuthSide {
  const out: AuthSide = { commandFields: [], unsetFields: [] };
  // A Radius block keeps the built-in endpoint (pi: models keep their baseUrl).
  if (typeof block.baseUrl === "string" && block.baseUrl && (block as { oauth?: unknown }).oauth !== "radius") {
    out.baseUrl = block.baseUrl;
  }
  if (typeof block.authHeader === "boolean") out.authHeader = block.authHeader;
  const take = (field: string, raw: unknown): string | undefined => {
    if (typeof raw !== "string") return undefined;
    const r = resolveBlockValue(raw, env);
    if (r.kind === "command") out.commandFields.push(field);
    else if (r.kind === "unset") out.unsetFields.push(field);
    else return literalConfigValue(r.value);
    return undefined;
  };
  const key = take("apiKey", block.apiKey);
  if (key !== undefined) out.apiKey = key;
  if (block.headers && typeof block.headers === "object") {
    const headers: Record<string, string> = {};
    for (const [name, raw] of Object.entries(block.headers)) {
      const v = take(`headers.${name}`, raw);
      if (v !== undefined) headers[name] = v;
    }
    if (Object.keys(headers).length > 0) out.headers = headers;
  }
  return out;
}

/** True when the block holds an `apiKey` that is a `!command`. */
function hasCommandApiKey(block: ProviderBlock): boolean {
  return typeof block.apiKey === "string" && block.apiKey.startsWith("!");
}

// ── model side (port of pi provider-composer.js) ────────────────────────────

type Rec = Record<string, any>;
const own = (o: unknown, k: string): boolean => typeof o === "object" && o !== null && Object.hasOwn(o, k);

function mergeCompat(base: Rec | undefined, override: Rec | undefined): Rec | undefined {
  if (!override) return base;
  const merged: Rec = { ...base, ...override };
  for (const key of ["openRouterRouting", "vercelGatewayRouting", "chatTemplateKwargs", "chatTemplateArgs"]) {
    const b = base?.[key];
    const o = override[key];
    if ((typeof b === "object" && b !== null) || (typeof o === "object" && o !== null)) merged[key] = { ...b, ...o };
  }
  return merged;
}

function mergeInputLimits(base: Rec | undefined, override: Rec | undefined): Rec | undefined {
  if (!override) return base;
  return {
    ...base,
    ...override,
    images: override.images
      ? {
          ...base?.images,
          ...override.images,
          resize: override.images.resize ? { ...base?.images?.resize, ...override.images.resize } : base?.images?.resize,
        }
      : base?.images,
  };
}

function mergeSamplingByLevel(base: Rec | undefined, override: Rec | undefined): Rec | undefined {
  if (!override) return base;
  const merged: Rec = { ...base };
  for (const level of ["off", "minimal", "low", "medium", "high", "xhigh", "max"]) {
    if (override[level]) merged[level] = { ...base?.[level], ...override[level] };
  }
  return merged;
}

function applyModelOverride(model: Rec, o: Rec): Rec {
  return {
    ...model,
    name: o.name ?? model.name,
    reasoning: o.reasoning ?? model.reasoning,
    thinkingLevelMap: o.thinkingLevelMap ? { ...model.thinkingLevelMap, ...o.thinkingLevelMap } : model.thinkingLevelMap,
    input: o.input ?? model.input,
    inputLimits: mergeInputLimits(model.inputLimits, o.inputLimits),
    cost: o.cost
      ? {
          input: o.cost.input ?? model.cost?.input,
          output: o.cost.output ?? model.cost?.output,
          cacheRead: o.cost.cacheRead ?? model.cost?.cacheRead,
          cacheWrite: o.cost.cacheWrite ?? model.cost?.cacheWrite,
          tiers: o.cost.tiers ?? model.cost?.tiers,
        }
      : model.cost,
    promptCache: o.promptCache ? { ...model.promptCache, ...o.promptCache } : model.promptCache,
    contextWindow: o.contextWindow ?? model.contextWindow,
    // A configured window clears the synthesis marker. See change: authoritative-context-window (D5).
    ...(o.contextWindow !== undefined ? { contextWindowDefaulted: false } : {}),
    maxTokens: o.maxTokens ?? model.maxTokens,
    samplingParams: o.samplingParams ? { ...model.samplingParams, ...o.samplingParams } : model.samplingParams,
    samplingParamsByThinkingLevel: mergeSamplingByLevel(model.samplingParamsByThinkingLevel, o.samplingParamsByThinkingLevel),
    compat: mergeCompat(model.compat, o.compat),
  };
}

function findDefaults(models: Rec[], id: string, api: string | undefined): Rec | undefined {
  return (
    models.find((m) => m.id === id) ??
    (api ? models.find((m) => m.api === api) : undefined) ??
    models.find((m) => m.api === "openai-completions") ??
    models[0]
  );
}

function modelFromJson(providerId: string, def: Rec, block: Rec, defaults: Rec | undefined): Rec {
  const api = def.api ?? block.api ?? defaults?.api;
  if (!api) throw new Error(`Provider ${providerId}, model ${def.id}: no "api" specified. Set at provider or model level.`);
  const baseUrl = def.baseUrl ?? block.baseUrl ?? defaults?.baseUrl;
  if (!baseUrl) throw new Error(`Provider ${providerId}: "baseUrl" is required when defining custom models.`);
  return {
    id: def.id,
    name: def.name ?? def.id,
    api,
    provider: providerId,
    baseUrl,
    reasoning: def.reasoning ?? false,
    thinkingLevelMap: def.thinkingLevelMap,
    input: def.input ?? ["text"],
    inputLimits: def.inputLimits,
    cost: def.cost ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    promptCache: def.promptCache,
    contextWindow: def.contextWindow ?? 128000,
    // Marks a SYNTHESIZED window (never a fact). See change: authoritative-context-window (D5).
    contextWindowDefaulted: def.contextWindow === undefined,
    maxTokens: def.maxTokens ?? 16384,
    samplingParams: def.samplingParams,
    samplingParamsByThinkingLevel: def.samplingParamsByThinkingLevel,
    headers: undefined,
    compat: mergeCompat(block.compat, def.compat),
  };
}

export interface BlockModelsResult {
  models: Rec[];
  /** `provider/id`-less model ids whose own (model-level) headers hold a command or an unset `$NAME`. */
  commandModelIds: Set<string>;
  unsetHeaderModelIds: Set<string>;
}

/**
 * Apply a built-in block's model-side fields in pi's order: provider `baseUrl` +
 * `compat` onto every model, `models[]` upserts (replace same id, own `baseUrl`
 * wins), `modelOverrides.<id>` last. Model-level `headers` (a `models[]` entry /
 * override) are resolved onto `model.headers`; a command value is dropped and the
 * model id recorded. Throws pi's message when the block cannot compose.
 */
export function applyBlockToModels(
  providerId: string,
  base: readonly Rec[],
  block: ProviderBlock,
  env: NodeJS.ProcessEnv = process.env,
): BlockModelsResult {
  const b = block as Rec;
  const radius = b.oauth === "radius";
  let models: Rec[] = base.map((m) => ({
    ...m,
    baseUrl: radius ? m.baseUrl : (b.baseUrl ?? m.baseUrl),
    compat: mergeCompat(m.compat, b.compat),
  }));

  for (const def of Array.isArray(b.models) ? (b.models as Rec[]) : []) {
    const idx = models.findIndex((m) => m.id === def.id);
    const defaults = findDefaults(models, def.id, def.api ?? b.api);
    const model = modelFromJson(providerId, def, b, defaults);
    if (idx >= 0) models[idx] = model;
    else models.push(model);
  }

  const commandModelIds = new Set<string>();
  const unsetHeaderModelIds = new Set<string>();
  const defs = new Map<string, Rec>();
  for (const def of Array.isArray(b.models) ? (b.models as Rec[]) : []) defs.set(def.id, def);

  models = models.map((m) => {
    let out = m;
    if (own(b.modelOverrides, m.id)) out = applyModelOverride(out, b.modelOverrides[m.id]);
    // pi order: override headers < models[] entry headers
    const raw = { ...(own(b.modelOverrides, m.id) ? b.modelOverrides[m.id].headers : undefined), ...defs.get(m.id)?.headers };
    const headers: Record<string, string> = {};
    for (const [name, value] of Object.entries(raw)) {
      if (typeof value !== "string") continue;
      const r = resolveBlockValue(value, env);
      if (r.kind === "command") commandModelIds.add(m.id);
      else if (r.kind === "unset") unsetHeaderModelIds.add(m.id);
      else headers[name] = r.value;
    }
    return Object.keys(headers).length ? { ...out, headers: { ...out.headers, ...headers } } : out;
  });
  return { models, commandModelIds, unsetHeaderModelIds };
}
