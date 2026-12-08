/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Sudo-askpass cache hit latency (#S47): 1 000 hits over the unix socket, p95 <= 100 ms (spec
 * sudo-credential-prompt: "p95 at most ... 100 ms ... from a fresh cache"), never a modal. The no-modal outcome
 * of a cache hit stays covered by the blocking `hit()` cases in `sudo-askpass-cache.test.ts`.
 *
 * Split from `sudo-askpass-cache.test.ts`. See change: migrate-budget-assertions (B-ext-15).
 */
import { describe, expect, it } from "vitest";
import { entry, h, setupCacheHarness } from "./helpers/sudo-askpass-cache-fixtures.js";

setupCacheHarness();

describe("cache hit latency (#S47)", () => {
  it("1 000 hits over the unix socket: p95 <= 100 ms, never a modal", async () => {
    await entry(111, "pw");
    const times: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const t0 = performance.now();
      const reply = await h.ask("[sudo] password: ", 10_000 + i);
      times.push(performance.now() - t0);
      expect(reply.ok).toBe(true);
    }
    times.sort((a, b) => a - b);
    expect(times[Math.floor(times.length * 0.95)]).toBeLessThanOrEqual(100);
    expect(h.requests()).toHaveLength(1);
  });
});
