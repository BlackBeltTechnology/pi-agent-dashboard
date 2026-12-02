/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Agent-dir read carve-out T.93 (spec agent-path-confinement: "under 1 ms at p95"): in-root reads with the
 * carve-out evaluated first. The blocking copy in `handler-carveout.test.ts` keeps the two allowed reads.
 *
 * Split from `handler-carveout.test.ts`. See change: migrate-budget-assertions (B-ext-20).
 */
import { describe, expect, it } from "vitest";
import { AGENT, make } from "./helpers/handler-harness.js";

describe("T.93 in-root reads with the carve-out evaluated first", () => {
  it("p95 < 1 ms over 1000 reads (workspace and read-only roots; best of several batches)", async () => {
    const h = make();
    const batch = async (): Promise<number> => {
      const samples: number[] = [];
      for (let i = 0; i < 1000; i++) {
        const path = i % 2 === 0 ? "/w/repo/src/a.ts" : `${AGENT}/skills/x/SKILL.md`;
        const s = performance.now();
        expect(await h.call("read", path)).toBeUndefined();
        samples.push(performance.now() - s);
      }
      samples.sort((a, b) => a - b);
      return samples[Math.floor(samples.length * 0.95)];
    };
    expect(Math.min(await batch(), await batch(), await batch(), await batch(), await batch())).toBeLessThan(1);
  });
});
