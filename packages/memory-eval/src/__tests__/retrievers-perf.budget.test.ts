/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed copy of `retrievers-perf.test.ts` P1: each BM25 query on 45k messages completes in under 500 ms
 * (openspec/specs/memory-eval/spec.md), including the widening path. The row/underFill outcomes stay in the
 * blocking case. See change: migrate-budget-assertions (B-memeval-01, B-memeval-02).
 */
import { describe, expect, it } from "vitest";
import { Q1_AS_OF, q2AsOf, runQuery, seedHermesPerfDb } from "./helpers/hermes-perf-seed.js";

describe("retrievers perf (budgets)", () => {
  it("P1: BM25 variant stays under 500 ms on 45k messages, including the widening path", () => {
    const db = seedHermesPerfDb();

    const timed = (asOf: string) => {
      const t0 = performance.now();
      const r = runQuery(db, asOf);
      return { ms: performance.now() - t0, ...r };
    };

    const q1 = timed(Q1_AS_OF);
    expect(q1.rows).toHaveLength(10);
    expect(q1.underFill).toBe(false);
    expect(q1.ms).toBeLessThan(500);

    // Only the 8 old rows are eligible; the top 5,000 FTS rows are all future, so it widens.
    const q2 = timed(q2AsOf());
    expect(q2.rows.length).toBe(8);
    expect(q2.rows.every((r) => Number(r.id.slice(1)) < 8)).toBe(true);
    expect(q2.underFill).toBe(true);
    expect(q2.ms).toBeLessThan(500);
  });
});
