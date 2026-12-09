/**
 * Stats store: poll every 5 s while `resolver.running`, stop within 5 s after it clears
 * (test-plan #F6). Exemplar: kb-api.test.ts (fetch stub, no DOM).
 * See change: redesign-kb-folder-page-and-stale-resolver (design D8).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbStats } from "../../shared/kb-plugin-types.js";
import { getKbStatsStore, RESOLVER_POLL_MS, resetKbStatsStores } from "../kb-stats-store.js";

function stats(over: Partial<KbStats> = {}): KbStats {
  return { files: 1, chunks: 5, indexed: true, staleCount: 3, indexing: false, jobStatus: "idle", ...over };
}
const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

let body: KbStats;
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  resetKbStatsStores();
  fetchMock = vi.fn(async () => json(body));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  resetKbStatsStores();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("resolver polling (F6)", () => {
  it("polls once per 5 s while running, and stops within 5 s after running:false", async () => {
    expect(RESOLVER_POLL_MS).toBe(5000);
    body = stats({ resolver: { running: true } });
    const store = getKbStatsStore("/repo");
    const unsub = store.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0); // microtask → initial fetch
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(4999);
    expect(fetchMock).toHaveBeenCalledTimes(1); // no 1 s indexing cadence for a resolver
    await vi.advanceTimersByTimeAsync(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(fetchMock).toHaveBeenCalledTimes(4);

    body = stats({ staleCount: 0 }); // resolver gone
    await vi.advanceTimersByTimeAsync(RESOLVER_POLL_MS);
    expect(fetchMock).toHaveBeenCalledTimes(5);
    expect(store.getSnapshot().stats?.resolver).toBeUndefined();
    await vi.advanceTimersByTimeAsync(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(5); // stopped
    unsub();
  });

  it("indexing keeps the 1 s cadence and a running resolver does not poll without it", async () => {
    body = stats({ indexing: true, jobStatus: "running" });
    const store = getKbStatsStore("/repo");
    const unsub = store.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3000);
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(3);
    unsub();
    resetKbStatsStores();
    fetchMock.mockClear();

    body = stats();
    const idle = getKbStatsStore("/repo-idle");
    const unsubIdle = idle.subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    unsubIdle();
  });
});
