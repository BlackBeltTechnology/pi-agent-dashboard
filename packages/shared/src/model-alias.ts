/**
 * Generic alias-ref seam contract (no role knowledge). A plugin gives meaning
 * to alias refs (`@<name>[:level]`); core only offers them to the provider.
 *
 * Session bus (pi `pi.events`, synchronous emit — answer in the SYNC part of a
 * handler):
 *   - `model:alias-providers` — presence probe; each provider pushes its prefix
 *     onto `probe.prefixes`.
 *   - `model:expand-alias` — core offers the bare alias (`{ ref: "@fast" }`, a
 *     canonical `:level` already split off); the owner of the prefix sets either
 *     `literal` or `error` (+ optional `reason`, `available`). A provider leaves
 *     an already-answered probe untouched.
 *   - `model:alias-defaults` — `{ purpose }`; the provider sets `refs`.
 *
 * Server: `host.registerAliasProvider(...)` + the host-owned `model.aliases`
 * service facade (dashboard-plugin-runtime).
 *
 * Pure, Node-builtin-free (client-bundled). See change: extract-roles-from-core
 * (design D1, D2, D7).
 */
import { parseModelRef, splitCanonicalLevel } from "./model-ref.js";

export const MODEL_EXPAND_ALIAS = "model:expand-alias";
export const MODEL_ALIAS_PROVIDERS = "model:alias-providers";
export const MODEL_ALIAS_DEFAULTS = "model:alias-defaults";

/** Service key under which the host publishes its alias facade. */
export const MODEL_ALIASES_SERVICE = "model.aliases";

/** Purposes a provider supplies default refs for. */
export type AliasPurpose = "naming" | "brief" | "completion-test";

/** A provider's answer for one alias. `{ literal }` or `{ error, reason?, available? }`. */
export interface AliasExpansion {
  literal?: string;
  error?: string;
  reason?: string;
  available?: Record<string, unknown>;
}

/** `model:expand-alias` probe. */
export interface ExpandAliasProbe extends AliasExpansion {
  ref: string;
}

/** `model:alias-providers` presence probe. */
export interface AliasProvidersProbe {
  prefixes: string[];
}

/** `model:alias-defaults` probe. */
export interface AliasDefaultsProbe {
  purpose: AliasPurpose;
  refs?: string[];
}

/** Generic error when no provider answered an alias ref (names the ref, no plugin). */
export function noAliasProviderError(ref: string): string {
  return `No alias provider answered "${ref}".`;
}

/** The optional user override keys (`config.ts`, D7). Absent by default; never seeded. */
export interface AliasDefaultOverrides {
  namingModelRefs?: string[];
  briefModelRef?: string;
}

/** The override for `purpose`, or undefined when none is set. `completion-test` has no override key. */
export function aliasDefaultOverride(purpose: AliasPurpose, cfg: AliasDefaultOverrides | undefined): string[] | undefined {
  if (purpose === "naming" && Array.isArray(cfg?.namingModelRefs)) return [...cfg.namingModelRefs];
  if (purpose === "brief" && typeof cfg?.briefModelRef === "string" && cfg.briefModelRef !== "") return [cfg.briefModelRef];
  return undefined;
}

/**
 * Default refs for `purpose`: the user override when set, else the provider's
 * defaults (`providerRefs`, read lazily), else `[]`. Pure: never writes config.
 */
export function aliasDefaultRefs(
  purpose: AliasPurpose,
  cfg: AliasDefaultOverrides | undefined,
  providerRefs: (purpose: AliasPurpose) => string[],
): string[] {
  return aliasDefaultOverride(purpose, cfg) ?? providerRefs(purpose);
}

/** Session-bus provider defaults via the synchronous `model:alias-defaults` probe (`[]` when no provider answers). */
export function busAliasDefaultRefs(events: { emit(channel: string, data: unknown): void }, purpose: AliasPurpose): string[] {
  const probe: AliasDefaultsProbe = { purpose };
  events.emit(MODEL_ALIAS_DEFAULTS, probe);
  return Array.isArray(probe.refs) ? probe.refs.filter((r): r is string => typeof r === "string") : [];
}

/** Anything that expands a BARE alias (the server `model.aliases` facade, a test provider). */
export interface AliasExpander {
  expand(ref: string): AliasExpansion | undefined;
  /** True when some provider owns `ref`'s prefix (the facade's `has`). */
  has?(ref: string): boolean;
}

/** A model ref resolved through an alias expander (same fields as the old role resolver's result). */
export interface ResolvedAliasRef {
  kind: "direct" | "alias";
  /** Concrete `provider/id` (no level). Absent when unresolved. */
  model?: string;
  provider?: string;
  id?: string;
  level?: string;
  /** Alias name without the prefix when `kind === "alias"`. */
  alias?: string;
  /** Why the ref did not resolve: the parse reason, else the provider's `reason`, else its `error`. */
  unresolved?: string;
  /** True when the expander is absent or no provider owns the alias prefix. */
  noProvider?: boolean;
}

function concreteRef(model: string, level: string | undefined): Pick<ResolvedAliasRef, "model" | "provider" | "id" | "level"> {
  const slash = model.indexOf("/");
  const out: Pick<ResolvedAliasRef, "model" | "provider" | "id" | "level"> = { model };
  if (slash > 0) {
    out.provider = model.slice(0, slash);
    out.id = model.slice(slash + 1);
  }
  if (level) out.level = level;
  return out;
}

/**
 * Resolve a stored model ref: a direct `provider/id[:level]` as is; an alias
 * `@name[:level]` by offering the BARE `@name` to `aliases` (read per call by
 * the caller — never captured). Level precedence: ref level > the literal's
 * level. Pure and TOTAL (never throws). See change: extract-roles-from-core (D2).
 */
export function resolveAliasRef(ref: string, aliases: AliasExpander | undefined): ResolvedAliasRef {
  const parsed = parseModelRef(ref);
  if (parsed.kind === "invalid") return { kind: "direct", unresolved: parsed.reason };
  if (parsed.kind === "direct") return { kind: "direct", ...concreteRef(parsed.model, parsed.level) };
  const bare = `@${parsed.role}`;
  const noProvider = aliases === undefined || aliases.has?.(bare) === false;
  let answer: AliasExpansion | undefined;
  try {
    answer = aliases?.expand(bare);
  } catch {
    answer = undefined; // a throwing provider is "no answer" (TOTAL)
  }
  const literal = typeof answer?.literal === "string" ? answer.literal.trim() : "";
  if (literal === "") {
    const unresolved = answer?.reason || answer?.error || noAliasProviderError(bare);
    return { kind: "alias", alias: parsed.role, unresolved, ...(noProvider ? { noProvider: true } : {}) };
  }
  const { base, level } = splitCanonicalLevel(literal);
  return { kind: "alias", alias: parsed.role, ...concreteRef(base, parsed.level ?? level) };
}
