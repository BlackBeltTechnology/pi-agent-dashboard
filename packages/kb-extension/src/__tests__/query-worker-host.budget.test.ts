/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Query worker host: latency / event-loop-lag bounds that ARE the behaviour (W1 lag while aborting, W5 v2
 * enqueue deadline, W5b enqueue deadline kept after dispatch, W13 abort during start). Each case re-runs the
 * setup of its blocking twin in `query-worker-host.test.ts` and asserts only the bound; the functional
 * outcomes (cancelled / timeout / spawn counts) stay covered there.
 * See change: bound-kb-proximity-search (test-plan #W1, #W5, #W5b, #W13); migrate-budget-assertions (B-kbx-06, 12, 13, 14).
 */
import { describe, expect, it, vi } from "vitest";
import { withEventLoopLag } from "../../../kb/src/__tests__/helpers/event-loop-lag.js";
import { createQueryWorkerHost } from "../query-worker-host.js";
import { inProc, sleep, useQueryWorkerHosts, warm } from "./helpers/query-worker-host-harness.js";

vi.mock("node:worker_threads", async (importOriginal) =>
  (await import("./helpers/query-worker-host-harness.js")).mockWorkerThreads(await importOriginal()));

const { mk } = useQueryWorkerHosts(createQueryWorkerHost);

describe("abort / deadline budgets", () => {
  it("W1: aborting a non-interruptible op never blocks the event loop (lag < 100 ms)", async () => {
    const h = mk();
    await warm(h);
    const ac = new AbortController();
    const { maxDelayMs } = await withEventLoopLag(async () => {
      const p = h.run({ op: "sleepNative", ms: 5000 }, { signal: ac.signal, inProcess: inProc() });
      await sleep(200);
      ac.abort();
      return p;
    });
    expect(maxDelayMs).toBeLessThan(100);
  }, 15_000);

  it("W5: a cap-blocked request's deadline runs from enqueue (< 2000 ms for a 1000 ms timeout)", async () => {
    const h = mk();
    for (let i = 0; i < 3; i++) {
      const ac = new AbortController();
      const p = h.run({ op: "sleepNative", ms: 4000 }, { signal: ac.signal, inProcess: inProc() });
      await sleep(i === 2 ? 0 : 300); // calls 1–2 dispatch; call 3 is cap-blocked
      ac.abort();
      await p;
    }
    const t1 = Date.now();
    await h.run({ op: "search" }, { timeoutMs: 1000, inProcess: inProc() });
    expect(Date.now() - t1).toBeLessThan(2000);
  }, 20_000);

  it("W5b: a cap-blocked request keeps its enqueue deadline after it is finally dispatched (< 1900 ms)", async () => {
    const h = mk();
    for (let i = 0; i < 2; i++) {
      const ac = new AbortController();
      const p = h.run({ op: "sleepNative", ms: 1300 }, { signal: ac.signal, inProcess: inProc() });
      await sleep(300);
      ac.abort();
      await p;
    }
    const t0 = Date.now();
    await h.run({ op: "sleepNative", ms: 3000 }, { timeoutMs: 1500, inProcess: inProc() });
    expect(Date.now() - t0).toBeLessThan(1900); // not restarted at the (later) dispatch
  }, 20_000);
});

describe("start budgets", () => {
  it("W13: abort during start resolves at once (≤ 200 ms), not after the late ready", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const h = mk({ startTimeoutMs: 2000, workerData: { readyDelayMs: 400 } });
    const ac = new AbortController();
    const p = h.run({ op: "search" }, { signal: ac.signal, inProcess: inProc() });
    await sleep(100);
    const t0 = Date.now();
    ac.abort();
    await p;
    expect(Date.now() - t0).toBeLessThanOrEqual(200);
  }, 15_000);
});
