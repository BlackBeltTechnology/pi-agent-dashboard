/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P4 — slugifyBranch linear-time budget on a 100 000-dash run. The blocking copy in
 * `git-worktree-helpers.test.ts` keeps the output and the oracle equality without the clock bound.
 *
 * Split from `git-worktree-helpers.test.ts`. See change: migrate-budget-assertions (B-shared-08).
 */
import { describe, expect, it } from "vitest";
import { slugifyBranch } from "../git-worktree-helpers.js";
import { oldSlugify } from "./helpers/old-slugify.js";

describe("slugifyBranch linear-time budget", () => {
  it("P4: a 100 000-dash run stays under 100 ms", () => {
    const input = `a${"-".repeat(100_000)}a`;
    const t0 = performance.now();
    const out = slugifyBranch(input);
    expect(performance.now() - t0).toBeLessThan(100);
    // Interior dashes are not collapsed; only the 64-char cap applies. (The oracle is quadratic on this input, so the value is spelled out.)
    expect(out).toBe(`a${"-".repeat(63)}`);
    expect(oldSlugify(`a${"-".repeat(2_000)}a`)).toBe(slugifyBranch(`a${"-".repeat(2_000)}a`));
  });
});
