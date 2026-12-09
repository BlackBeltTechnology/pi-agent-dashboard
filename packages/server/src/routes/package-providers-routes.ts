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
import type { PackageProviderLoader } from "../model-proxy/package-provider-loader.js";

export type PackageProvidersRouteLoader = Pick<
  PackageProviderLoader,
  "getGroups" | "getStatus" | "getApplyStates" | "requestRun"
>;

export interface PackageProvidersRouteDeps {
  loader: PackageProvidersRouteLoader;
  /** auth.json contents (provider id → credential). Default: `tryReadAuthJson()`. */
  readAuth?: () => Record<string, unknown>;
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
): PackageProviderEntry {
  const storedCredential = Object.prototype.hasOwnProperty.call(auth, name) && auth[name] != null;
  const entry: PackageProviderEntry = {
    id: name,
    displayName: typeof config.name === "string" && config.name ? config.name : name,
    origin: "package",
    source,
    models: toModels(config),
    keySource: keySourceOf(config.apiKey, storedCredential),
    storedCredential,
  };
  if (typeof config.baseUrl === "string") entry.baseUrl = config.baseUrl;
  if (typeof config.api === "string") entry.api = config.api;
  if (state?.warning) entry.warning = state.warning;
  if (state?.warning?.kind === "name_taken" && state.warning.ownerKind === "package") entry.owner = state.warning.owner;
  if (state?.lastGoodAt) entry.lastGoodAt = state.lastGoodAt;
  if (config.oauth) entry.hasOAuth = true;
  if (typeof config.refreshModels === "function") entry.canRefresh = true;
  return entry;
}

export async function buildPackageProvidersResponse(
  loader: PackageProvidersRouteLoader,
  auth: Record<string, unknown>,
): Promise<PackageProvidersResponse> {
  const status = loader.getStatus();
  const states = await loader.getApplyStates();
  const providers: PackageProviderEntry[] = [];
  for (const group of loader.getGroups()) {
    for (const { name, config } of group.registrations) {
      const state = states.find((s) => s.name === name && s.groupId === group.groupId);
      const entry = toEntry(name, config, group.label, state, auth);
      providers.push(entry);
    }
  }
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

  fastify.get("/api/package-providers", async () => buildPackageProvidersResponse(deps.loader, readAuth()));

  fastify.post("/api/package-providers/refresh", async (_request, reply) => {
    void deps.loader.requestRun({ trigger: "refresh", refresh: true });
    const body: PackageProvidersRefreshAccepted = { queued: true };
    return reply.code(202).send(body);
  });
}
