/**
 * Package refresh coordinator (D2, D4, D5).
 *
 * `refreshPackageProviders(ids, trigger)` pulls package-provider model lists
 * from the network on the server runtime: one scoped
 * `refresh({allowNetwork:true, providers:[id], force:true, signal})` per id, in
 * parallel, each bounded by a 30 s timeout. pi reports a refresh cancelled by a
 * newer one as success, so an unchanged stored `checkedAt` after a clean call
 * means "cancelled" and the id is retried (at most twice). `changed` compares the
 * stored model lists (not `checkedAt`) before vs after. Never rejects.
 *
 * `maybeSharedPackageRefresh()` runs it for every applied package id at most
 * once per 5 minutes (server-wide, recorded at start, plus an in-flight guard)
 * and notifies bridges when a list changed. Never awaited by its callers.
 *
 * One `[package-model-refresh] …` log line per run; messages are redacted.
 *
 * See change: refresh-session-models-on-provider-change.
 */
import { redactSecrets } from "../spawn-process/spawned-turn-log.js";
import { packageProviderIds } from "./package-provider-ids.js";
import { getServerModelRuntime } from "./server-model-runtime.js";
import type { ModelsStoreEntry } from "./shared-models-store.js";

export type PackageRefreshTrigger = "signin" | "credential" | "refresh" | "request_models";

export interface CoordinatorRuntime {
  refresh?(opts: {
    allowNetwork: boolean;
    providers: readonly string[];
    force: boolean;
    signal?: AbortSignal;
  }): Promise<{ aborted?: boolean; errors?: ReadonlyMap<string, unknown> } | undefined>;
}

export interface StoredModelsReader {
  read(providerId: string): Promise<ModelsStoreEntry | undefined>;
}

export interface PackageModelRefreshDeps {
  getRuntime: () => Promise<{ runtime: CoordinatorRuntime; store?: StoredModelsReader }>;
  /** Applied global package provider ids (natives included). */
  appliedIds: () => Iterable<string>;
  notifyBridges: () => void;
  now?: () => number;
  log?: (line: string) => void;
  timeoutMs?: number;
  throttleMs?: number;
}

export interface PackageRefreshRun {
  changed: boolean;
  /** Provider id → redacted error message. */
  errors: Map<string, string>;
  retried: string[];
}

const PACKAGE_REFRESH_TIMEOUT_MS = 30_000;
const PACKAGE_REFRESH_THROTTLE_MS = 5 * 60_000;
const MAX_RETRIES = 2;

const errMsg = (err: unknown): string => redactSecrets(err instanceof Error ? err.message : String(err));
const modelsKey = (e: ModelsStoreEntry | undefined): string => JSON.stringify(e?.models ?? null);

export function createPackageModelRefresh(deps: PackageModelRefreshDeps) {
  const now = deps.now ?? Date.now;
  const timeoutMs = deps.timeoutMs ?? PACKAGE_REFRESH_TIMEOUT_MS;
  const throttleMs = deps.throttleMs ?? PACKAGE_REFRESH_THROTTLE_MS;
  let inFlight = false;
  let lastStart: number | undefined;

  const readSafe = async (store: StoredModelsReader | undefined, id: string) => {
    try {
      return await store?.read(id);
    } catch {
      return undefined;
    }
  };

  /** One scoped refresh bounded by its own timeout. Resolves "ok" | error message. */
  async function callOnce(runtime: CoordinatorRuntime, id: string): Promise<{ error?: string }> {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    const aborted = new Promise<"timeout">((resolve) => ac.signal.addEventListener("abort", () => resolve("timeout")));
    try {
      const call = Promise.resolve(
        runtime.refresh?.({ allowNetwork: true, providers: [id], force: true, signal: ac.signal }),
      );
      call.catch(() => {}); // an abandoned call must not surface as unhandled
      const res = await Promise.race([call, aborted]);
      if (res === "timeout" || ac.signal.aborted) return { error: `timed out after ${timeoutMs}ms` };
      const err = res?.errors?.get(id);
      return err !== undefined ? { error: errMsg(err) } : {};
    } catch (err) {
      return { error: ac.signal.aborted ? `timed out after ${timeoutMs}ms` : errMsg(err) };
    } finally {
      clearTimeout(timer);
    }
  }

  async function refreshOne(
    runtime: CoordinatorRuntime,
    store: StoredModelsReader | undefined,
    id: string,
    run: PackageRefreshRun,
  ): Promise<void> {
    const first = await readSafe(store, id);
    let before = first;
    for (let attempt = 0; ; attempt++) {
      const { error } = await callOnce(runtime, id);
      if (error !== undefined) {
        run.errors.set(id, error);
        break;
      }
      const after = await readSafe(store, id);
      // A clean call that left `checkedAt` untouched was cancelled by a newer refresh.
      if (!store || after?.checkedAt !== before?.checkedAt || attempt >= MAX_RETRIES) break;
      if (!run.retried.includes(id)) run.retried.push(id);
      before = after;
    }
    if (modelsKey(first) !== modelsKey(await readSafe(store, id))) run.changed = true;
  }

  async function refreshPackageProviders(
    ids: readonly string[],
    trigger: PackageRefreshTrigger,
  ): Promise<PackageRefreshRun> {
    const started = now();
    const run: PackageRefreshRun = { changed: false, errors: new Map(), retried: [] };
    try {
      if (ids.length > 0) {
        const { runtime, store } = await deps.getRuntime();
        await Promise.all(ids.map((id) => refreshOne(runtime, store, id, run)));
      }
    } catch (err) {
      for (const id of ids) if (!run.errors.has(id)) run.errors.set(id, errMsg(err));
    }
    const errors = [...run.errors].map(([id, m]) => `${id}: ${m}`).join("; ");
    (deps.log ?? console.log)(
      redactSecrets(
        `[package-model-refresh] trigger=${trigger} ids=[${ids.join(",")}] ms=${now() - started} ` +
          `changed=${run.changed} retried=[${run.retried.join(",")}] errors=[${errors}]`,
      ),
    );
    return run;
  }

  /** Throttled all-package refresh for model-list requests. Never awaited; never throws. */
  function maybeSharedPackageRefresh(): void {
    const t = now();
    if (inFlight || (lastStart !== undefined && t - lastStart < throttleMs)) return;
    inFlight = true;
    lastStart = t;
    const run = async (): Promise<void> => {
      try {
        const res = await refreshPackageProviders([...deps.appliedIds()], "request_models");
        if (res.changed) deps.notifyBridges();
      } finally {
        inFlight = false;
      }
    };
    // refreshPackageProviders never rejects; notifyBridges failures are not ours to surface.
    void run().catch(() => {});
  }

  return { refreshPackageProviders, maybeSharedPackageRefresh };
}

// ── Process-wide instance ──────────────────────────────────────────────────

const defaultDeps = (): PackageModelRefreshDeps => ({
  getRuntime: async () => {
    const h = await getServerModelRuntime();
    return { runtime: h.runtime as unknown as CoordinatorRuntime, store: h.modelsStore };
  },
  appliedIds: () => packageProviderIds.loaderOwned(),
  notifyBridges: () => {},
});

let instance: ReturnType<typeof createPackageModelRefresh> | null = null;

/** Server wiring: set the bridge notify (and, in tests, any other dep). */
export function configurePackageModelRefresh(overrides: Partial<PackageModelRefreshDeps>): void {
  instance = createPackageModelRefresh({ ...defaultDeps(), ...overrides });
}

const getInstance = () => {
  instance ??= createPackageModelRefresh(defaultDeps());
  return instance;
};

export function refreshPackageProviders(ids: readonly string[], trigger: PackageRefreshTrigger): Promise<PackageRefreshRun> {
  return getInstance().refreshPackageProviders(ids, trigger);
}

export function maybeSharedPackageRefresh(): void {
  getInstance().maybeSharedPackageRefresh();
}
