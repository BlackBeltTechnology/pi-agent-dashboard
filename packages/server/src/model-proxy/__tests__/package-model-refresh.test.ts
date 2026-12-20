/**
 * Package refresh coordinator (D2, D4, D5).
 * See change: refresh-session-models-on-provider-change.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { type CoordinatorRuntime, createPackageModelRefresh, type PackageModelRefreshDeps } from "../package-model-refresh.js";
import type { ModelsStoreEntry } from "../shared-models-store.js";

const entry = (ids: string[], checkedAt: number): ModelsStoreEntry => ({
  models: ids.map((id) => ({ id })) as never[],
  checkedAt,
});

function memStore(init: Record<string, ModelsStoreEntry> = {}) {
  const data = new Map(Object.entries(init));
  return { data, read: async (id: string) => data.get(id) };
}

function make(runtime: CoordinatorRuntime, store = memStore(), extra: Partial<PackageModelRefreshDeps> = {}) {
  const notifyBridges = vi.fn();
  const log = vi.fn();
  const c = createPackageModelRefresh({
    getRuntime: async () => ({ runtime, store }),
    appliedIds: () => ["keyconnect"],
    notifyBridges,
    log,
    ...extra,
  });
  return { ...c, notifyBridges, log, store };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

afterEach(() => vi.useRealTimers());

describe("maybeSharedPackageRefresh", () => {
  it("#E7 throttles to one run per 5 minutes, measured from the start", async () => {
    let t = 0;
    const store = memStore();
    let n = 0;
    const refresh = vi.fn(async () => {
      store.data.set("keyconnect", entry(["a"], ++n));
      return { errors: new Map() };
    });
    const c = make({ refresh }, store, { now: () => t });
    for (const at of [0, 4 * 60_000 + 59_000, 5 * 60_000, 5 * 60_000 + 1_000]) {
      t = at;
      c.maybeSharedPackageRefresh();
      await flush();
    }
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("#E8 an in-flight run absorbs further calls", async () => {
    let t = 0;
    const refresh = vi.fn(() => new Promise<never>(() => {}));
    const c = make({ refresh }, memStore(), { now: () => t, throttleMs: 0 });
    c.maybeSharedPackageRefresh();
    await flush();
    t = 1_000;
    c.maybeSharedPackageRefresh();
    c.maybeSharedPackageRefresh();
    c.maybeSharedPackageRefresh();
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("#E9 only checkedAt moved: changed=false, no notify", async () => {
    const store = memStore({ keyconnect: entry(["a", "b"], 1) });
    const refresh = vi.fn(async () => {
      store.data.set("keyconnect", entry(["a", "b"], 2));
      return { errors: new Map() };
    });
    const c = make({ refresh }, store);
    expect((await c.refreshPackageProviders(["keyconnect"], "request_models")).changed).toBe(false);
    c.maybeSharedPackageRefresh();
    await flush();
    expect(c.notifyBridges).not.toHaveBeenCalled();
  });

  it("#E10 a model added: changed=true, notify once", async () => {
    const store = memStore({ keyconnect: entry(["a", "b"], 1) });
    const refresh = vi.fn(async () => {
      store.data.set("keyconnect", entry(["a", "b", "c"], 2));
      return { errors: new Map() };
    });
    const c = make({ refresh }, store);
    c.maybeSharedPackageRefresh();
    await flush();
    expect(c.notifyBridges).toHaveBeenCalledTimes(1);
  });

  it("#P1 returns synchronously (no promise to await) even when the refresh never settles", async () => {
    const refresh = vi.fn(() => new Promise<never>(() => {}));
    const c = make({ refresh });
    const ret: unknown = c.maybeSharedPackageRefresh();
    expect(ret).toBeUndefined();
    await flush();
    expect(refresh).toHaveBeenCalledTimes(1); // started, still pending: the caller never waited on it
  });
});

describe("refreshPackageProviders", () => {
  it("#E11 a cancelled (clean, unpersisted) call is retried at most twice", async () => {
    const store = memStore();
    let calls = 0;
    const refresh = vi.fn(async () => {
      if (++calls === 3) store.data.set("keyconnect", entry(["a"], 9));
      return { errors: new Map() };
    });
    const c = make({ refresh }, store);
    const res = await c.refreshPackageProviders(["keyconnect"], "signin");
    expect(refresh).toHaveBeenCalledTimes(3);
    expect(res.retried).toEqual(["keyconnect"]);
    expect(res.changed).toBe(true);

    calls = 100; // never writes again
    refresh.mockClear();
    await c.refreshPackageProviders(["keyconnect"], "signin");
    expect(refresh).toHaveBeenCalledTimes(3); // never a 4th
  });

  it("#X1 a slow provider times out alone at 30 s, no retry", async () => {
    vi.useFakeTimers();
    const store = memStore();
    const refresh = vi.fn(async (o: { providers: readonly string[]; signal?: AbortSignal }) => {
      const id = o.providers[0];
      if (id === "fast") {
        store.data.set("fast", entry(["f"], 1));
        return { errors: new Map() };
      }
      await new Promise((_r, reject) => o.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      return { errors: new Map() };
    });
    const c = make({ refresh }, store);
    const p = c.refreshPackageProviders(["slow", "fast"], "refresh");
    await vi.advanceTimersByTimeAsync(0);
    expect(store.data.get("fast")).toBeDefined();
    await vi.advanceTimersByTimeAsync(29_999);
    let settled = false;
    void p.then(() => { settled = true; }).catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    const res = await p;
    expect(res.errors.get("slow")).toMatch(/timed out after 30000ms/);
    expect(res.errors.has("fast")).toBe(false);
    expect(refresh.mock.calls.filter((a) => a[0].providers[0] === "slow")).toHaveLength(1);
  });

  it("#X5 one redacted log line per run", async () => {
    const refresh = vi.fn(async () => ({
      errors: new Map([["keyconnect", new Error("401 for key sk-secret1234567890abcdef")]]),
    }));
    const c = make({ refresh });
    await c.refreshPackageProviders(["keyconnect"], "credential");
    expect(c.log).toHaveBeenCalledTimes(1);
    const line = String(c.log.mock.calls[0][0]);
    expect(line).toMatch(
      /^\[package-model-refresh\] trigger=credential ids=\[keyconnect\] ms=\d+ changed=false retried=\[\] errors=\[keyconnect: .+\]$/,
    );
    expect(line).not.toContain("sk-secret");
  });
});
