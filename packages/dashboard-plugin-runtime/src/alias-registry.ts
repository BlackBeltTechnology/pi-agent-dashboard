/**
 * Browser alias registry (change: extract-roles-from-core, design D3).
 *
 * A module-level store, modelled on `slot-claims-invalidation.ts`: a plugin
 * client registers ONE provider per alias prefix (`{ prefix, list, resolve,
 * subscribe }`); core surfaces read only this registry (list / resolve /
 * subscribe) through `useSyncExternalStore`. A provider that registered but
 * has not delivered its first snapshot answers `resolving`. The alias tab is
 * hidden only when no provider registered once client plugins finished
 * loading (`markClientPluginsLoaded`).
 *
 * Snapshots are a primitive version number (stable between changes, so React
 * never sees an uncached `getSnapshot`); a provider notification whose list
 * content is unchanged does not bump it. No role knowledge — names are opaque.
 *
 * A provider registered by a DISABLED plugin stays in its slot but is
 * invisible (no list / resolve / tab) while its owner is outside the enabled
 * set (`setAliasProviderEnabledSet`, mirrors `setSessionReducerEnabledSet`).
 *
 * Meaningful only while host and plugin client entries resolve to ONE
 * `dashboard-plugin-runtime` module instance (as for slot-claims).
 */
import { splitCanonicalLevel } from "@blackbelt-technology/pi-dashboard-shared/model-ref.js";
import { useMemo, useSyncExternalStore } from "react";

/** One alias in a provider snapshot. */
export interface AliasEntry {
  /** Bare name (`planning`). */
  name: string;
  /** Current literal (`provider/id[:level]`); absent = unassigned. */
  literal?: string;
  /** Provider's short unresolved reason, when unassigned. */
  reason?: string;
  /** Provider-specific extras (e.g. a custom-alias flag); opaque to core. */
  meta?: Record<string, unknown>;
}

/** A provider's answer for one BARE alias ref. */
export type ProviderAliasAnswer =
  | { state: "resolving" }
  | { state: "resolved"; literal: string }
  | { state: "unresolved"; reason?: string; error?: string };

export interface BrowserAliasProvider {
  /** Owned prefix (e.g. `"@"`). */
  prefix: string;
  /** Current aliases; `undefined` until the first snapshot arrived (resolving). */
  list(): AliasEntry[] | undefined;
  /** Answer for a BARE alias (`@name`, canonical `:level` already split off). */
  resolve(ref: string): ProviderAliasAnswer;
  /** Fire `cb` on every provider change. Returns the unsubscribe fn. */
  subscribe(cb: () => void): () => void;
  /**
   * Optional display name of the alias set currently in force (e.g. the roles
   * plugin's active named preset); `null`/absent when none. Opaque to core,
   * which only names it next to an unresolved alias.
   */
  scope?(): string | null | undefined;
}

/** Registry answer for any ref (ref level beats the literal's level). */
export type AliasResolution =
  | { state: "no-provider" }
  | { state: "resolving" }
  | { state: "resolved"; literal: string; model: string; level?: string }
  | { state: "unresolved"; reason?: string; error?: string };

interface Slot {
  pluginId: string;
  provider: BrowserAliasProvider;
  unsubscribe: () => void;
  fingerprint: string;
}

const slots = new Map<string, Slot>();
const listeners = new Set<() => void>();
let version = 0;
let clientPluginsLoaded = false;
/** Enabled plugin ids (`null` = no filter, every registered provider is live). */
let enabledSet: ReadonlySet<string> | null = null;
let cachedList: { version: number; list: AliasEntry[] } | null = null;

function bump(): void {
  version += 1;
  for (const l of listeners) l();
}

function fingerprintOf(provider: BrowserAliasProvider): string {
  try {
    return JSON.stringify([provider.list() ?? null, provider.scope?.() ?? null]);
  } catch {
    return "\u0000error";
  }
}

function isLive(slot: Slot | undefined): slot is Slot {
  return slot !== undefined && (enabledSet === null || enabledSet.has(slot.pluginId));
}

function slotFor(ref: string): Slot | undefined {
  for (const [prefix, slot] of slots) if (ref.startsWith(prefix) && isLive(slot)) return slot;
  return undefined;
}

/**
 * Register `provider` for its prefix on behalf of `pluginId`. One provider per
 * prefix: a different plugin is refused (one `console.warn` naming both); the
 * owning plugin may re-register (reload). Returns false when refused.
 */
export function registerAliasProvider(pluginId: string, provider: BrowserAliasProvider): boolean {
  const held = slots.get(provider.prefix);
  if (held && held.pluginId !== pluginId) {
    console.warn(
      `[alias-registry] refused alias provider for prefix "${provider.prefix}" from plugin "${pluginId}": ` +
        `already provided by plugin "${held.pluginId}"`,
    );
    return false;
  }
  held?.unsubscribe();
  const slot: Slot = { pluginId, provider, unsubscribe: () => {}, fingerprint: fingerprintOf(provider) };
  slot.unsubscribe = provider.subscribe(() => {
    if (slots.get(provider.prefix) !== slot) return;
    const next = fingerprintOf(provider);
    if (next === slot.fingerprint) return;
    slot.fingerprint = next;
    bump();
  });
  slots.set(provider.prefix, slot);
  bump();
  return true;
}

/** Remove the provider `pluginId` owns for `prefix` (plugin disabled). */
export function unregisterAliasProvider(pluginId: string, prefix: string): void {
  const held = slots.get(prefix);
  if (!held || held.pluginId !== pluginId) return;
  held.unsubscribe();
  slots.delete(prefix);
  bump();
}

/**
 * Replace the enabled-plugins set (the shell calls it next to
 * `setSessionReducerEnabledSet` with the SAME set). A provider whose plugin is
 * not in the set is ignored until it is. `null` deactivates the filter.
 */
export function setAliasProviderEnabledSet(ids: ReadonlySet<string> | null): void {
  const sig = (s: ReadonlySet<string> | null) => (s === null ? null : [...s].sort().join("\n"));
  if (sig(ids) === sig(enabledSet)) return;
  enabledSet = ids;
  bump();
}

/** Core signals that every client plugin entry finished loading. */
export function markClientPluginsLoaded(): void {
  if (clientPluginsLoaded) return;
  clientPluginsLoaded = true;
  bump();
}

/** Store version (primitive snapshot for `useSyncExternalStore`). */
export function getAliasRegistryVersion(): number {
  return version;
}

/** Subscribe to registry changes (provider registered / snapshot changed). */
export function subscribeAliasRegistry(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** True when a provider owns `prefix`. */
export function hasAliasProvider(prefix = "@"): boolean {
  return isLive(slots.get(prefix));
}

/**
 * Whether alias pickers show their alias tab: hidden only when no provider
 * registered once client plugins finished loading.
 */
export function aliasTabVisible(prefix = "@"): boolean {
  return hasAliasProvider(prefix) || !clientPluginsLoaded;
}

/** The live `prefix` provider's current alias-set name (`null` without a provider or a scope). */
export function aliasScope(prefix = "@"): string | null {
  const slot = slots.get(prefix);
  if (!isLive(slot)) return null;
  try {
    const scope = slot.provider.scope?.();
    return typeof scope === "string" && scope !== "" ? scope : null;
  } catch {
    return null;
  }
}

/** Every alias of every provider (`[]` without a provider or before a first snapshot). Stable identity between changes. */
export function listAliases(): AliasEntry[] {
  if (cachedList?.version === version) return cachedList.list;
  const list: AliasEntry[] = [];
  for (const slot of slots.values()) if (isLive(slot)) list.push(...(slot.provider.list() ?? []));
  cachedList = { version, list };
  return list;
}

/** Resolve any ref through its prefix's provider. The ref's canonical level beats the literal's level. */
export function resolveAlias(ref: string): AliasResolution {
  const slot = typeof ref === "string" ? slotFor(ref) : undefined;
  if (!slot) return { state: "no-provider" };
  const { base, level: refLevel } = splitCanonicalLevel(ref);
  const answer = slot.provider.resolve(base);
  if (answer.state !== "resolved") return answer;
  const { base: model, level: litLevel } = splitCanonicalLevel(answer.literal);
  const level = refLevel ?? litLevel;
  return level ? { state: "resolved", literal: answer.literal, model, level } : { state: "resolved", literal: answer.literal, model };
}

/** Subscribe the calling component; returns the registry version (render cache key). */
export function useAliasRegistryVersion(): number {
  return useSyncExternalStore(subscribeAliasRegistry, getAliasRegistryVersion, getAliasRegistryVersion);
}

/** Live alias list. */
export function useAliasList(): AliasEntry[] {
  const v = useAliasRegistryVersion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `v` is the cache key
  return useMemo(() => listAliases(), [v]);
}

/** Live resolution of `ref` (re-renders on provider change). */
export function useAliasResolution(ref: string | undefined): AliasResolution | undefined {
  const v = useAliasRegistryVersion();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `v` is the cache key
  return useMemo(() => (ref ? resolveAlias(ref) : undefined), [ref, v]);
}

/** Live alias-tab visibility for `prefix`. */
export function useAliasTabVisible(prefix = "@"): boolean {
  useAliasRegistryVersion();
  return aliasTabVisible(prefix);
}

/** Test-only: drop providers, listeners and the loaded flag. */
export function __resetAliasRegistryForTests(): void {
  for (const slot of slots.values()) slot.unsubscribe();
  slots.clear();
  listeners.clear();
  version = 0;
  clientPluginsLoaded = false;
  enabledSet = null;
  cachedList = null;
}
