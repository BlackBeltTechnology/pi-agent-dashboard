/**
 * The server's ONE pi `ModelRuntime`.
 *
 * Created once, lazily, with the dashboard's credential store:
 *   - `credentials: DashboardCredentialStore` — never pi's own file store;
 *   - `modelsPath: null` — built-in catalogue only; the dashboard keeps
 *     composing `models.json` + `providers.json` itself (D3);
 *   - `refreshOnCreate: false`, `allowModelNetwork: false` — no network and no
 *     credential write at boot (a near-expiry OAuth token is NOT refreshed by
 *     `create()`), D4.
 *
 * The model proxy, `/api/models`, the plugin model runtime and the
 * provider-auth OAuth flow listing all answer from it. A failed `create()` is
 * memoized, so every surface reports the SAME error (one failure domain, D6).
 *
 * See change: collapse-model-proxy-onto-modelruntime (D1, D4, D6).
 */
import { join } from "node:path";
import { getDefaultRegistry } from "@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js";
import { DashboardCredentialStore, type RuntimeCredentialStore } from "../auth/dashboard-credential-store.js";
import { PackageSharedModelsStore } from "./shared-models-store.js";

/** Package the runtime comes from — the only pi surface the server loads (diagnostics label). */
const PI_CODING_AGENT_PACKAGE = "@earendil-works/pi-coding-agent";

/** The slice of pi-ai's `Provider` the server reads. */
interface RuntimeProvider {
  id: string;
  name?: string;
  auth?: { oauth?: unknown; apiKey?: unknown };
}

/** pi-ai `AuthResult` slice. */
interface RuntimeAuthResult {
  auth: { apiKey?: string; headers?: Record<string, string>; baseUrl?: string };
}

/** pi-coding-agent `ProviderConfigInput` slice the server registers. */
export interface RuntimeProviderConfig {
  baseUrl?: string;
  apiKey?: string;
  api?: string;
  headers?: Record<string, string>;
  /** Also send `Authorization: Bearer <key>` (pi provider config). */
  authHeader?: boolean;
  models?: unknown[];
}

/**
 * The slice of pi-coding-agent's `ModelRuntime` the server consumes.
 * Structural so tests drive it with a fake and the server never imports pi-ai.
 */
export interface ServerModelRuntime {
  getProviders(): readonly RuntimeProvider[];
  getProvider(providerId: string): RuntimeProvider | undefined;
  getModels(providerId?: string): readonly any[];
  /** Every model type (chat, classifier, image, ...). Optional: fakes may omit it. */
  getAllModels?(providerId?: string): readonly any[];
  getAuth(model: any, overrides?: { signal?: AbortSignal }): Promise<RuntimeAuthResult | undefined>;
  streamSimple(model: any, context: any, options?: any): AsyncIterable<any>;
  registerProvider(providerId: string, config: RuntimeProviderConfig): void;
  unregisterProvider(providerId: string): void;
  /** Register a complete provider object as given (pi `ModelRuntime.registerNativeProvider`). Optional: fakes may omit it. */
  registerNativeProvider?(provider: unknown): void;
  /** Sync: the provider has a stored credential or its own auth resolves (pi `hasConfiguredAuth`). Optional. */
  hasConfiguredAuth?(providerId: string): boolean;
  /**
   * pi composition / config errors, one `Provider "<id>": …` paragraph per rejected
   * provider. Optional: fakes may omit it. See change: package-registered-provider-loading (D4.4).
   */
  getError?(): string | undefined;
  /**
   * pi-ai `Models.checkAuth`: async, refreshes no OAuth token, writes nothing.
   * Feeds the api-key fallback catalogue. See change: fix-provider-catalogue-first-run.
   */
  checkAuth(providerId: string): Promise<{ source?: string; type: "api_key" | "oauth" } | undefined>;
  /**
   * pi >= 1.6: resolves when every credential modification started so far is
   * written or failed (a SNAPSHOT). Optional: older pi lacks it.
   * See change: settle-server-credential-writes-on-exit.
   */
  settleCredentialWrites?(): Promise<void>;
}

export interface CreateRuntimeOptions {
  credentials: RuntimeCredentialStore;
  modelsPath: null;
  refreshOnCreate: false;
  allowModelNetwork: false;
  /** Package ids share pi's `models-store.json`; others stay in memory (D1). See change: refresh-session-models-on-provider-change. */
  modelsStore?: PackageSharedModelsStore;
}

/** The slice of the pi-coding-agent index the server consumes. */
interface PiCodingAgentModule {
  ModelRuntime?: { create(options: CreateRuntimeOptions): Promise<ServerModelRuntime> };
  VERSION?: string;
  getAgentDir?: () => string;
}

export interface ServerModelRuntimeHandle {
  runtime: ServerModelRuntime;
  /** Resolved pi-coding-agent version (diagnostics). */
  version: string | undefined;
  /** pi's `getAgentDir`, for locating `models.json`. See change: add-radius-provider-login. */
  getAgentDir?: () => string;
  /** The runtime's models store (read by the package refresh coordinator). */
  modelsStore?: PackageSharedModelsStore;
}

/** A failed `create()` carries the resolved version for diagnostics. */
export class ModelRuntimeUnavailableError extends Error {
  readonly version: string | undefined;
  constructor(message: string, version: string | undefined, options?: ErrorOptions) {
    super(message, options);
    this.name = "ModelRuntimeUnavailableError";
    this.version = version;
  }
}

export type ModuleLoader = () => Promise<unknown>;

/** Applied package provider ids (wired by server.ts; a setter avoids an import cycle via the registry). */
let sharedModelIds: () => ReadonlySet<string> = () => new Set();
export function setSharedModelsIds(source: () => ReadonlySet<string>): void {
  sharedModelIds = source;
}

/** The exact options every server runtime is created with. Exported so tests pin them. */
export function runtimeCreateOptions(credentials: RuntimeCredentialStore, storePath?: string): CreateRuntimeOptions {
  const base = { credentials, modelsPath: null, refreshOnCreate: false, allowModelNetwork: false } as const;
  if (!storePath) return base;
  const modelsStore = new PackageSharedModelsStore({
    isShared: (id) => sharedModelIds().has(id),
    path: storePath,
  });
  return { ...base, modelsStore };
}

/** Loads through the registry so the selected/overridden pi install is the one used (D3). */
const defaultLoadModule: ModuleLoader = async () =>
  (await getDefaultRegistry().resolveModule("pi-coding-agent")).module;

let loadModule: ModuleLoader = defaultLoadModule;
let pending: Promise<ServerModelRuntimeHandle> | null = null;

async function createRuntime(): Promise<ServerModelRuntimeHandle> {
  let version: string | undefined;
  try {
    const mod = (await loadModule()) as PiCodingAgentModule;
    if (typeof mod?.VERSION === "string" && mod.VERSION) version = mod.VERSION;
    const ModelRuntime = mod?.ModelRuntime;
    if (typeof ModelRuntime?.create !== "function") {
      throw new Error(`ModelRuntime.create is not exported by ${PI_CODING_AGENT_PACKAGE}`);
    }
    const storePath = typeof mod.getAgentDir === "function" ? join(mod.getAgentDir(), "models-store.json") : undefined;
    const options = runtimeCreateOptions(new DashboardCredentialStore(), storePath);
    const runtime = await ModelRuntime.create(options);
    if (typeof runtime?.getProviders !== "function") {
      throw new Error("ModelRuntime.getProviders is not a function");
    }
    return {
      runtime,
      version,
      getAgentDir: typeof mod.getAgentDir === "function" ? mod.getAgentDir : undefined,
      modelsStore: options.modelsStore,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new ModelRuntimeUnavailableError(message, version, { cause: err });
  }
}

/** The server's single runtime. Created on first call; a rejection is memoized. */
export function getServerModelRuntime(): Promise<ServerModelRuntimeHandle> {
  pending ??= createRuntime();
  return pending;
}

/**
 * The memoized runtime promise if one was ever requested, else `null`. Never
 * creates a runtime (the exit barrier must not start one just to settle it).
 * See change: settle-server-credential-writes-on-exit.
 */
export function peekServerModelRuntime(): Promise<ServerModelRuntimeHandle> | null {
  return pending;
}

/** Test seam: replace the pi-coding-agent loader and drop the memoized runtime. `null` restores the default. */
export function _setRuntimeModuleLoaderForTests(loader: ModuleLoader | null): void {
  loadModule = loader ?? defaultLoadModule;
  pending = null;
}

/** Drop the memoized runtime (next call re-creates). */
export function disposeServerModelRuntime(): void {
  pending = null;
}
