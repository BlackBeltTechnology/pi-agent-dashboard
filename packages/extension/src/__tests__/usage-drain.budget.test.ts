/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Bridge usage drain #P1: draining 10,000 entries with the cursor at the end and nothing new costs p95 <= 5 ms
 * over 200 drains. The drain-at-cursor-end outcome stays covered by the blocking "forwards nothing, moves the
 * cursor to the snapshot end" case in `usage-drain.test.ts`.
 *
 * Split from `usage-drain.test.ts`. See change: migrate-budget-assertions (B-ext-18).
 */
import { describe, expect, it } from "vitest";
import { UsageDrain } from "../usage-drain.js";
import { makeSm, usageEntry } from "./helpers/usage-drain-fixtures.js";

describe("#P1 drain budget", () => {
  it("10,000 entries, cursor at end, no new entries: p95 ≤ 5 ms over 200 drains", () => {
    const entries: any[] = [];
    for (let i = 0; i < 10_000; i++) {
      entries.push(i % 50 === 0 ? usageEntry(`e${i}`) : { type: "message", id: `e${i}`, message: { role: "user", content: "x" } });
    }
    const sm = makeSm("A", entries);
    const d = new UsageDrain();
    d.baseline(sm);
    const samples: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      const out = d.drain(sm);
      samples.push(performance.now() - t0);
      expect(out).toHaveLength(0);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)];
    expect(p95).toBeLessThanOrEqual(5);
  });
});
