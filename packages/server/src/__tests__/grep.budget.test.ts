/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — a catastrophic regex times out inside 1.5 s without stalling the main thread (gap < 200 ms).
 * Timed copy of the case in `grep.test.ts`, which keeps the `GrepTimeoutError` outcome without probe or bound.
 * See change: migrate-budget-assertions.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { runGrep } from "../lib/grep.js";

const cleanup: string[] = [];
afterAll(() => {
  for (const r of cleanup) rmSync(r, { recursive: true, force: true });
});

function makeTree(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "grep-"));
  cleanup.push(root);
  for (const [f, content] of Object.entries(files)) {
    const full = join(root, f);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content);
  }
  return root;
}

/** 10 ms main-thread probe: the largest gap between ticks while a scan runs. */
function startTickProbe() {
  let last = performance.now();
  let max = 0;
  const id = setInterval(() => {
    const now = performance.now();
    max = Math.max(max, now - last);
    last = now;
  }, 10);
  return {
    stop(): number {
      clearInterval(id);
      return max;
    },
  };
}

// 40 `a` then `!` makes `(a+)+$` backtrack exponentially (V8 irregexp).
const PATHOLOGICAL_LINE = `${"a".repeat(40)}!\n`;
const PATHOLOGICAL_QUERY = "(a+)+$";

describe("runGrep JS fallback — scan runs off the main thread, bounded by a timeout (latency)", () => {
  it("#P1: a catastrophic regex times out without stalling the main thread", async () => {
    const root = makeTree({ "a.txt": PATHOLOGICAL_LINE });
    const probe = startTickProbe();
    const t0 = Date.now();
    await expect(
      runGrep(root, PATHOLOGICAL_QUERY, { regex: true, rgPath: null, scanTimeoutMs: 500 }),
    ).rejects.toMatchObject({ name: "GrepTimeoutError" });
    const elapsed = Date.now() - t0;
    const gap = probe.stop();
    expect(elapsed).toBeLessThan(1500);
    expect(gap).toBeLessThan(200);
  });
});
