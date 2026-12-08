/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed eviction cases of `ConnectionManager.bufferMessage` (test-plan #P1, #P2): 10 000 evictions inside a
 * generous bound, and capacity-independent (O(1) amortised) eviction cost. The blocking copy of #P1 in
 * `connection-dropped-frames.test.ts` keeps the no-reparse and drop-count asserts without the clock bound.
 *
 * Split from `connection-dropped-frames.test.ts`. See change: migrate-budget-assertions (B-ext-01, B-ext-02).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cms, MockWebSocket, mk } from "./helpers/connection-fakes.js";

describe("ConnectionManager dropped-frame instrumentation — time bounds", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    for (const cm of cms.splice(0)) cm.disconnect();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // test-plan #P1 — generous CI bound (contended runners)
  it("evicts 10 000 frames without re-parsing and well inside the time bound", () => {
    const { cm } = mk(); // default maxBufferSize 10 000
    const frames = Array.from({ length: 20_000 }, (_, n) => ({ type: "event_forward", sessionId: "s1", n }));
    const parse = vi.spyOn(JSON, "parse");
    const t0 = performance.now();
    for (const f of frames) cm.send(f);
    const elapsed = performance.now() - t0;
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
    expect(cm.getDroppedBufferedCount()).toBe(10_000);
    expect(elapsed).toBeLessThan(1_000);
  });

  // test-plan #P2 — capacity-scaling ratio: the SAME number of overflow evictions against a 20× larger
  // queue. Eviction that moves the retained entries (O(queue length)) scales ~20×; O(1) stays ~1×.
  // Median of 3 after a warm-up; the bound is generous for contended CI.
  it("evicts in O(1) amortised: the same overflow work against a 20x larger queue stays near-constant", () => {
    const frames = Array.from({ length: 60_000 }, (_, n) => ({ type: "event_forward", n }));
    const run = (maxBufferSize: number) => {
      const { cm } = mk({ maxBufferSize });
      for (let i = 0; i < maxBufferSize; i++) cm.send(frames[i]); // fill (not timed)
      const t0 = performance.now();
      for (let i = maxBufferSize; i < maxBufferSize + 30_000; i++) cm.send(frames[i % frames.length]); // 30k evictions
      return performance.now() - t0;
    };
    const median = (cap: number) => [run(cap), run(cap), run(cap)].sort((a, b) => a - b)[1];
    run(1_000); // warm-up (JIT)
    const ratio = median(20_000) / Math.max(median(1_000), 0.05);
    expect(ratio).toBeLessThan(8);
  });
});
