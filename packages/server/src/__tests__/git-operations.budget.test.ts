/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * SP4 — `redactGitText` is linear-time on pathological 100 KB / 1 MB inputs (p99 of 200 CPU-time samples < 10 ms,
 * 1 MB median <= 40x the 100 KB median). Moved from `git-operations.test.ts`; the redaction outputs are asserted by
 * the sibling blocking cases.
 * See change: migrate-budget-assertions.
 */
import { describe, expect, it } from "vitest";
import { redactGitText } from "../git-worktree/redact-git-text.js";

describe("redactGitText — complexity", () => {
  const ctx = { root: "/home/u/proj", home: "/home/u" };

  it("SP4: linear-time on pathological 100 KB / 1 MB inputs", () => {
    const mk = (bytes: number, unit: string) => unit.repeat(Math.ceil(bytes / unit.length)).slice(0, bytes);
    const units = ["https://", "/a", "Bearer ", "https://u:p@h/x /home/u/proj/a.ts Bearer abc sk-aaaaaaaaaaaaaaaaaaaaaaaa "];
    // CPU time (user+system), not wall time: a loaded CI host can deschedule the process for tens
    // of ms, which says nothing about the algorithm's cost.
    const cpuMs = () => {
      const u = process.cpuUsage();
      return (u.user + u.system) / 1000;
    };
    const run = (input: string, times: number) => {
      const t: number[] = [];
      for (let i = 0; i < times; i++) {
        const s = cpuMs();
        redactGitText(input, ctx);
        t.push(cpuMs() - s);
      }
      return t.sort((a, b) => a - b);
    };
    for (const unit of units) {
      run(mk(100_000, unit), 5); // warm-up
      const small = run(mk(100_000, unit), 200);
      expect(small[Math.floor(small.length * 0.99) - 1]).toBeLessThan(10);
      const big = run(mk(1_000_000, unit), 20);
      const med = (a: number[]) => a[Math.floor(a.length / 2)];
      // 10× the input. Linear plus GC on 1 MB strings measured ~22× on a loaded CI runner
      // (release ci-checks, v0.11.0); quadratic would be ~100×. 40× keeps the quadratic catch.
      expect(med(big)).toBeLessThanOrEqual(40 * Math.max(med(small), 0.05));
    }
  });
});
