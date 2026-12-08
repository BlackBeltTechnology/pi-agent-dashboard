/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * chunkMarkdown link extraction: linear-time bound on pathological unclosed openers.
 * Split from `chunker-links.test.ts` (the result assertion stays blocking there).
 * See change: fix-codeql-small-findings (test-plan #P3); migrate-budget-assertions (B-kb-01).
 */
import { describe, expect, it } from "vitest";
import { chunkMarkdown } from "../chunker.js";

const links = (text: string) => {
  const r = chunkMarkdown({ root: "r", path: "a.md", text });
  return { wikilinks: r.wikilinks, mdLinks: r.mdLinks };
};

describe("chunkMarkdown links: linear time", () => {
  it("P3: unclosed openers stay under 100 ms", () => {
    for (const text of ["[[a".repeat(33_000), "](a".repeat(33_000), `${"](a".repeat(33_000)})`]) {
      const t0 = performance.now();
      const r = links(text);
      expect(performance.now() - t0).toBeLessThan(100);
      expect(r).toEqual({ wikilinks: [], mdLinks: [] });
    }
  });
});
