/**
 * Browser alias registry test helpers for CORE client tests (change:
 * extract-roles-from-core, P4): core surfaces read the registry, so a test
 * that used to stub `GET /api/roles` registers a `@` provider double instead
 * (core tests never load the roles plugin, C2).
 */
import { __resetAliasRegistryForTests, markClientPluginsLoaded, registerAliasProvider } from "../alias-registry.js";
import { createMapBrowserAliasProvider, type TestBrowserAliasProvider } from "./alias-fixture.js";

/** `GET /api/roles`-style live rows → alias map (assigned → `model[:thinkingLevel]`, else `""`). */
export function aliasMapFromRows(
  rows: ReadonlyArray<{ role: string; assigned?: boolean; model?: string; thinkingLevel?: string; ref?: string | null }>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const r of rows) {
    if (typeof r.ref === "string") out[r.role] = r.ref;
    else out[r.role] = r.assigned && r.model ? (r.thinkingLevel ? `${r.model}:${r.thinkingLevel}` : r.model) : "";
  }
  return out;
}

/**
 * Reset the registry and register a `@` provider double as plugin `pluginId`
 * (default `roles`). `map === undefined` → first snapshot pending (`resolving`).
 * `loaded` also marks client plugins loaded.
 */
export function installBrowserAliasProvider(
  map?: Record<string, string>,
  opts: { pluginId?: string; loaded?: boolean } = {},
): TestBrowserAliasProvider {
  __resetAliasRegistryForTests();
  const provider = createMapBrowserAliasProvider(map);
  registerAliasProvider(opts.pluginId ?? "roles", provider);
  if (opts.loaded) markClientPluginsLoaded();
  return provider;
}

/** Reset the registry with NO provider; `loaded` (default true) marks client plugins loaded. */
export function installNoAliasProvider(loaded = true): void {
  __resetAliasRegistryForTests();
  if (loaded) markClientPluginsLoaded();
}
