/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * test-plan #P1 — the bridge builds a ~2 MB run behind 20 000 unrelated entries in ≤ 50 ms (median of 5). Moved from
 * `run-snapshot-reporter.test.ts`, which keeps the snapshot-size outcome without the bound.
 * See change: fix-flow-reattach-per-run-state (D3, D4); migrate-budget-assertions.
 */
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { REAL3_RUNS, runRecords, sessionEntries } from "../../__tests__/real3-fixture.js";
import { SNAPSHOT_BUDGET_BYTES } from "../../flow-state-serialize.js";
import { buildRunSnapshot } from "../run-snapshot-reporter.js";

describe("Bridge snapshot build cost (P1)", () => {
  it("builds a ~2 MB run behind 20 000 unrelated entries in ≤ 50 ms (median of 5)", () => {
    const unrelated = Array.from({ length: 20_000 }, (_, i) => ({ type: "message", id: `m${i}`, message: { role: "user", content: "x" } }));
    const run = runRecords({ ...REAL3_RUNS[2], outputBytes: 4_800 });
    const entries = [...unrelated, ...sessionEntries(run)];
    expect(JSON.stringify(entries).length).toBeGreaterThan(1_900_000);
    const once = () => buildRunSnapshot(entries, "d585f5b9");
    const warm = once();
    expect(JSON.stringify(warm).length).toBeLessThanOrEqual(SNAPSHOT_BUDGET_BYTES);
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      once();
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[2]).toBeLessThanOrEqual(50);
  });
});
