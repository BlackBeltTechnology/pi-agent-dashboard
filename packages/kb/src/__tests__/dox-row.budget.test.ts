/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * DOX row parsers: linear-time bounds on a long whitespace run (100 ms each). The functional results
 * stay covered by the blocking cases in `dox-row.test.ts`.
 * See change: fix-codeql-small-findings (test-plan #P1 #P2); migrate-budget-assertions (B-kb-02..05).
 */
import { describe, expect, it } from "vitest";
import { parseRows, replaceRowPurpose } from "../dox-triage.js";
import { parseFileIndex } from "../migrate-file-index.js";
import { parseAuthoredBatch } from "../migrate-runner.js";

describe("dox-row: linear time on a long whitespace run", () => {
  const BUDGET_MS = 100;
  const time = (fn: () => void) => {
    const t0 = performance.now();
    fn();
    return performance.now() - t0;
  };

  it("P1: strict parsers stay under 100 ms", () => {
    const line = `| \`a\` |${" ".repeat(100_000)}x`;
    expect(time(() => expect(parseRows(line)).toEqual([]))).toBeLessThan(BUDGET_MS);
    expect(time(() => expect(replaceRowPurpose(line, "a", "NEW")).toBe(line))).toBeLessThan(BUDGET_MS);
    expect(time(() => expect(parseFileIndex(line).size).toBe(0))).toBeLessThan(BUDGET_MS);
  });

  it("P2: authored batch (loose) stays under 100 ms", () => {
    const tail = `x${" ".repeat(100_000)}y`;
    const line = `| \`a\` | ${tail}`;
    let result = new Map<string, string>();
    expect(time(() => { result = parseAuthoredBatch(line); })).toBeLessThan(BUDGET_MS);
    expect([...result.entries()]).toEqual([["a", tail]]);
  });
});
