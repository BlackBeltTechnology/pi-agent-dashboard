/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan #P2 — p95 relay latency (bridge frame in → browser socket) < 50 ms over 1000 deltas.
 * Moved from `btw-gate-senders.test.ts`; the delivery/ordering/accumulation outcome stays blocking there.
 * Harness shared via `helpers/btw-gate-harness.ts`.
 * See change: migrate-budget-assertions.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createBtwGateHarness, running, tick } from "./helpers/btw-gate-harness.js";

const h = createBtwGateHarness();

beforeAll(async () => {
  await h.start();
});

afterAll(async () => {
  await h.stop();
});

afterEach(() => {
  vi.restoreAllMocks();
  h.closeSockets();
});

describe("btw gate — relay latency budget", () => {
  it("P2: p95 relay latency (bridge frame in → browser socket) < 50 ms over 1000 deltas", async () => {
    const bridge = await h.connectBridge("p2", { capabilities: { btw: 1 } });
    const browser = await h.connectBrowser();
    await h.subscribe(browser, "p2");
    bridge.send({ type: "btw_state", sessionId: "p2", state: { ...running("T", "", 0) } });
    await vi.waitFor(() => expect(browser.btw()).toHaveLength(1));

    const sentAt = new Map<number, number>();
    const latencies: number[] = [];
    browser.ws.on("message", (raw) => {
      const now = performance.now();
      let m: any;
      try { m = JSON.parse(String(raw)); } catch { return; }
      if (m.type === "btw_delta") {
        const t0 = sentAt.get(m.seq);
        if (t0 !== undefined) latencies.push(now - t0);
      }
    });

    const N = 1000;
    for (let seq = 1; seq <= N; seq++) {
      sentAt.set(seq, performance.now());
      bridge.send({ type: "btw_delta", sessionId: "p2", threadId: "th", turnId: "T", seq, delta: "x" });
      if (seq % 5 === 0) await tick(1); // streamed pace, not one synchronous burst
    }
    await vi.waitFor(() => expect(latencies.length).toBe(N), { timeout: 10_000 });
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(N * 0.95) - 1]!;
    expect(p95).toBeLessThan(50);
    expect(h.server.browserGateway.btwRelay.getState("p2")?.inFlight?.partial).toBe("x".repeat(N));
  }, 30_000);
});
