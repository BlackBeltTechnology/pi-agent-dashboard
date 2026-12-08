/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Credential guard T.95: per-call cost with both agent dirs set (p95 < 1 ms, best of several batches).
 *
 * Split from `credential-guard.test.ts`. See change: migrate-budget-assertions (B-ext-04, harden-agent-tool-guards T.95).
 */
import nodePath from "node:path";
import { describe, expect, it } from "vitest";
import { home, make, setupHome } from "./helpers/credential-guard-harness.js";

setupHome();

describe("T.95 per-call cost with both agent dirs set", () => {
  it("1000 read calls: p95 < 1 ms (best of several batches, so a loaded CI host does not flake a real budget)", () => {
    const { call } = make({ PI_CODING_AGENT_DIR: "/srv/pi-agent" });
    const target = nodePath.join(home, "work", "a.ts");
    for (let i = 0; i < 100; i++) call("read", { path: target }); // warm-up (JIT, fs caches)
    const batch = (): number => {
      const t: number[] = [];
      for (let i = 0; i < 1000; i++) {
        const s = performance.now();
        call("read", { path: target });
        t.push(performance.now() - s);
      }
      t.sort((a, b) => a - b);
      return t[Math.floor(t.length * 0.95)];
    };
    expect(Math.min(...Array.from({ length: 6 }, batch))).toBeLessThan(1);
  });
});
