/**
 * Budget lane: `baselineGrowth` over a 400-entry baseline with 50 changed entries stays fast
 * (test-plan #P1). Named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every blocking
 * run; the nightly `budget` job sets RUN_BUDGET_TESTS=1. No env gate.
 *
 * Moved whole from `codeql-local.test.mjs` (B-scripts-08): the reported-lines content is covered by
 * blocking #E22 there.
 *
 * See change: migrate-budget-assertions.
 */
import { describe, expect, it } from "vitest";
import { baselineGrowth } from "../codeql-local.mjs";
import { baselineOf, entry } from "./fixtures/codeql-harness.mjs";

const PI = "js/path-injection";

describe("baselineGrowth budget (#P1)", () => {
  it("#P1 400 entries, 50 changed: pure comparison is fast", () => {
    const mk = (n) => Array.from({ length: n }, (_, i) => entry(PI, `f${i}.ts`, `${i.toString(16)}:1`, 2, "false-positive: x"));
    const ref = baselineOf(mk(400));
    const work = baselineOf(mk(400).map((e, i) => (i < 50 ? { ...e, count: 1 } : e)));
    const t = performance.now();
    const r = baselineGrowth(ref, work);
    expect(performance.now() - t).toBeLessThan(2000);
    expect(r.lines).toHaveLength(50);
  });
});
