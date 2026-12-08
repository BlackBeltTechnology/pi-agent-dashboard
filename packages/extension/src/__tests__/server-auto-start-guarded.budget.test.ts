/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `autoStartServer` P2: lock acquisition is not a startup tax — 100 sequential calls with a reachable dashboard
 * stay within a bound relative to the cost of the awaits the call cannot avoid. The blocking copy in
 * `server-auto-start-guarded.test.ts` keeps the structural half (no lockfile is created).
 *
 * Split from `server-auto-start-guarded.test.ts`. See change: migrate-budget-assertions (B-ext-14).
 */
import { existsSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { autoStartLockPath } from "../autostart-lock.js";
import { autoStartServer } from "../server-auto-start.js";
import { cfg, dir, makeDeps, setupLockDir } from "./helpers/auto-start-deps.js";

setupLockDir();

describe("P2: lock acquisition is not a startup tax", () => {
  it("100 sequential calls with a reachable dashboard never touch the lock", async () => {
    const deps = makeDeps({
      isDashboardRunning: vi.fn().mockResolvedValue({ running: true }),
    });

    const samples: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      await autoStartServer(cfg, deps);
      samples.push(performance.now() - t0);
    }

    // The structural half of the requirement, and the one that actually
    // guarantees the latency: the reachable path short-circuits BEFORE the
    // lock, so no lockfile is ever created.
    expect(existsSync(autoStartLockPath(cfg.port, dir))).toBe(false);

    // The timing half, expressed RELATIVE to this machine. An absolute 5ms p95
    // is a property of the runner, not of the code, and a loaded CI box fails
    // it while the code is correct. Compare against the cost of the awaits the
    // call cannot avoid.
    const baseline: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      await deps.isDashboardRunning(cfg.port);
      baseline.push(performance.now() - t0);
    }
    const p95 = (xs: number[]) => xs.slice().sort((a, b) => a - b)[94]!;
    expect(p95(samples)).toBeLessThan(Math.max(5, p95(baseline) * 20));
  });
});
