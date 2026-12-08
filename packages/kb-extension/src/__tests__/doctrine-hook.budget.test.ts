/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * before_agent_start handler latency: p95 over 100 warm turns stays below 20 ms. The hook's behaviour stays
 * covered by the blocking cases in `doctrine-hook.test.ts`.
 * See change: inject-dox-doctrine-and-describe (test-plan #P1); migrate-budget-assertions (B-kbx-01).
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { type HookEnv, loadHook, setupHookEnv, teardownHookEnv, writeGlobalConfig, writeProjectConfig } from "./helpers/doctrine-hook-harness.js";

let env: HookEnv;
beforeEach(() => {
  env = setupHookEnv();
});
afterEach(() => teardownHookEnv(env));

describe("P1: handler latency", () => {
  it("p95 wall time over 100 warm turns is < 20 ms", () => {
    writeGlobalConfig(env.home, { doctrine: { inject: "kb" } });
    writeProjectConfig(env.cwd, { doctrine: { inject: "kb", write: true } });
    const hook = loadHook();
    // warm up
    for (let i = 0; i < 5; i++) hook(env.cwd);
    const times: number[] = [];
    for (let i = 0; i < 100; i++) {
      const t0 = performance.now();
      hook(env.cwd);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.ceil(times.length * 0.95) - 1]; // 95th of 100 (index 94)
    expect(p95).toBeLessThan(20);
  });
});
