/**
 * Singleton accessor for the server-resident model registry.
 *
 * Lazy initialization: on first call, obtains the server's single pi
 * `ModelRuntime` (`server-model-runtime.ts`), wraps it in the
 * `InternalAuthStorage` + `InternalRegistry` facades, and caches the instance.
 *
 * See changes: add-dashboard-model-proxy (design §1), collapse-model-proxy-onto-modelruntime (D5, D6).
 */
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
    await cachedRegistry.loadBlocks();
    // `builtinIds` was snapshotted above, before any package entry is applied (D4.1).
    cachedRegistry.reconcilePackages();
    // Fire-and-forget initial custom-provider discovery so /api/models reflects
    // providers.json without waiting on the first request. Non-fatal on error.
    cachedRegistry.discover().catch(() => {});
    lastError = null;
    return cachedRegistry;
  } catch (err) {
    lastError = (err as Error).message;
    throw err;
  }
}

export async function refreshModelRegistry(): Promise<void> {
  if (!cachedRegistry) return;
  await cachedRegistry.refresh();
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
  cachedRegistry = null;
  pendingRegistry = null;
  cachedRuntime = null;
  lastError = null;
  disposeServerModelRuntime();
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
