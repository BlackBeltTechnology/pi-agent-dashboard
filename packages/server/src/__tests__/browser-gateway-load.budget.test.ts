/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P4 retained-memory delta < 5 MB (never-draining socket) and P1 status-reconcile flush median < 1 ms.
 * Moved from `browser-gateway-load.test.ts`; the functional load scenarios and the P4 ceiling/terminate
 * assertions stay in the blocking file.
 * See change: migrate-budget-assertions.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createBrowserGateway } from "../pairing/browser-gateway.js";
import { createMemoryEventStore } from "../persistence/memory-event-store.js";
import { createDrainingWs } from "./helpers/draining-ws.js";
import { makeStubPiGateway, seedSessions } from "./helpers/load-fixtures.js";
import { asWs, attachCapturedWs, buildDebtGateway } from "./helpers/status-debt-fixtures.js";

// ─────────────────────────────────────────────────────────────────────────
// P4 — memory bound on a never-draining socket (D2).
// See change: fix-connect-snapshot-frame-loss.
//
// 10,000 state frames across 50 keys (1 KB each) against a 20 KB ceiling:
// the pending map must never retain more than the ceiling, the socket is
// terminated exactly once, and the transient serialized strings must not
// accumulate (retained heap + off-heap delta < 5 MB after a forced GC).
// Retained memory, not RSS: RSS also counts V8 heap reservation and allocator
// page caching, which grow differently per Node line (heapTotal +9 MB on Node
// 26 vs +4.5 MB on 24 for the same run) and per load, while heapUsed falls.
// See change: raise-node-floor-to-26.
// ─────────────────────────────────────────────────────────────────────────
describe("browser-gateway load — P4 (pending-state memory bound under stall)", () => {
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: moved verbatim from the blocking file; a flat measurement loop
  it("never-draining socket: retained bytes ≤ ceiling, terminated exactly once, retained memory delta < 5 MB", async () => {
    const MAX = 20 * 1024;
    const KEYS = 50;
    const FRAMES = 10_000;
    const manager = seedSessions({ focusedCwd: "/repo/p4", idleCwds: [] }).manager;
    const gateway = createBrowserGateway(
      manager,
      createMemoryEventStore(() => false),
      makeStubPiGateway(),
    undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      MAX,
    );
    const ws = createDrainingWs({ drainRateBytesPerMs: 0 }); // never drains
    gateway.wss.emit("connection", ws, {});
    ws.drainFully();

    // 10,000 state sends across 50 distinct cwds, ~1 KB each, via the
    // PRODUCTION state path for recurring frames: pre-serialized payloads on
    // `broadcastOpenSpecUpdate` (the openspec worker's hot path). This keeps
    // the measured RSS about the gateway's retention, not V8's transient
    // churn from re-serializing 10 MB of message objects.
    const serialized = Array.from({ length: KEYS }, (_, k) =>
      JSON.stringify({ initialized: true, changes: [{ name: "c".repeat(960 + k) }] }));
    const retainedNow = (): number => {
      const m = process.memoryUsage();
      return m.heapUsed + m.external + m.arrayBuffers;
    };
    const retainedBefore = retainedNow();
    let peakRetained = 0;
    for (let i = 0; i < FRAMES; i++) {
      gateway.broadcastOpenSpecUpdate(`/k${i % KEYS}`, serialized[i % KEYS]);
      if (i % 500 === 0) {
        const info = gateway.getPendingStateInfo(asWs(ws));
        if (info) peakRetained = Math.max(peakRetained, info.bytes);
        expect(info === undefined || info.bytes <= MAX, `retained ${info?.bytes} ≤ ceiling at frame ${i}`).toBe(true);
      }
      // Yield periodically so V8 can scavenge superseded strings — the
      // metric is RETAINED memory, not a single synchronous turn's churn.
      if (i % 250 === 249) await new Promise<void>((r) => setImmediate(r));
    }

    // The stall was detected: terminated exactly once, map gone.
    expect(ws.terminatedCount()).toBe(1);
    expect(gateway.getPendingStateInfo(asWs(ws))).toBeUndefined();
    expect(gateway.getDroppedFrameStats().stalledSocketsTerminated).toBe(1);
    // Final retained-bytes check (peak sampled mid-run must also hold).
    expect(peakRetained).toBeLessThanOrEqual(MAX);

    // Nothing accumulated: force a major GC when available, then bound the
    // retained (heap + off-heap) memory.
    for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
    try {
      const v8 = await import("node:v8");
      const vm = await import("node:vm");
      v8.setFlagsFromString("--expose_gc");
      vm.runInNewContext("gc()");
    } catch {
      /* no gc — the yields above are the best-effort collect */
    }
    const retainedDelta = retainedNow() - retainedBefore;
    expect(retainedDelta).toBeLessThan(5 * 1024 * 1024);
  });
});

// ── P1: status-reconcile flush cost ─────────────────────────────────────
// The reconcile runs on the browser send path, so a 100-debt flush must stay
// off the event loop's critical budget. ABSOLUTE wall-clock, median of 20 runs
// (median, not mean — one GC pause must not decide the verdict).
// See change: fix-backpressure-status-and-subagent-frames (test-plan #P1).

describe("browser-gateway load — P1 (status-reconcile flush stays off the hot path)", () => {
  const BUDGET_RECONCILE_FLUSH_MS = 1;
  const DEBT_SIZE = 100;
  const RUNS = 20;

  beforeEach(() => {
    // Fake the INTERVAL only. vitest's default `useFakeTimers()` also fakes
    // `performance`, which would make the measurement read back the 250 ms the
    // clock was advanced by instead of the work's real wall time.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it(`flushes ${DEBT_SIZE} owed reconciles in under ${BUDGET_RECONCILE_FLUSH_MS} ms (median of ${RUNS})`, () => {
    const ids = Array.from({ length: DEBT_SIZE }, (_, i) => `s${i}`);
    const samples: number[] = [];

    for (let run = 0; run < RUNS; run++) {
      // Headroom so all 100 reconcile sends fit under the threshold in ONE
      // flush: the fake socket never drains, so each send is cumulative and a
      // small threshold would make the flush break mid-loop by design.
      const HEADROOM = 1_000_000;
      const { gateway, manager } = buildDebtGateway(ids, HEADROOM);
      for (const id of ids) manager.update(id, { status: "streaming", currentTool: "Agent" });
      const client = attachCapturedWs(gateway, HEADROOM);

      // Build the debt: every id shed while saturated.
      client.saturate();
      for (const id of ids) gateway.broadcastSessionUpdated(id, { status: "streaming" });
      expect(gateway.getStatusReconcileInfo(asWs(client.ws))?.owed.length).toBe(DEBT_SIZE);

      // Measure exactly one full flush, socket under threshold. The window is
      // driven through the REAL reconcile timer rather than a test-only hook,
      // so it also carries vitest's fake-timer dispatch overhead — the budget
      // can therefore only be over-reported, never flattered.
      client.drain();
      const t0 = performance.now();
      vi.advanceTimersByTime(250);
      samples.push(performance.now() - t0);

      expect(client.statusFrames().length).toBe(DEBT_SIZE);
    }

    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)];
    expect(median).toBeLessThan(BUDGET_RECONCILE_FLUSH_MS);
  });
});
