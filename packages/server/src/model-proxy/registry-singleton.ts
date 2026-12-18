/**
 * Singleton accessor for the server-resident model registry.
 *
 * Lazy initialization: on first call, obtains the server's single pi
 * `ModelRuntime` (`server-model-runtime.ts`), wraps it in the
 * `InternalAuthStorage` + `InternalRegistry` facades, and caches the instance.
 *
 * See changes: add-dashboard-model-proxy (design §1), collapse-model-proxy-onto-modelruntime (D5, D6).
 */
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolvePiAgentDir } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import {
  flattenModelsJson,
  parsePiJson,
  readProviderBlocks,
} from "@blackbelt-technology/pi-dashboard-shared/models-json-reader.js";
import type { ProviderBlock } from "@blackbelt-technology/pi-dashboard-shared/provider-overrides.js";
import { readAuthJson } from "../auth/provider-auth-storage.js";
import { exitBarrier } from "../lifecycle/credential-exit-barrier.js";
import { readProvidersFromDisk, resolveProbeApiKey } from "../package/provider-probe.js";
import { discoverAllCustomProviders } from "./custom-provider-discovery.js";
import { InternalAuthStorage } from "./internal-auth-storage.js";
import { type CustomModelEntry, type CustomProviderEntry, InternalRegistry } from "./internal-registry.js";
import type { PackageProviderApplyState, PackageProviderSource } from "./package-provider-contract.js";
import {
  disposeServerModelRuntime,
  getServerModelRuntime,
  type ServerModelRuntime,
} from "./server-model-runtime.js";
import { type SettledModelWindow, setSettledModelWindows } from "./settled-model-windows.js";

let cachedRegistry: InternalRegistry | null = null;
let cachedRuntime: ServerModelRuntime | null = null;
let lastError: string | null = null;
/** Global package provider source (the loader). Module-level: survives dispose/rebuild of the registry. */
let packageSource: PackageProviderSource | null = null;

// ── Disk readers ──────────────────────────────────────────────────────────────

const PROVIDERS_PATH = join(homedir(), ".pi", "agent", "providers.json");
/** `models.json` under pi's agent dir (honours `PI_CODING_AGENT_DIR`), resolved per call. */
const modelsPath = (): string => join(resolvePiAgentDir(), "models.json");

function readProviders(): Record<string, CustomProviderEntry> {
  if (!existsSync(PROVIDERS_PATH)) return {};
  try {
    const raw = JSON.parse(readFileSync(PROVIDERS_PATH, "utf-8"));
    return raw.providers ?? {};
  } catch {
    return {};
  }
}

/** Parse `<agentDir>/models.json` as pi does (BOM, `//` comments, trailing commas); `null` when absent or broken (warned). */
function readModelsJson(): unknown {
  const path = modelsPath();
  if (!existsSync(path)) return null;
  try {
    return parsePiJson(readFileSync(path, "utf-8"));
  } catch (err) {
    // A syntax error is no longer silent — warn so a broken file is diagnosable.
    console.warn(`[model-proxy] models.json parse failed: ${(err as Error).message}`);
    return null;
  }
}

/** Every provider block of `models.json`, for the registry's hybrid apply. */
export function readBlocks(): Record<string, ProviderBlock> {
  return readProviderBlocks(readModelsJson());
}

/** Exported for unit tests. Reads `<agentDir>/models.json` via the shared reader. */
export function readModels(): CustomModelEntry[] {
  const raw = readModelsJson();
  if (raw === null) return [];
  // Native nested `providers.<p>.models[]` + legacy top-level shapes, via the
  // single shared reader both registry paths use. See change:
  // honor-native-models-json-metadata.
  return flattenModelsJson(raw) as CustomModelEntry[];
}

/**
 * Synthetic api_key credentials for custom providers, keyed by provider name.
 * Custom-provider apiKeys live in providers.json#providers (not auth.json), so
 * the registry's auth-filter (canRouteModel) and the proxy's key resolution
 * would otherwise treat every discovered custom model as unauthenticated and
 * exclude it from `getAvailable()`. Resolves literal / `$ENV` keys.
 * See change: add-agent-role-model-tools.
 */
function readCustomProviderCreds(): Record<string, { type: "api_key"; key: string }> {
  const out: Record<string, { type: "api_key"; key: string }> = {};
  for (const [name, entry] of Object.entries(readProviders())) {
    const resolved = resolveProbeApiKey({ apiKey: entry.apiKey ?? "", name, readProviders: readProvidersFromDisk });
    if (resolved.ok && resolved.key) out[name] = { type: "api_key", key: resolved.key };
  }
  return out;
}

/** auth.json credentials plus synthetic custom-provider api_key creds. */
function readAugmentedAuth(): Record<string, any> {
  return { ...readAuthJson(), ...readCustomProviderCreds() };
}

// ── Public API ────────────────────────────────────────────────────────────────

/** In-flight first initialization: concurrent first callers share ONE registry (one projection owner). */
let pendingRegistry: Promise<InternalRegistry> | null = null;
/**
 * Settles once init is fully done — blocks loaded, packages reconciled, initial discover finished
 * (never rejects). `cachedRegistry` is published earlier, half-built. See `registryIdle()`.
 */
let initSettled: Promise<void> | null = null;
/** The refresh run in progress, and the single run queued behind it (see `refreshModelRegistry`). */
let refreshRun: Promise<void> | null = null;
let refreshQueued: Promise<void> | null = null;

// ── Settle hook + settled snapshot (the store lives in `settled-model-windows.ts`) ──
// `getModelRegistry()` resolves before custom-provider discovery finishes, so a model's window read
// from it can be partial. `registryIdle()` is the settled point; the snapshot is taken only
// there, so no partial view is ever published. See change: authoritative-context-window (D4).

/** Bumped by dispose: a settle that finishes after it is dropped. */
let settleGeneration = 0;
let settleInFlight = false;
let settleDirty = false;
const settleListeners = new Set<() => void>();

/**
 * Run `cb` every time the registry settles (build, refresh or reconcile finished, discovery done),
 * after the snapshot was refreshed. Returns an unsubscribe. Listeners are cleared on dispose.
 */
export function onRegistrySettled(cb: () => void): () => void {
  settleListeners.add(cb);
  return () => {
    settleListeners.delete(cb);
  };
}

function takeSettledSnapshot(registry: InternalRegistry): Map<string, SettledModelWindow> {
  const out = new Map<string, SettledModelWindow>();
  for (const m of registry.getAll()) {
    if (typeof m?.provider !== "string" || typeof m?.id !== "string") continue;
    if (typeof m.contextWindow !== "number") continue;
    out.set(`${m.provider}/${m.id}`, { contextWindow: m.contextWindow, defaulted: m.contextWindowDefaulted === true });
  }
  return out;
}

/** Publish the snapshot and tell the listeners (each guarded: one failing listener never blocks the rest). */
function publishSettled(registry: InternalRegistry): void {
  setSettledModelWindows(takeSettledSnapshot(registry));
  for (const cb of [...settleListeners]) {
    try {
      cb();
    } catch (err) {
      console.warn(`[model-proxy] registry settle listener failed: ${(err as Error)?.message ?? err}`);
    }
  }
}

/** Wait for idle (again while a request arrived meanwhile), then publish unless disposed. Never rejects. */
async function runSettle(gen: number): Promise<void> {
  try {
    do {
      settleDirty = false;
      await registryIdle();
    } while (settleDirty && gen === settleGeneration);
    if (gen === settleGeneration && cachedRegistry) publishSettled(cachedRegistry);
  } catch {
    // build failed: nothing settled; a later refresh retries.
  }
}

/** Coalesced: one wait in flight; a request during it makes it wait for idle once more. */
function scheduleSettle(): void {
  if (settleInFlight) {
    settleDirty = true;
    return;
  }
  settleInFlight = true;
  const gen = settleGeneration;
  const settling = runSettle(gen).then(() => {
    if (gen !== settleGeneration) return;
    settleInFlight = false;
    // A refresh requested from inside a listener arrived after the last idle wait.
    if (settleDirty) {
      settleDirty = false;
      scheduleSettle();
    }
  });
  void settling.catch((err) => console.error("[model-proxy] settle error:", err));
}

export function getModelRegistry(): Promise<InternalRegistry> {
  if (cachedRegistry) return Promise.resolve(cachedRegistry);
  pendingRegistry ??= initModelRegistry().finally(() => {
    pendingRegistry = null;
  });
  return pendingRegistry;
}

async function initModelRegistry(): Promise<InternalRegistry> {
  try {
    const { runtime } = await getServerModelRuntime();
    // Custom-provider keys plus keys implied by `models.json` blocks (stored credentials still win).
    const authStorage = new InternalAuthStorage(runtime, () => ({
      ...(cachedRegistry?.getBlockCreds() ?? {}),
      ...(cachedRegistry?.getSharedCopyCreds() ?? {}),
      ...readCustomProviderCreds(),
    }), undefined, () => cachedRegistry?.getAppliedPackageProviderIds() ?? new Set());
    cachedRuntime = runtime;
    cachedRegistry = new InternalRegistry(runtime, authStorage, {
      readProviders,
      readModels,
      readBlocks,
      readAuth: readAugmentedAuth,
      discoverCustomProviders: discoverAllCustomProviders,
      // Delegates, so a source set after construction is read on the next reconcile.
      packageProviders: { getGroups: () => packageSource?.getGroups() ?? [] },
    });
    const registry = cachedRegistry;
    const blocksReady = (async () => {
      await registry.loadBlocks();
      // `builtinIds` was snapshotted above, before any package entry is applied (D4.1).
      registry.reconcilePackages();
    })();
    // Fire-and-forget initial custom-provider discovery so /api/models reflects
    // providers.json without waiting on first request. Non-fatal on error. `registryIdle()` awaits it.
    initSettled = blocksReady
      .then(() => registry.discover())
      .then(
        () => undefined,
        () => undefined,
      );
    await blocksReady;
    lastError = null;
    scheduleSettle();
    return cachedRegistry;
  } catch (err) {
    lastError = (err as Error).message;
    throw err;
  }
}

/**
 * Reload the registry from disk. Coalescing: one run at a time; a call while a run is in progress
 * queues exactly one more and every such caller receives that queued run's promise — so it starts
 * after the call and reads the state written before it. Concurrent `refresh()` runs would observe
 * each other's reset state. A no-op before the first build. See change: add-provider-completion-test (D6).
 */
export function refreshModelRegistry(): Promise<void> {
  const registry = cachedRegistry;
  if (!registry) return Promise.resolve();
  if (!refreshRun) {
    const run = startRefreshRun(registry);
    scheduleSettle();
    return run;
  }
  refreshQueued ??= refreshRun
    .catch(() => {})
    .then(() => {
      refreshQueued = null;
      return startRefreshRun(cachedRegistry ?? registry);
    });
  scheduleSettle();
  return refreshQueued;
}

function startRefreshRun(registry: InternalRegistry): Promise<void> {
  const run: Promise<void> = registry.refresh().finally(() => {
    // A queued run takes over `refreshRun` itself, so there is no instant with no run while one is queued.
    if (refreshRun === run && !refreshQueued) refreshRun = null;
  });
  refreshRun = run;
  return run;
}

/**
 * Resolves when the model runtime can answer from complete data: the registry is built, init is fully
 * done (blocks, packages, initial discover) and no refresh is running or queued. Builds the registry
 * when needed; rejects when it cannot be built. Callers apply their own bound.
 */
export async function registryIdle(): Promise<void> {
  await getModelRegistry();
  for (;;) {
    await initSettled;
    const pending = refreshQueued ?? refreshRun;
    if (!pending) return;
    await pending.catch(() => {});
  }
}

/**
 * Wire the global package provider source (the loader). Set before the registry is built;
 * kept across `disposeModelRegistry()`. See change: package-registered-provider-loading (D4).
 */
export function setPackageProviderSource(src: PackageProviderSource | null): void {
  packageSource = src;
}

/** Build the registry if needed, then reconcile package registrations onto the runtime. */
export async function reconcilePackageProviders(): Promise<void> {
  (await getModelRegistry()).reconcilePackages();
  scheduleSettle();
}

/** Per-name package apply outcome of the current registry; `[]` when it is not built. */
export function getPackageApplyStates(): readonly PackageProviderApplyState[] {
  return cachedRegistry?.getPackageApplyStates() ?? [];
}

/** Package provider names applied on the current registry's runtime; empty when it is not built. */
export function getAppliedPackageProviderIds(): ReadonlySet<string> {
  return cachedRegistry?.getAppliedPackageProviderIds() ?? new Set();
}

/** The built registry, or `null` before the first build (never builds it). */
export function peekModelRegistry(): InternalRegistry | null {
  return cachedRegistry;
}

/** Provider ids pi ships built in (before any dashboard projection). */
export async function getBuiltinProviderIds(): Promise<ReadonlySet<string>> {
  return (await getModelRegistry()).getBuiltinIds();
}

export function disposeModelRegistry(): void {
  settleGeneration++;
  settleInFlight = false;
  settleDirty = false;
  setSettledModelWindows(null);
  settleListeners.clear();
  cachedRegistry = null;
  pendingRegistry = null;
  cachedRuntime = null;
  initSettled = null;
  refreshRun = null;
  refreshQueued = null;
  lastError = null;
  disposeServerModelRuntime();
}

/**
 * What a pi session adds to every provider call, so dashboard calls are routed and
 * attributed like one. pi-ai derives provider headers from these: `sessionId` →
 * `x-opencode-session` (required by OpenCode Go), session-affinity / prompt-cache keys
 * (OpenRouter, Fireworks, Mistral, OpenAI Responses); `identity.attribution` →
 * `x-opencode-client`, OpenRouter `HTTP-Referer`/`X-OpenRouter-Title`, NVIDIA
 * `X-BILLING-INVOKE-ORIGIN`. Mirrors pi-agent-core's `DEFAULT_AGENT_IDENTITY` (pi-ai's
 * `PI_ATTRIBUTION`); copied because the server never imports pi-ai.
 */
const PI_IDENTITY = { attribution: { name: "pi", url: "https://pi.dev", categories: ["cli-agent"] } };

function sessionParity(sessionId?: string): { sessionId: string; identity: typeof PI_IDENTITY } {
  return { sessionId: sessionId || `dashboard-${randomUUID()}`, identity: PI_IDENTITY };
}

export interface StreamSimpleOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
  maxTokens?: number;
  temperature?: number;
  /** Accepted for caller compatibility; never forwarded (see `getStreamSimpleFn`). */
  apiKey?: unknown;
}

export type RuntimeStreamSimpleFn = (model: any, context: any, options?: StreamSimpleOptions) => AsyncIterable<any>;

/**
 * The runtime's `streamSimple`, once the registry is initialized; `null`
 * before. Only the request OPTIONS the runtime understands are forwarded
 * (`headers`, `maxTokens`, `temperature`, `signal`): callers hand over their
 * whole route/plugin opts object, which also carries `apiKey` (an OAuth access
 * token passed as an api-key override would be sent as the wrong header — the
 * runtime re-reads the credential and applies the provider's own auth path)
 * and the transcript (`system`, `messages`, `tools`, `model`), which belongs
 * in the Context, never under another key.
 * See change: collapse-model-proxy-onto-modelruntime (D5).
 */
export function getStreamSimpleFn(): RuntimeStreamSimpleFn | null {
  const runtime = cachedRuntime;
  if (!runtime) return null;
  return (model, context, options = {}) => {
    // A stream may refresh a credential on start; once an exit committed, no
    // new one starts. Gate-only (not tracked): a stream can outlive the exit
    // budget. See change: settle-server-credential-writes-on-exit.
    exitBarrier.assertOpen();
    const { headers, maxTokens, temperature, signal } = options;
    return runtime.streamSimple(model, context, {
      ...(headers ? { headers } : {}),
      ...(maxTokens != null ? { maxTokens } : {}),
      ...(temperature != null ? { temperature } : {}),
      ...(signal ? { signal } : {}),
      // No caller-chosen sessionId here: each call is its own conversation.
      ...sessionParity(),
    });
  };
}

/** Options of the completion test's private stream function (`getTestStreamFn`). */
interface TestStreamOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
  maxTokens?: number;
  timeoutMs?: number;
  /** Per-conversation id; pi-ai derives provider routing headers from it (e.g. `x-opencode-session`). */
  sessionId?: string;
  transport?: "sse" | "websocket" | "auto";
  fetch?: typeof fetch;
  onResponse?: (response: { status: number; headers: Record<string, string> }, model?: unknown) => void | Promise<void>;
  /** The explicit test-only key of an Environment row; never a stored credential. */
  apiKey?: string;
}

export type TestStreamFn = (model: any, context: any, options?: TestStreamOptions) => AsyncIterable<any>;

/**
 * Private stream function of the completion test (`completion-test.ts` only). Unlike
 * `getStreamSimpleFn()` — which server plugins reach with their whole opts object — it forwards
 * `fetch` / `onResponse` / `timeoutMs` / `transport` and, when given, the explicit `apiKey`, and always
 * pins `maxRetries: 0` (one attempt). `getStreamSimpleFn()` stays narrow on purpose: widening it would
 * let a plugin pass a `fetch` that sees resolved credentials. `null` before the registry is built.
 * See change: add-provider-completion-test (D2).
 */
export function getTestStreamFn(): TestStreamFn | null {
  const runtime = cachedRuntime;
  if (!runtime) return null;
  return (model, context, options = {}) => {
    exitBarrier.assertOpen();
    const { fetch: fetchFn, onResponse, timeoutMs, transport, signal, headers, maxTokens, apiKey, sessionId } = options;
    return runtime.streamSimple(model, context, {
      ...(fetchFn ? { fetch: fetchFn } : {}),
      ...(onResponse ? { onResponse } : {}),
      maxRetries: 0,
      ...(timeoutMs != null ? { timeoutMs } : {}),
      ...(transport ? { transport } : {}),
      ...(signal ? { signal } : {}),
      ...(headers ? { headers } : {}),
      ...(maxTokens != null ? { maxTokens } : {}),
      ...(apiKey ? { apiKey } : {}),
      ...sessionParity(sessionId),
    });
  };
}

export interface ModelProxyStatus {
  status: "ready" | "degraded";
  reason?: string;
}

export function getModelProxyStatus(): ModelProxyStatus {
  if (cachedRegistry) return { status: "ready" };
  if (lastError) return { status: "degraded", reason: lastError };
  return { status: "degraded", reason: "Model registry not yet initialized" };
}
