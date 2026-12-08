/**
 * Budget lane: an up dashboard is reported by the bootstrap script (plain and `--check`) within 5 s
 * (test-plan P1). Named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every blocking
 * run; the nightly `budget` job sets RUN_BUDGET_TESTS=1. No env gate. Runs the real `sh` script via
 * `helpers/ensure-dashboard-harness.mjs` (`ctx.run(...).ms` is measured there).
 *
 * Moved whole from `claude-plugin-ensure-dashboard.test.mjs` (M-scripts-01): the "up dashboard is
 * reported" outcome stays asserted by the blocking identity cases.
 *
 * See change: migrate-budget-assertions.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeCtx, upDashboard } from "./helpers/ensure-dashboard-harness.mjs";

vi.setConfig({ testTimeout: 90_000 });

const ctxs = [];
/** Create a sandbox that is cleaned after the test. */
const sandbox = (stubs) => {
  const c = makeCtx(stubs);
  ctxs.push(c);
  return c;
};
afterEach(() => {
  for (const c of ctxs.splice(0)) c.cleanup();
});

describe("latency", () => {
  it("P1: an up dashboard is reported (script and --check) within 5 s", async () => {
    const ctx = sandbox();
    const { port } = await upDashboard(ctx);
    const times = [];
    for (let i = 0; i < 5; i++) {
      times.push((await ctx.run([], { PI_DASHBOARD_PORT: String(port) })).ms);
      times.push((await ctx.run(["--check"], { PI_DASHBOARD_PORT: String(port) })).ms);
    }
    expect(Math.max(...times)).toBeLessThanOrEqual(5000);
  });
});
