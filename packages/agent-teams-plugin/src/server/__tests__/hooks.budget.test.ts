/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Hook hot-path overhead (#P1): 200 sequential TaskCompleted gates with a real `true` hook (spawns a real
 * process through `defaultHookIo`): p95 ≤ 150 ms, p99 ≤ 400 ms. The real-io gate outcome stays covered by the
 * blocking `hooks.test.ts`.
 *
 * Split from `hooks.perf.test.ts`. See change: migrate-budget-assertions (B-teams-04, B-teams-05).
 */
import { describe, expect, it } from "vitest";
import { defaultHookIo } from "../hook-run.js";
import { createHarness, task, tmpCwd } from "./hook-fakes.js";

const percentile = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] as number;

describe("hook hot path overhead (12.30, #P1)", () => {
  it("200 sequential TaskCompleted gates with hook `true`: p95 ≤ 150 ms, p99 ≤ 400 ms", async () => {
    const h = createHarness({ io: defaultHookIo, cwd: tmpCwd() });
    const team = h.makeTeam({ hooks: { TaskCompleted: [{ command: "true" }] } });
    team.tasks = [task({ id: "3", owner: "alice" })];
    const ms: number[] = [];
    for (let i = 0; i < 200; i++) {
      const t0 = performance.now();
      const res = await h.gates.taskCompleted(h.input("TaskUpdate", team, "alice", { id: "3", status: "completed", result: "r" }));
      ms.push(performance.now() - t0);
      expect(res).toBeUndefined();
    }
    ms.sort((a, b) => a - b);
    expect(percentile(ms, 95)).toBeLessThanOrEqual(150);
    expect(percentile(ms, 99)).toBeLessThanOrEqual(400);
    expect(h.deps.counters.get("hook_runs")).toBe(200);
  }, 120_000);
});
