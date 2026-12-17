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
 * - `GET /api/package-providers/:id/registration` → `PackageProviderRegistrationView`: allowlisted,
 *   masked view of what the package registered (404 unless applied by the global load).
 * - `GET` / `PUT` / `DELETE /api/package-providers/:id/credential`: masked read, key + variables patch
 *   (`writePackageCredential`), removal; gated like the sign-in, then a bounded no-network availability
 *   refresh so the next list reports `setUp`.
 *
 * Entries also carry `inputs` (variables the registration references), `setUp` and the API-key method
 * `form` (`key` | `prompts`); warning entries carry none of them.
 *
 * Operate tier; MCP-denylisted (credential-adjacent; the sign-in and credential routes write credentials).
 * See change: package-registered-provider-loading; settings-fixes-r2 (D14); package-provider-setup.
 */

import {
  PACKAGE_KEY_VARIABLE,
  type PackageProviderAuthKind,
  type PackageProviderAuthMethod,
  type PackageProviderCredentialView,
  type PackageProviderEntry,
  type PackageProviderInput,
  type PackageProviderInputSource,
  type PackageProviderRegistrationView,
  type PackageProvidersRefreshAccepted,
  type PackageProvidersResponse,
} from "@blackbelt-technology/pi-dashboard-shared/package-providers.js";
import { validateEnvName } from "@blackbelt-technology/pi-dashboard-shared/provider-env-catalog.js";
import { ENV_MASK_MARKER } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import type { FastifyInstance } from "fastify";
import { auditLine, auditPrefix, auditRequestFields } from "../auth/audit-log.js";
import { beginFlow } from "../auth/begin-flow.js";
import { pendingFlowsFor, toFlowStatus } from "../auth/provider-auth-adapter.js";
import {
  type AuthCredential,
  CredentialTypeConflictError,
  EnvWriteError,
  type OAuthCredential,
  removeCredential,
  resolveAuthJsonKey,
  tryReadAuthJson,
  writeCredentialMergingEnv,
  writePackageCredential,
} from "../auth/provider-auth-storage.js";
import { envNames } from "../auth/provider-block-checks.js";
import { refreshPackageProviders } from "../model-proxy/package-model-refresh.js";
import type {
  NativeProviderLike,
  PackageProviderApplyState,
  PackageProviderConfig,
} from "../model-proxy/package-provider-contract.js";
import { packageProviderIds } from "../model-proxy/package-provider-ids.js";
import type { PackageProviderLoader, PackageRefreshState } from "../model-proxy/package-provider-loader.js";
import { getServerModelRuntime, type ServerModelRuntime } from "../model-proxy/server-model-runtime.js";
import type { CatalogueReport } from "../package/provider-catalogue-cache.js";
import { parseApiKeyBody, validateEnvPatch } from "./provider-auth-routes.js";

/** The runtime slice the list reads (sync, no cache of our own). */
type PackageProvidersRuntime = Partial<Pick<ServerModelRuntime, "hasConfiguredAuth">> &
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
  /**
   * Pull one provider's models after a setup write; a follow-up `notifyBridges()` runs once it
   * settles. Default: the package refresh coordinator. See change: refresh-session-models-on-provider-change (D3).
   */
  refreshProvider?: (id: string, trigger: "signin" | "credential") => Promise<unknown>;
  /** Bound on the post-write availability refresh (ms). Default 5000. See change: package-provider-setup (D2). */
  availabilityWaitMs?: number;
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
 * only when its `login` is a function. An `api_key` method has `form: "prompts"` when a native
 * provider wrote it, else `form: "key"` (pi built it from the registration). See change:
 * package-provider-setup (D4).
 */
function authMethods(provider: { auth?: unknown } | undefined, native: boolean): PackageProviderAuthMethod[] {
  const auth = provider?.auth as Record<string, { name?: unknown; login?: unknown } | undefined> | undefined;
  const out: PackageProviderAuthMethod[] = [];
  for (const [field, kind, fallback] of [
    ["oauth", "oauth", "OAuth"],
    ["apiKey", "api_key", "API key"],
  ] as const) {
    const method = auth?.[field];
    if (method && typeof method.login === "function") {
      const name = typeof method.name === "string" && method.name ? method.name : fallback;
      out.push(kind === "api_key" ? { kind, name, form: native ? "prompts" : "key" } : { kind, name });
    }
  }
  return out;
}

/** A key / header value as shown: a single `$NAME` / `${NAME}` reference as given, anything else masked. */
const SINGLE_REF = /^\$(?:[A-Za-z_][A-Za-z0-9_]*|\{[A-Za-z_][A-Za-z0-9_]*\})$/;
const shownValue = (v: unknown): string => (typeof v === "string" && SINGLE_REF.test(v) ? v : ENV_MASK_MARKER);

/**
 * Inputs a registration, as loaded, references (key → headers → model headers; first place per name wins), and
 * the names any header or model header reads. A key variable a header also reads is judged as a header variable
 * (a stored key does not set the header use).
 */
function inputsOf(
  id: string,
  config: PackageProviderConfig,
  native: NativeProviderLike | undefined,
  isSet: (name: string, from: PackageProviderInputSource) => boolean,
): { inputs: PackageProviderInput[]; headerNames: ReadonlySet<string> } {
  const refs: Array<[string, PackageProviderInputSource]> = [];
  const add = (value: unknown, from: PackageProviderInputSource) => {
    if (typeof value === "string") for (const name of envNames(value)) refs.push([name, from]);
  };
  const headersOf = (h: unknown): unknown[] => (h && typeof h === "object" ? Object.values(h) : []);
  if (native) {
    for (const v of headersOf(native.headers)) add(v, "header");
    let models: ReturnType<NativeProviderLike["getModels"]> = [];
    try {
      models = native.getModels();
    } catch {
      // a throwing getModels lists no model headers
    }
    for (const m of models) for (const v of headersOf(m?.headers)) add(v, "modelHeader");
  } else {
    add(config.apiKey, "key");
    for (const v of headersOf(config.headers)) add(v, "header");
    for (const m of config.models ?? []) for (const v of headersOf(m?.headers)) add(v, "modelHeader");
  }
  const headerNames = new Set(refs.filter(([, from]) => from !== "key").map(([name]) => name));
  const seen = new Set<string>();
  const inputs: PackageProviderInput[] = [];
  for (const [name, from] of refs) {
    if (seen.has(name)) continue;
    seen.add(name);
    const set = isSet(name, headerNames.has(name) ? "header" : from);
    inputs.push({ name, from, set, reserved: validateEnvName(id, name) === "provider_auth.env_name_reserved" });
  }
  return { inputs, headerNames };
}

/** Base URL without user information, query or fragment; a `$NAME` reference as given; else masked. */
function shownBaseUrl(url: string): string {
  if (SINGLE_REF.test(url)) return url;
  const m = /^([a-z][a-z0-9+.-]*:\/\/)(?:[^/?#]*@)?([^?#]*)/i.exec(url);
  // An `@` anywhere after a stripped userinfo means credentials the pattern could not delimit (a raw `/`, `?` or `#`
  // in them): mask the whole value. (A legitimate `@` in a query is masked too — the safe side.)
  return m && !`${m[2]}${url.slice(m[0].length)}`.includes("@") ? `${m[1]}${m[2]}` : ENV_MASK_MARKER;
}

const FN = "ƒ";
/** `"ƒ"` for a function, `{ name: "ƒ" }` for an object of functions (images / classifiers). */
function fnField(v: unknown): unknown {
  if (typeof v === "function") return FN;
  if (v && typeof v === "object" && !Array.isArray(v)) {
    const out: Record<string, string> = {};
    for (const [k, f] of Object.entries(v)) if (typeof f === "function") out[k] = FN;
    return Object.keys(out).length > 0 ? out : undefined;
  }
  return undefined;
}

const MODEL_FIELDS = ["name", "type", "api", "reasoning", "contextWindow", "maxTokens"] as const;

/** Allowlisted view of one model definition: known scalar fields, kinds, masked headers. */
function modelView(m: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { id: m.id };
  for (const f of MODEL_FIELDS) {
    const v = m[f];
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[f] = f === "name" || f === "type" || f === "api" ? String(v) : v;
  }
  for (const f of ["input", "output"] as const) {
    const v = m[f];
    if (Array.isArray(v)) out[f] = v.filter((x) => typeof x === "string");
  }
  const headers = headersView(m.headers);
  if (headers) out.headers = headers;
  return out;
}

function headersView(h: unknown): Record<string, string> | undefined {
  if (!h || typeof h !== "object" || Array.isArray(h)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) out[k] = shownValue(v);
  return out;
}

/**
 * Read-only, allowlisted description of a registration (D5): known fields only, key / header values
 * shown only as a single reference, base URL without credentials or query, functions as `"ƒ"`.
 */
function registrationView(
  id: string,
  config: PackageProviderConfig,
  native: NativeProviderLike | undefined,
  runtimeProvider: { auth?: unknown } | undefined,
): PackageProviderRegistrationView {
  const src = (native ?? config) as Record<string, unknown>;
  const view: PackageProviderRegistrationView = { id };
  if (typeof src.name === "string") view.name = src.name;
  if (typeof src.baseUrl === "string") view.baseUrl = shownBaseUrl(src.baseUrl);
  if (typeof src.api === "string") view.api = src.api;
  if (!native && config.apiKey !== undefined) view.apiKey = shownValue(config.apiKey);
  if (typeof src.authHeader === "boolean") view.authHeader = src.authHeader;
  const headers = headersView(src.headers);
  if (headers) view.headers = headers;
  const auth = (runtimeProvider?.auth ?? native?.auth) as Record<string, { name?: unknown; login?: unknown } | undefined> | undefined;
  const methods: NonNullable<PackageProviderRegistrationView["auth"]> = {};
  for (const field of ["oauth", "apiKey"] as const) {
    const m = auth?.[field];
    if (m) methods[field] = { ...(typeof m.name === "string" ? { name: m.name } : {}), login: typeof m.login === "function" };
  }
  if (Object.keys(methods).length > 0) view.auth = methods;
  if (!native && config.oauth && typeof config.oauth === "object") {
    const o = config.oauth as Record<string, unknown>;
    const oauth: Record<string, string> = {};
    if (typeof o.name === "string") oauth.name = o.name;
    for (const f of ["login", "refreshToken", "getApiKey", "modifyModels"]) if (typeof o[f] === "function") oauth[f] = FN;
    view.oauth = oauth;
  }
  for (const f of ["streamSimple", "refreshModels", "images", "classifiers"]) {
    const v = fnField(src[f]);
    if (v !== undefined) view[f] = v;
  }
  let models: unknown[] = [];
  try {
    models = native ? [...native.getModels()] : (config.models ?? []);
  } catch {
    // a throwing getModels lists none
  }
  view.models = models
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object" && typeof (m as { id?: unknown }).id === "string")
    .map(modelView);
  return view;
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
  const stored = (storedCredential ? auth[name] : undefined) as { key?: unknown; env?: Record<string, unknown> } | undefined;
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
  if (typeof baseUrl === "string") entry.baseUrl = shownBaseUrl(baseUrl); // never URL credentials / query
  if (!native && typeof config.api === "string") entry.api = config.api;
  if (state?.warning) entry.warning = state.warning;
  if (state?.warning?.kind === "name_taken" && state.warning.ownerKind === "package") entry.owner = state.warning.owner;
  if (state?.lastGoodAt) entry.lastGoodAt = state.lastGoodAt;
  if (refresh?.refreshError) entry.refreshError = refresh.refreshError;
  if (native ? native.auth?.oauth : config.oauth) entry.hasOAuth = true;
  if (!native && typeof config.refreshModels === "function") entry.canRefresh = true;
  // A warning entry may be held by another provider (built-in / owner): no methods, inputs or set-up state (D4).
  if (state?.warning) return entry;
  const methods = authMethods(ctx.runtime?.getProvider(name) ?? (native ? native : undefined), !!native);
  if (methods.length > 0) entry.authMethods = methods;
  const envSet = (n: string) => typeof ctx.env[n] === "string" && ctx.env[n] !== "";
  const storedEnvSet = (n: string) => typeof stored?.env?.[n] === "string" && stored.env[n] !== "";
  const storedKey = typeof stored?.key === "string" && stored.key !== "";
  const { inputs, headerNames } = inputsOf(name, config, native, (n, from) => envSet(n) || (from === "key" ? storedKey : storedEnvSet(n)));
  entry.inputs = inputs;
  let configured = false;
  try {
    configured = ctx.runtime?.hasConfiguredAuth?.(name) === true;
  } catch {
    // provider threw while checking: not set up
  }
  // pi's auth check covers a pure key variable; every variable a header reads must be set itself.
  entry.setUp = configured && inputs.every((i) => (i.from === "key" && !headerNames.has(i.name)) || i.set);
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
    setUp: info.configured === true,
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
const MAX_UNSETTLED_LOGINS_PER_PROVIDER = 3;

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
  const refreshProvider = deps.refreshProvider ?? ((id, trigger) => refreshPackageProviders([id], trigger));
  /** Setup sync (D3): pull `id`'s models, then tell bridges again (always — a removal must show). */
  const syncProvider = (id: string, trigger: "signin" | "credential"): void => {
    void refreshProvider(id, trigger)
      .catch(() => {})
      .then(() => notifyBridges());
  };

  /** The group whose registration of `id` is in effect, or undefined (built-in / name_taken / command_value / session / unknown). */
  async function appliedOwner(id: string): Promise<string | undefined> {
    const states = await deps.loader.getApplyStates();
    return states.find((s) => s.name === id && s.applied)?.groupId;
  }

  /** The registration `owner`'s group holds for `id`. */
  function registrationOf(owner: string, id: string) {
    return deps.loader.getGroups().find((g) => g.groupId === owner)?.registrations.find((r) => r.name === id);
  }

  /**
   * Refresh one provider's availability without network, so the next list reports its set-up state
   * (D2). Bounded: a backend that never answers does not hold the response past `availabilityWaitMs`.
   */
  const availabilityWaitMs = deps.availabilityWaitMs ?? 5_000;
  async function refreshAvailability(id: string): Promise<void> {
    const runtime = await getRuntime().catch(() => undefined);
    const run = runtime?.refresh?.({ allowNetwork: false, providers: [id] });
    if (!run) return;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      run.catch(() => {}),
      new Promise<void>((r) => {
        timer = setTimeout(r, availabilityWaitMs);
        timer.unref?.();
      }),
    ]);
    clearTimeout(timer);
  }

  // Read-only registration view (D5). Any id the global load did not apply → 404.
  fastify.get<{ Params: { id: string } }>("/api/package-providers/:id/registration", async (request, reply) => {
    const id = request.params.id;
    const owner = await appliedOwner(id);
    const reg = owner === undefined ? undefined : registrationOf(owner, id);
    if (!reg) return reply.code(404).send({ error: "Not a package provider applied by the global load" });
    const runtime = await getRuntime().catch(() => undefined);
    return registrationView(id, reg.config, reg.native, runtime?.getProvider(id));
  });

  /** Gate of the credential verbs (like the sign-in): applied by a package and stored under its own id. */
  async function credentialGate(id: string): Promise<string | undefined> {
    const owner = await appliedOwner(id);
    return owner !== undefined && resolveAuthJsonKey(id) === id ? owner : undefined;
  }
  const notApplicable = (reply: { code(n: number): { send(b: unknown): unknown } }) =>
    reply.code(400).send({ error: "Not a package provider whose credential can be set here", code: "provider_auth.package_not_applicable" });
  /** Refusal body of a failed write / removal: `{ error, code, message }` (+ `vars`); never credential material. */
  function refusal(err: unknown): { status: number; body: Record<string, unknown> } {
    if (err instanceof EnvWriteError) {
      return { status: 400, body: { error: err.code, code: err.code, message: err.code, ...(err.vars ? { vars: err.vars } : {}) } };
    }
    if (err instanceof CredentialTypeConflictError) {
      return { status: 409, body: { error: err.message, code: err.code, message: err.message, vars: { storedType: err.storedType } } };
    }
    const message = err instanceof Error && err.message ? err.message : "Failed to write the credential";
    const own = (err as { code?: unknown })?.code;
    const code = typeof own === "string" && own.startsWith("provider_auth.") ? own : "provider_auth.write_failed";
    return { status: 500, body: { error: message, code, message } };
  }

  // Masked read of the stored credential (D2): type, key as the mask, variable names with masked values.
  fastify.get<{ Params: { id: string } }>("/api/package-providers/:id/credential", async (request, reply) => {
    const id = request.params.id;
    if ((await credentialGate(id)) === undefined) return notApplicable(reply);
    const auth = readAuth();
    const stored = (Object.hasOwn(auth, id) ? auth[id] : undefined) as { type?: unknown; key?: unknown; env?: unknown } | undefined;
    const view: PackageProviderCredentialView = {};
    if (stored?.type === "oauth" || stored?.type === "api_key") view.type = stored.type;
    if (stored?.type === "api_key" && typeof stored.key === "string" && stored.key) view.key = ENV_MASK_MARKER;
    if (stored?.env && typeof stored.env === "object") {
      const env: Record<string, string> = {};
      for (const name of Object.keys(stored.env)) env[name] = ENV_MASK_MARKER;
      if (Object.keys(env).length > 0) view.env = env;
    }
    return view;
  });

  // Key + variables together (D2). Gate → stateless parse / validation → key-variable rule → gate re-check
  // after the last await → locked write → bounded availability refresh → bridges. One audit line per call.
  fastify.put<{ Params: { id: string }; Body: unknown }>("/api/package-providers/:id/credential", async (request, reply) => {
    const id = request.params.id;
    const fields = auditRequestFields(request);
    const audit = (outcome: string) => auditLine("provider-auth", "package_credential_write", { provider: auditPrefix(id, 64), outcome, ...fields });
    const send = (status: number, body: Record<string, unknown>, outcome: string) => {
      audit(outcome);
      return reply.code(status).send(body);
    };
    const owner = await credentialGate(id);
    if (owner === undefined) {
      audit("not_applicable");
      return notApplicable(reply);
    }
    const parsed = parseApiKeyBody({ ...(request.body && typeof request.body === "object" ? request.body : {}), provider: id });
    if (!parsed.ok) return send(400, { error: parsed.error.code, code: parsed.error.code, ...(parsed.error.vars ? { vars: parsed.error.vars } : {}) }, "invalid");
    const { patch } = parsed;
    const invalid = validateEnvPatch(id, patch.env);
    if (invalid) return send(400, { error: invalid.code, code: invalid.code, ...(invalid.vars ? { vars: invalid.vars } : {}) }, "invalid");
    const reg = registrationOf(owner, id);
    // pi reads the key only from the stored key: the key's own variable is never a stored variable.
    const keyVars = new Set(!reg?.native && typeof reg?.config.apiKey === "string" ? envNames(reg.config.apiKey) : []);
    const keyVar = Object.keys(patch.env?.set ?? {}).find((n) => keyVars.has(n));
    if (keyVar) return send(400, { error: PACKAGE_KEY_VARIABLE, code: PACKAGE_KEY_VARIABLE, vars: { name: keyVar } }, "key_variable");
    const runtime = await getRuntime().catch(() => undefined);
    const methods = authMethods(runtime?.getProvider(id) ?? reg?.native, !!reg?.native);
    const apiKey = methods.find((m) => m.kind === "api_key");
    const rules = { keyRequired: apiKey?.form === "key", oauthOnly: !apiKey && methods.some((m) => m.kind === "oauth") };
    // Final gate after the last await before the write (the sign-in write's owner check).
    if ((await credentialGate(id)) !== owner) return send(400, { error: "The package no longer provides this provider", code: "provider_auth.package_owner_changed" }, "owner_changed");
    try {
      await writePackageCredential(id, patch, rules);
    } catch (err) {
      const r = refusal(err);
      if (r.status === 500) request.log.warn(err, "Package credential write failed");
      return send(r.status, r.body, r.status === 500 ? "write_failed" : "refused");
    }
    audit("written");
    await refreshAvailability(id);
    notifyBridges();
    syncProvider(id, "credential");
    return { ok: true };
  });

  fastify.delete<{ Params: { id: string } }>("/api/package-providers/:id/credential", async (request, reply) => {
    const id = request.params.id;
    const audit = (outcome: string) =>
      auditLine("provider-auth", "package_credential_remove", { provider: auditPrefix(id, 64), outcome, ...auditRequestFields(request) });
    const owner = await credentialGate(id);
    if (owner === undefined) {
      audit("not_applicable");
      return notApplicable(reply);
    }
    try {
      await removeCredential(id);
    } catch (err) {
      const r = refusal(err);
      if (r.status === 500) request.log.warn(err, "Package credential removal failed");
      audit(r.status === 500 ? "write_failed" : "refused");
      return reply.code(r.status).send(r.body);
    }
    audit("removed");
    await refreshAvailability(id);
    notifyBridges();
    syncProvider(id, "credential");
    return { ok: true };
  });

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
      // A login pi built (`form: key`) must return a key; one a native provider wrote may return variables only.
      const keyForm = method === "api_key" && !registrationOf(owner, id)?.native;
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
        if (credential.type === "api_key") {
          const hasKey = typeof credential.key === "string" && credential.key.trim().length > 0;
          const hasEnv = !!credential.env && Object.keys(credential.env).length > 0;
          if (keyForm ? !hasKey : !hasKey && !hasEnv) refuse("empty_key", "Sign-in returned no key");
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
        // Before the flow reports complete: the next list sees the provider set up (bounded, no network).
        await refreshAvailability(provider);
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
          syncProvider(id, "signin");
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

  fastify.post("/api/package-providers/refresh", async (request, reply) => {
    void deps.loader.requestRun({ trigger: "refresh", refresh: true }).catch((err) => {
      request.log.warn({ err }, "package-provider refresh failed");
    });
    const body: PackageProvidersRefreshAccepted = { queued: true };
    return reply.code(202).send(body);
  });
}
