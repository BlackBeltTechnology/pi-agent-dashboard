/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * K1 performance (fix-kb-index-integrity test-plan P1): the median forced pass over 600 files x 8 headings
 * stays <= 2 x the median first index. Split from `index-integrity-graph.test.ts`.
 * See change: migrate-budget-assertions (B-kb-11).
 */
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { bigCorpus, newStore, runIndex } from "./helpers/index-integrity-fixture.js";

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "kb-integ-"));
  dir = join(root, "docs");
  mkdirSync(dir, { recursive: true });
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe("performance (K1)", () => {
  const med = (xs: number[]) => xs.slice().sort((x, y) => x - y)[Math.floor(xs.length / 2)];
  it("P1 median forced pass ≤ 2 × median first index (600 files × 8 headings)", async () => {
    bigCorpus(dir);
    const first: number[] = [];
    const forced: number[] = [];
    for (let r = 0; r < 3; r++) {
      const s = newStore();
      let t = performance.now();
      await runIndex(s, dir);
      first.push(performance.now() - t);
      t = performance.now();
      await runIndex(s, dir, true);
      forced.push(performance.now() - t);
      s.close();
    }
    // Recalibrated 1.5 → 2 by add-kb-semantic-annotation-plane: typed endpoint lookup (`nodes(type,name)` index) removed an
    // O(nodes) scan from every addEdge, making the FIRST index ~10× faster (and the forced pass ~7× faster in absolute
    // terms), so the same forced-pass work is a larger share of a much smaller first-index time.
    expect(med(forced)).toBeLessThanOrEqual(2 * med(first));
  }, 120_000);
});
