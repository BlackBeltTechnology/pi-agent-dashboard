/**
 * Package-registered providers (design D8).
 *
 * - `GET /api/package-providers` → `PackageProvidersResponse`: load state, per-package
 *   failures/skips/timeouts, and every provider a loaded group registered with the
 *   registry's apply outcome. Never carries a literal key or header value — the key
 *   is reported only as its source (env name / "set by the package" / "stored credential" / "none").
 * - `POST /api/package-providers/refresh` → 202 `{ queued: true }`, queues a run that ends
 *   with `runtime.refresh({ allowNetwork: true })`; the outcome arrives via
 *   `package_providers_changed` and the GET.
 *
 * Operate tier; MCP-denylisted (credential-adjacent).
 * See change: package-registered-provider-loading.
 */

import type {
  PackageProviderEntry,
  PackageProvidersRefreshAccepted,
  PackageProvidersResponse,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { FastifyInstance } from "fastify";
import { tryReadAuthJson } from "../auth/provider-auth-storage.js";
import type { PackageProviderApplyState, PackageProviderConfig } from "../model-proxy/package-provider-contract.js";
import { packageProviderIds } from "../model-proxy/package-provider-ids.js";
import type { PackageProviderLoader, PackageRefreshState } from "../model-proxy/package-provider-loader.js";
import type { CatalogueReport } from "../package/provider-catalogue-cache.js";

export type PackageProvidersRouteLoader = Pick<
  PackageProviderLoader,
  "getGroups" | "getStatus" | "getApplyStates" | "requestRun"
> &
  Partial<Pick<PackageProviderLoader, "getRefreshState">>;

export interface PackageProvidersRouteDeps {
  loader: PackageProvidersRouteLoader;
  /** auth.json contents (provider id → credential). Default: `tryReadAuthJson()`. */
  readAuth?: () => Record<string, unknown>;
  /** Session-reported (folder) providers. Default: `packageProviderIds.sessionProviders`. */
  sessionProviders?: () => readonly CatalogueReport[];
}

const ENV_REF = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/;

/** Where the key comes from — never the key (#E22 precedence). */
export function keySourceOf(apiKey: unknown, storedCredential: boolean): string {
  if (typeof apiKey === "string" && apiKey.length > 0) {
    const m = ENV_REF.exec(apiKey);
    return m ? m[1] : "set by the package";
  }
  return storedCredential ? "stored credential" : "none";
}

function toModels(config: PackageProviderConfig): PackageProviderEntry["models"] {
  return (config.models ?? [])
    .filter((m) => m && typeof m.id === "string")
    .map((m) => (typeof m.name === "string" ? { id: m.id, name: m.name } : { id: m.id }));
}

function toEntry(
  name: string,
  config: PackageProviderConfig,
  source: string,
  state: PackageProviderApplyState | undefined,
  auth: Record<string, unknown>,
  refresh?: PackageRefreshState,
): PackageProviderEntry {
  const storedCredential = Object.prototype.hasOwnProperty.call(auth, name) && auth[name] != null;
  const entry: PackageProviderEntry = {
    id: name,
    displayName: typeof config.name === "string" && config.name ? config.name : name,
    origin: "package",
    source,
    models: refresh?.models ?? toModels(config),
    keySource: keySourceOf(config.apiKey, storedCredential),
    storedCredential,
  };
  if (typeof config.baseUrl === "string") entry.baseUrl = config.baseUrl;
  if (typeof config.api === "string") entry.api = config.api;
  if (state?.warning) entry.warning = state.warning;
  if (state?.warning?.kind === "name_taken" && state.warning.ownerKind === "package") entry.owner = state.warning.owner;
  if (state?.lastGoodAt) entry.lastGoodAt = state.lastGoodAt;
  if (refresh?.refreshError) entry.refreshError = refresh.refreshError;
  if (config.oauth) entry.hasOAuth = true;
  if (typeof config.refreshModels === "function") entry.canRefresh = true;
  return entry;
}

/** Origin `session` entry from a catalogue report: folder, session models, key source from the report. */
function toSessionEntry(r: CatalogueReport, auth: Record<string, unknown>): PackageProviderEntry {
  const { info } = r;
  const storedCredential = Object.prototype.hasOwnProperty.call(auth, info.id) && auth[info.id] != null;
  let keySource = "none";
  if (info.source === "environment" && info.envVar) keySource = info.envVar;
  else if (storedCredential) keySource = "stored credential";
  else if (info.configured) keySource = "set by the package";
  const entry: PackageProviderEntry = {
    id: info.id,
    displayName: info.displayName || info.id,
    origin: "session",
    ...(r.cwd ? { cwd: r.cwd } : {}),
    models: r.models.map((m) => (m.name ? { id: m.id, name: m.name } : { id: m.id })),
    keySource,
    storedCredential,
  };
  if (info.hasOAuth) entry.hasOAuth = true;
  return entry;
}

export async function buildPackageProvidersResponse(
  loader: PackageProvidersRouteLoader,
  auth: Record<string, unknown>,
  sessionReports: readonly CatalogueReport[] = [],
): Promise<PackageProvidersResponse> {
  const status = loader.getStatus();
  const states = await loader.getApplyStates();
  const providers: PackageProviderEntry[] = [];
  for (const group of loader.getGroups()) {
    for (const { name, config } of group.registrations) {
      const state = states.find((s) => s.name === name && s.groupId === group.groupId);
      const entry = toEntry(name, config, group.label, state, auth, loader.getRefreshState?.(name));
      providers.push(entry);
    }
  }
  // Loader-owned names never reach here: the classification excludes every loader name (D6).
  for (const r of sessionReports) providers.push(toSessionEntry(r, auth));
  return {
    state: status.state,
    ...(status.finishedAt ? { finishedAt: status.finishedAt } : {}),
    ...(status.error ? { error: status.error } : {}),
    failures: status.failures,
    skipped: status.skipped,
    timedOut: status.timedOut,
    providers,
  };
}

export function registerPackageProvidersRoutes(fastify: FastifyInstance, deps: PackageProvidersRouteDeps): void {
  const readAuth = deps.readAuth ?? (() => (tryReadAuthJson() ?? {}) as Record<string, unknown>);

  const sessionProviders = deps.sessionProviders ?? packageProviderIds.sessionProviders;

  fastify.get("/api/package-providers", async () =>
    buildPackageProvidersResponse(deps.loader, readAuth(), sessionProviders()),
  );

  fastify.post("/api/package-providers/refresh", async (_request, reply) => {
    void deps.loader.requestRun({ trigger: "refresh", refresh: true });
    const body: PackageProvidersRefreshAccepted = { queued: true };
    return reply.code(202).send(body);
  });
}
