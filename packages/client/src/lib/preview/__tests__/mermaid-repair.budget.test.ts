/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `repairMermaid` bounded in time (mermaid-rule-repair spec, "under 100 ms"): a near-limit 50 000-char flowchart
 * (P1) and a pathological 50 000-char line (P2). Repair behaviour stays covered by the blocking cases in
 * `mermaid-repair.test.ts`.
 *
 * Moved from `mermaid-repair.test.ts` (node-listed source, so this file is node-listed too).
 * See change: migrate-budget-assertions (B-client-12, B-client-13; add-mermaid-auto-repair P1, P2).
 */
import { describe, expect, it } from "vitest";
import { repairMermaid } from "../mermaid-repair.js";

function medianMs(fn: () => void): number {
  fn(); // warm-up
  const times: number[] = [];
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    fn();
    times.push(performance.now() - t0);
  }
  times.sort((a, b) => a - b);
  return times[2];
}

describe("repairMermaid — bounded in time", () => {
  it("near-limit 50 000-char flowchart repairs in < 100 ms (P1)", () => {
    let src = "flowchart TD\n";
    while (src.length < 50_000) src += "A[x (y)] -->|z| B\n";
    src = src.slice(0, 50_000);
    expect(medianMs(() => repairMermaid(src))).toBeLessThan(100);
  });

  it("pathological 50 000-char line repairs in < 100 ms (P2)", () => {
    const unit = '[(|"';
    const src = `graph TD\n${unit.repeat(12_500)}`;
    expect(medianMs(() => repairMermaid(src))).toBeLessThan(100);
  });
});
