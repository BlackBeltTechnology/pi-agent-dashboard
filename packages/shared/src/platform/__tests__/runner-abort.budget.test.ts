/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `runAsync` abort latency: a real child is aborted and the run settles within 500 ms. Moved whole from
 * `runner-abort.test.ts` (the non-ok outcome stays asserted there by X4).
 *
 * See change: migrate-budget-assertions (B-shared-26).
 */
import { describe, expect, it } from "vitest";
import { type Recipe, runAsync } from "../runner.js";

function nodeRecipe(script: string): Recipe<void, string> {
  return { argv: () => [process.execPath, "-e", script], parse: (s) => s, timeout: 30_000 };
}

describe("runAsync — AbortSignal latency", () => {
  it("settles within 500 ms of the abort", async () => {
    const ac = new AbortController();
    const pending = runAsync(nodeRecipe("setTimeout(()=>{},30000)"), undefined, { signal: ac.signal });
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    ac.abort();
    const r = await pending;
    expect(Date.now() - t0).toBeLessThan(500);
    expect(r.ok).toBe(false);
  });
});
