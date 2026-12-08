/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Inbound drop reporting P2: reporting adds under 10 % (or under +5 ms) to inbound dispatch versus a no-report
 * baseline. The reporting outcomes stay covered by the blocking cases in `connection-inbound-drop-report.test.ts`.
 *
 * Split from `connection-inbound-drop-report.test.ts`. See change: migrate-budget-assertions (M-ext-01).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connect, MockWebSocket } from "./helpers/connection-drop-report-harness.js";

/**
 * P2 — reporting sits on the inbound overflow path. 10 000 messages
 * overflowing the queue must stay within 10 % of a no-report baseline.
 * See change: fix-spawn-correlation-ttl-coupling (test-plan P2).
 */
describe("inbound drop reporting — hot-path overhead", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Flood `n` messages past a 1-deep queue, returning elapsed ms. */
  function flood(n: number, getSessionId: () => string | undefined): number {
    const { cm, ws } = connect({
      maxInboundQueue: 1,
      getSessionId,
      onMessage: async () => new Promise<void>(() => {}), // park forever
    });
    ws.simulateMessage({ type: "park" });
    ws.simulateMessage({ type: "send_prompt", id: "fill" });
    const started = performance.now();
    for (let i = 0; i < n; i++) ws.simulateMessage({ type: "send_prompt", id: i });
    const elapsed = performance.now() - started;
    cm.disconnect();
    return elapsed;
  }

  it("adds under 10 % to inbound dispatch versus a no-report baseline", () => {
    // Warm both paths so the first-run JIT cost lands outside the measurement.
    flood(2_000, () => undefined);
    flood(2_000, () => "S_self");

    // Median-of-interleaved-rounds with paired per-round ratios. A single
    // sequential A/B pair is decided by whichever sample catches a scheduler
    // preemption: CI runners failed this assertion 3/4 runs (PR #586) and on
    // develop (run 33371420416) with the code content-invariant — the
    // estimator, not the overhead, was the defect. Each round measures one
    // baseline and one with-report flood back-to-back so both share the same
    // load window; the median of the per-round ratios then cancels any
    // window-level slowdown entirely (sustained throttling shifts baseline
    // and with-report alike) and survives up to 3 corrupted rounds at K=7.
    // See change: fix-connection-inbound-drop-flake.
    const K = 7;
    const baselines: number[] = [];
    const withReports: number[] = [];
    const ratios: number[] = [];
    for (let round = 0; round < K; round++) {
      const baseline = flood(10_000, () => undefined);
      const withReport = flood(10_000, () => "S_self");
      baselines.push(baseline);
      withReports.push(withReport);
      ratios.push(withReport / baseline);
    }
    // Noise-robust estimator. A scheduler preemption or GC pause can only
    // INFLATE a round's elapsed time, never deflate it, so the MINIMUM of each
    // arm is the least-contended sample and their ratio is the robust estimate
    // of the true overhead. The median-of-ratios this replaces still failed when
    // the majority of rounds caught load (measured medianRatio=1.729 at load
    // ~76): pairing cancels a UNIFORM slowdown, not a bursty one. A real
    // regression inflates every round, so the minimum still fires.
    const cleanBaseline = Math.min(...baselines);
    const cleanWithReport = Math.min(...withReports);
    const cleanRatio = cleanWithReport / cleanBaseline;
    const cleanOverhead = cleanWithReport - cleanBaseline;

    // The per-window bound caps reporting at 10 sends; the rest is one clock
    // read and a counter bump. Budget unchanged from the single-sample era:
    // under 10 % relative overhead, or under +5 ms absolute (protects the
    // assertion at tiny baselines where ratios are noisy).
    const budgetOk = cleanRatio < 1.1 || cleanOverhead < 5;
    expect(
      budgetOk,
      `minRatio=${cleanRatio.toFixed(3)} minOverhead=${cleanOverhead.toFixed(2)}ms ` +
        `medianRatio=${median(ratios).toFixed(3)}`,
    ).toBe(true);
  });
});

/** Middle element of a sorted numeric copy — the robust central estimator. */
function median(samples: number[]): number {
  const sorted = [...samples].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}
