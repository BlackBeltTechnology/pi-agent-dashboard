import { describe, expect, it } from "vitest";
import { Q1_AS_OF, q2AsOf, runQuery, seedHermesPerfDb } from "./helpers/hermes-perf-seed.js";

// The timed copy (each query < 500 ms) lives in `retrievers-perf.budget.test.ts`.
// See change: migrate-budget-assertions (B-memeval-01, B-memeval-02).
describe("retrievers perf", () => {
  it("P1: BM25 variant returns the right rows on 45k messages, including the widening path", () => {
    const db = seedHermesPerfDb();

    const q1 = runQuery(db, Q1_AS_OF);
    expect(q1.rows).toHaveLength(10);
    expect(q1.underFill).toBe(false);

    // Only the 8 old rows are eligible; the top 5,000 FTS rows are all future, so it widens.
    const q2 = runQuery(db, q2AsOf());
    expect(q2.rows.length).toBe(8);
    expect(q2.rows.every((r) => Number(r.id.slice(1)) < 8)).toBe(true);
    expect(q2.underFill).toBe(true);
  });
});
