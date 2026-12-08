/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Hint scan is linear in the file size (task 7.32 #E18): a 900 KB file of unterminated hint starts, and 20 000
 * boxes, resolve in < 5 s. The case asserts nothing but the bound; hint grammar and resolution stay covered by
 * the blocking `hints.test.ts`.
 *
 * Split from `hints.test.ts`. See change: migrate-budget-assertions (B-teams-20).
 */
import { describe, expect, it } from "vitest";
import { resolveHints, scanHints } from "../hints.js";
import { boxesOf, lines } from "./helpers/hints-fixtures.js";

describe("hint grammar (7.32 #E18)", () => {
  it("the scan is linear in the file size (a 900 KB file of unterminated hint starts, and 20000 boxes)", () => {
    const start = Date.now();
    scanHints(`- [ ] 1.1 x ${"<!-- after: ".repeat(80_000)}\n`);
    const many = lines("## 1. A", ...Array.from({ length: 20_000 }, (_, i) => `- [ ] ${i + 1} box <!-- after: ${i} -->`));
    resolveHints(scanHints(many), boxesOf(many));
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
