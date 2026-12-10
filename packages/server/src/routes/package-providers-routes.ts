/**
 * Package-registered providers (design D8).
 *
 * - `GET /api/package-providers` → `PackageProvidersResponse`: load state, per-package
 *   failures/skips/timeouts, and every provider a loaded group registered with the
 *   registry's apply outcome. Never carries a literal key or header value — the key
 *   is reported only as its source (env name, with the unset ones listed / "set by the package" /
 *   "stored credential" / "resolved by the package" / "none"). Global entries also list the auth
 *   methods with a login the runtime offers (`authMethods`) and the stored credential type.
 * - `POST /api/package-providers/refresh` → 202 `{ queued: true }`, queues a run that ends
 *   with `runtime.refresh({ allowNetwork: true })`; the outcome arrives via
 *   `package_providers_changed` and the GET.
 *
 * - `POST /api/package-providers/:id/sign-in {method}` → `OAuthFlowStatus`: runs the login the
 *   runtime composed for an applied package provider through the shared flow adapter
 *   (`beginFlow` with a package owner), writing the result under the auth.json lock. Status /
 *   input / cancel stay on `/api/provider-auth/flow/*`. Gating, owner re-check at write, empty-key
 *   refusal and audit lines: see `registerPackageProvidersRoutes`.
 *
 * Operate tier; MCP-denylisted (credential-adjacent; the sign-in route writes credentials).
 * See change: package-registered-provider-loading; settings-fixes-r2 (D14).
 */

import type {
  PackageProviderAuthKind,
  PackageProviderAuthMethod,
  PackageProviderEntry,
  PackageProvidersRefreshAccepted,
  PackageProvidersResponse,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import type { FastifyInstance } from "fastify";
import { auditLine, auditPrefix, auditRequestFields } from "../auth/audit-log.js";
import { beginFlow } from "../auth/begin-flow.js";
import { pendingFlowsFor, toFlowStatus } from "../auth/provider-auth-adapter.js";
import {
  type AuthCredential,
  type OAuthCredential,
  resolveAuthJsonKey,
  tryReadAuthJson,
  writeCredentialMergingEnv,
} from "../auth/provider-auth-storage.js";
import type {
  NativeProviderLike,
  PackageProviderApplyState,
  PackageProviderConfig,
} from "../model-proxy/package-provider-contract.js";
import { packageProviderIds } from "../model-proxy/package-provider-ids.js";
import type { PackageProviderLoader, PackageRefreshState } from "../model-proxy/package-provider-loader.js";
import { getServerModelRuntime, type ServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import type { CatalogueReport } from "../package/provider-catalogue-cache.js";

/** The runtime slice the list reads (sync, no cache of our own). */
export type PackageProvidersRuntime = Partial<Pick<ServerModelRuntime, "hasConfiguredAuth">> &
  Pick<ServerModelRuntime, "getProvider"> & {
    /** pi `ModelRuntime.refresh`; used to refresh one provider after a sign-in. */
    refresh?: (opts: { allowNetwork: boolean; providers?: readonly string[]; force?: boolean }) => Promise<unknown>;
  };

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
  /** Server model runtime for auth methods / native key state. Default: `getServerModelRuntime()`; `undefined` = none. */
  runtime?: () => Promise<PackageProvidersRuntime | undefined>;
  /** Environment `$NAME` keys are checked against. Default: `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Tell bridges + the model registry that credentials changed (sign-in write). Default: none. */
  notifyBridges?: () => void;
  /** Refresh one provider's models after a sign-in write. Default: `runtime.refresh` for that id (best effort). */
  refreshProvider?: (id: string) => Promise<void>;
}

const ENV_REF = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/;

/** Where the key comes from — never the key (#E22 precedence) — plus the referenced variables that are unset. */
function keySourceOf(
  apiKey: unknown,
  storedCredential: boolean,
  env: NodeJS.ProcessEnv,
): { keySource: string; keySourceUnset?: string[] } {
  if (typeof apiKey === "string" && apiKey.length > 0) {
    const m = ENV_REF.exec(apiKey);
    if (!m) return { keySource: "set by the package" };
    return env[m[1]] ? { keySource: m[1] } : { keySource: m[1], keySourceUnset: [m[1]] };
  }
  return { keySource: storedCredential ? "stored credential" : "none" };
}

/** Type of the credential auth.json holds for an id (`oauth` / `api_key`); never the credential. */
function storedCredentialType(auth: Record<string, unknown>, id: string): PackageProviderAuthKind | undefined {
  if (!Object.prototype.hasOwnProperty.call(auth, id)) return undefined;
  const type = (auth[id] as { type?: unknown } | null)?.type;
  return type === "oauth" || type === "api_key" ? type : undefined;
}

/**
 * Auth methods with a login the runtime offers for a provider: `oauth` then `api_key`, each
 * only when its `login` is a function. Reusable by the sign-in route to validate a requested method.
 */
function authMethods(provider: { auth?: unknown } | undefined): PackageProviderAuthMethod[] {
  const auth = provider?.auth as Record<string, { name?: unknown; login?: unknown } | undefined> | undefined;
  const out: PackageProviderAuthMethod[] = [];
  for (const [field, kind, fallback] of [
    ["oauth", "oauth", "OAuth"],
    ["apiKey", "api_key", "API key"],
  ] as const) {
    const method = auth?.[field];
    if (method && typeof method.login === "function") {
      out.push({ kind, name: typeof method.name === "string" && method.name ? method.name : fallback });
    }
  }
  return out;
}

function toModels(config: PackageProviderConfig): PackageProviderEntry["models"] {
  return (config.models ?? [])
    .filter((m) => m && typeof m.id === "string")
    .map((m) => (typeof m.name === "string" ? { id: m.id, name: m.name } : { id: m.id }));
}

function toEntry(
  name: string,
  config: PackageProviderConfig,
  native: NativeProviderLike | undefined,
  source: string,
  state: PackageProviderApplyState | undefined,
  auth: Record<string, unknown>,
  ctx: { env: NodeJS.ProcessEnv; runtime?: PackageProvidersRuntime },
  refresh?: PackageRefreshState,
): PackageProviderEntry {
  const storedCredential = Object.prototype.hasOwnProperty.call(auth, name) && auth[name] != null;
  const storedType = storedCredentialType(auth, name);
  let keySource: ReturnType<typeof keySourceOf>;
  if (native) {
    let configured = false;
    try {
      configured = ctx.runtime?.hasConfiguredAuth?.(name) === true;
    } catch {
      // provider threw while checking: not configured
    }
    keySource = { keySource: storedCredential ? "stored credential" : configured ? "resolved by the package" : "none" };
  } else keySource = keySourceOf(config.apiKey, storedCredential, ctx.env);
  const displayName = native ? native.name : config.name;
  const entry: PackageProviderEntry = {
    id: name,
    displayName: typeof displayName === "string" && displayName ? displayName : name,
    origin: "package",
    source,
    models: refresh?.models ?? (native ? toNativeModels(native) : toModels(config)),
    ...keySource,
    storedCredential,
    ...(storedType ? { storedCredentialType: storedType } : {}),
  };
  const baseUrl = native ? native.baseUrl : config.baseUrl;
  if (typeof baseUrl === "string") entry.baseUrl = baseUrl;
  if (!native && typeof config.api === "string") entry.api = config.api;
  if (state?.warning) entry.warning = state.warning;
  if (state?.warning?.kind === "name_taken" && state.warning.ownerKind === "package") entry.owner = state.warning.owner;
  if (state?.lastGoodAt) entry.lastGoodAt = state.lastGoodAt;
  if (refresh?.refreshError) entry.refreshError = refresh.refreshError;
  if (native ? native.auth?.oauth : config.oauth) entry.hasOAuth = true;
  if (!native && typeof config.refreshModels === "function") entry.canRefresh = true;
  const methods = authMethods(ctx.runtime?.getProvider(name) ?? (native ? native : undefined));
  if (methods.length > 0) entry.authMethods = methods;
  return entry;
}

/** Models of a native provider (its `getModels()` must not throw; a throw lists none). */
function toNativeModels(native: NativeProviderLike): PackageProviderEntry["models"] {
  try {
    return native
      .getModels()
      .filter((m) => m && typeof m.id === "string")
      .map((m) => (typeof m.name === "string" ? { id: m.id, name: m.name } : { id: m.id }));
  } catch {
    return [];
  }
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

/** The server runtime when it is available; a failed `create()` just means no methods are listed. */
async function defaultRuntime(): Promise<PackageProvidersRuntime | undefined> {
  return (await getServerModelRuntime()).runtime;
}

async function buildPackageProvidersResponse(
  loader: PackageProvidersRouteLoader,
  auth: Record<string, unknown>,
  sessionReports: readonly CatalogueReport[] = [],
  env: NodeJS.ProcessEnv = process.env,
  getRuntime: () => Promise<PackageProvidersRuntime | undefined> = defaultRuntime,
): Promise<PackageProvidersResponse> {
  const status = loader.getStatus();
  const states = await loader.getApplyStates();
  const providers: PackageProviderEntry[] = [];
  const runtime = await getRuntime().catch(() => undefined);
  for (const group of loader.getGroups()) {
    for (const { name, config, native } of group.registrations) {
      const state = states.find((s) => s.name === name && s.groupId === group.groupId);
      const entry = toEntry(name, config, native, group.label, state, auth, { env, runtime }, loader.getRefreshState?.(name));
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

/** Cap on package logins per provider id that are still running (hung past cancel). */
export const MAX_UNSETTLED_LOGINS_PER_PROVIDER = 3;

export function registerPackageProvidersRoutes(fastify: FastifyInstance, deps: PackageProvidersRouteDeps): void {
  const readAuth = deps.readAuth ?? (() => (tryReadAuthJson() ?? {}) as Record<string, unknown>);

  const sessionProviders = deps.sessionProviders ?? packageProviderIds.sessionProviders;

  fastify.get("/api/package-providers", async () =>
    buildPackageProvidersResponse(deps.loader, readAuth(), sessionProviders(), deps.env, deps.runtime),
  );

  const getRuntime = deps.runtime ?? defaultRuntime;
  /** Per provider id: package logins that have not resolved/rejected yet (cancelled ones may hang). */
  const unsettledLogins = new Map<string, number>();
  const notifyBridges = deps.notifyBridges ?? (() => {});
  const refreshProvider =
    deps.refreshProvider ??
    (async (id: string) => {
      const runtime = await getRuntime();
      await runtime?.refresh?.({ allowNetwork: true, providers: [id], force: true });
    });

  /** The group whose registration of `id` is in effect, or undefined (built-in / name_taken / command_value / session / unknown). */
  async function appliedOwner(id: string): Promise<string | undefined> {
    const states = await deps.loader.getApplyStates();
    return states.find((s) => s.name === id && s.applied)?.groupId;
  }

  // Sign in with a method the package's composed auth offers (design D14). Gating, in order:
  // method ∈ {oauth, api_key}; id applied to the runtime by a package AND stored under its own
  // auth.json key (`resolveAuthJsonKey(id) === id`, so `<oauthId>-api` ids can never write or
  // remove under a built-in key); the composed method has a `login`. A stored credential of the
  // other type → 409 (no cross-type replacement). Answers are never logged or audited.
  fastify.post<{ Params: { id: string }; Body: { method?: unknown } }>(
    "/api/package-providers/:id/sign-in",
    async (request, reply) => {
      const id = request.params.id;
      const method = request.body?.method;
      const fields = auditRequestFields(request);
      const audit = (verb: string, outcome: string) =>
        auditLine("provider-auth", verb, { provider: auditPrefix(id, 64), method: typeof method === "string" ? auditPrefix(method, 16) : "invalid", outcome, ...fields });
      const reject = (outcome: string, error: string) => {
        audit("package_signin_start", outcome);
        return reply.code(400).send({ error });
      };
      if (method !== "oauth" && method !== "api_key") return reject("bad_method", "method must be oauth or api_key");
      const owner = await appliedOwner(id);
      if (owner === undefined || resolveAuthJsonKey(id) !== id) {
        return reject("not_applicable", "Not a package provider that can sign in here");
      }
      const runtime = await getRuntime().catch(() => undefined);
      const provider = runtime?.getProvider(id) as { auth?: Record<string, { name?: string; login?: unknown } | undefined> } | undefined;
      const auth = provider?.auth?.[method === "oauth" ? "oauth" : "apiKey"];
      if (!auth || typeof auth.login !== "function") return reject("no_login", "The provider offers no such sign-in");
      const login = auth.login as (...a: unknown[]) => Promise<AuthCredential>;
      const storedType = storedCredentialType(readAuth(), id);
      if (storedType !== undefined && storedType !== method) {
        audit("package_signin_start", "conflict");
        return reply.code(409).send({
          error: `"${id}" already holds a ${storedType} credential. Remove it before signing in with ${method}.`,
          storedType,
        });
      }

      // Checked at write time (the login may run for minutes): the flow is still live (a cancel /
      // abort / supersede ends the record at once), the same package still owns the applied id, and
      // an api-key result carries a non-empty key.
      // Identity of THIS login's flow: its abort signal (set when pi-ai calls `login`).
      let mySignal: AbortSignal | undefined;
      const mine = (provider: string) =>
        pendingFlowsFor(provider).some((f) => f.packageOwner === owner && f.abort.signal === mySignal);
      const guardedWrite = async (provider: string, credential: AuthCredential): Promise<void> => {
        const refuse = (outcome: string, message: string): never => {
          audit("package_signin_write", outcome);
          throw new Error(message);
        };
        if (!mine(provider)) refuse("cancelled", "Cancelled");
        if ((await appliedOwner(provider)) !== owner || resolveAuthJsonKey(provider) !== provider) {
          refuse("owner_changed", "The package no longer provides this provider");
        }
        if (credential.type === "api_key" && !(typeof credential.key === "string" && credential.key.trim().length > 0)) {
          refuse("empty_key", "Sign-in returned no key");
        }
        if (credential.type !== method) refuse("type_mismatch", "Sign-in returned an unexpected credential type");
        // Final liveness check, after the last await.
        if (!mine(provider)) refuse("cancelled", "Cancelled");
        try {
          await writeCredentialMergingEnv(provider, credential);
        } catch (err) {
          audit("package_signin_write", "write_failed");
          throw err;
        }
        audit("package_signin_write", "written");
      };

      // Cancel finishes the record at once and a new start does not wait on the abandoned login, but
      // hung logins (ignoring their abort signal) must not accumulate: cap the unsettled ones per id.
      // Claimed synchronously, released when the login settles (or when it never ran).
      if ((unsettledLogins.get(id) ?? 0) >= MAX_UNSETTLED_LOGINS_PER_PROVIDER) {
        audit("package_signin_start", "too_many_unsettled");
        return reply.code(409).send({ error: `Too many unfinished sign-ins for ${id}; wait for them to end or restart the dashboard.` });
      }
      unsettledLogins.set(id, (unsettledLogins.get(id) ?? 0) + 1);
      let loginCalled = false;
      let released = false;
      const release = () => {
        if (released) return;
        released = true;
        const left = (unsettledLogins.get(id) ?? 1) - 1;
        if (left > 0) unsettledLogins.set(id, left);
        else unsettledLogins.delete(id);
      };
      const result = await beginFlow({
        provider: id,
        loginFlow: {
          name: auth.name ?? id,
          login: (interaction, options) => {
            loginCalled = true;
            mySignal = interaction.signal;
            const run = (async () => login.call(auth, interaction, options) as Promise<OAuthCredential>)();
            run.then(release, release);
            return run;
          },
        },
        preAnswers: [],
        writeCredential: guardedWrite,
        notifyBridges: () => {
          notifyBridges();
          void refreshProvider(id).catch(() => {});
        },
        packageFlow: { owner, startTimeout: "soft" },
      });
      if (!loginCalled) release();
      if (!result.ok) {
        audit("package_signin_start", result.code);
        return reply.code(500).send({ error: result.message });
      }
      audit("package_signin_start", "ok");
      return toFlowStatus(result.flow);
    },
  );

  fastify.post("/api/package-providers/refresh", async (_request, reply) => {
    void deps.loader.requestRun({ trigger: "refresh", refresh: true });
    const body: PackageProvidersRefreshAccepted = { queued: true };
    return reply.code(202).send(body);
  });
}
