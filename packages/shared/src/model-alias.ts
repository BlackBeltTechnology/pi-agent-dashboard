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
