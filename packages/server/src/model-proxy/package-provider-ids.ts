/**
 * Which provider ids are package providers (design D6):
 * - loader-owned — applied on the server runtime by the global package load;
 * - session-reported — a held catalogue id that is not built in, not `models.json`,
 *   not `providers.json` (`custom`) and not registered by the global load; listed with
 *   origin `session` and the folder of the session whose push describes it.
 *
 * Package providers produce no API-key or Connected row, stay out of the OAuth list and
 * are read-only in the override routes. Classification needs the built registry (its
 * built-in snapshot); before the first build no catalogue id is classified `session`.
 *
 * See change: package-registered-provider-loading.
 */
import type {
  PackageProviderLoadState,
  PackageProvidersChangedMessage,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { type CatalogueReport, getCatalogueReports, onCatalogueChange } from "../package/provider-catalogue-cache.js";
import type { InternalRegistry } from "./internal-registry.js";
import { peekModelRegistry } from "./registry-singleton.js";

export type PackageProviderRegistryView = Pick<InternalRegistry, "getAppliedPackageProviderIds" | "knownProviderLookup">;

export interface PackageProviderIdsDeps {
  /** Built registry or `null`. Default: `peekModelRegistry()` (never builds it). */
  registry?: () => PackageProviderRegistryView | null;
  /** Merged catalogue reports. Default: the provider catalogue cache. */
  reports?: () => readonly CatalogueReport[];
}

export interface PackageProviderIds {
  /** Session-reported (folder) providers, most recent push winning per id. */
  sessionProviders(): CatalogueReport[];
  /** Names the global load applied on the server runtime. */
  loaderOwned(): ReadonlySet<string>;
  /** Loader-owned ∪ session-reported ids. */
  all(): ReadonlySet<string>;
}

export function createPackageProviderIds(deps: PackageProviderIdsDeps = {}): PackageProviderIds {
  const registry = deps.registry ?? peekModelRegistry;
  const reports = deps.reports ?? getCatalogueReports;
  const sessionProviders = (): CatalogueReport[] => {
    const reg = registry();
    if (!reg) return [];
    const known = reg.knownProviderLookup();
    return reports().filter((r) => !r.info.custom && !known(r.info.id));
  };
  const loaderOwned = (): ReadonlySet<string> => registry()?.getAppliedPackageProviderIds() ?? new Set();
  return {
    sessionProviders,
    loaderOwned,
    all: () => new Set([...loaderOwned(), ...sessionProviders().map((r) => r.info.id)]),
  };
}

/** Default instance over the registry singleton and the catalogue cache. */
export const packageProviderIds: PackageProviderIds = createPackageProviderIds();

/**
 * Broadcast `package_providers_changed` whenever the set of session-reported providers
 * changes (a push, a disconnect). Returns an unsubscribe.
 */
export function watchSessionPackageProviders(
  broadcast: (msg: PackageProvidersChangedMessage) => void,
  getState: () => PackageProviderLoadState,
  ids: PackageProviderIds = packageProviderIds,
): () => void {
  const current = () => new Set(ids.sessionProviders().map((r) => r.info.id));
  let previous = current();
  return onCatalogueChange(() => {
    const next = current();
    const added = [...next].filter((id) => !previous.has(id));
    const removed = [...previous].filter((id) => !next.has(id));
    previous = next;
    if (added.length === 0 && removed.length === 0) return;
    broadcast({ type: "package_providers_changed", state: getState(), added, removed, operationIds: [] });
  });
}
