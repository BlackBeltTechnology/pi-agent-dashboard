/**
 * Hook budgets (design D7, regression gates not SLOs): the hot path with a real `true` hook, and the
 * concurrency saturation burst under the 2/team + 4/global limits on the fake clock.
 * The #P1 hot-path timing lives in `hooks.budget.test.ts` (nightly budget lane).
 * See change: add-agent-teams-templates-hooks (test-plan #P1, #P2), migrate-budget-assertions (B-teams-04, B-teams-05).
 */
import { describe, expect, it } from "vitest";
import { FakeClock } from "../../__tests__/harness/index.js";
import type { OpGateResult } from "../extension-points.js";
import { HOOK_DEADLINE_MARGIN_MS } from "../hook-engine.js";
import { advance, createHarness, FakeProcs, task } from "./hook-fakes.js";

describe("hook concurrency saturation (12.31, #P2)", () => {
  it("20 members complete at once, 200 ms hooks, limits 2/team 4/global: every call answers ≤ 12 000 ms, none is busy", async () => {
    const clock = new FakeClock(1_700_000_000_000);
    const procs = new FakeProcs(clock);
    procs.script([{ code: 0, afterMs: 200 }]);
    const h = createHarness({ clock, io: procs.io() });
    const t0 = clock.now();
    const answered: number[] = [];
    const calls: Array<Promise<OpGateResult>> = [];
    for (let t = 0; t < 5; t++) {
      const team = h.makeTeam({ id: `team-${t}`, hooks: { TaskCompleted: [{ command: "x" }] } });
      team.members = Array.from({ length: 4 }, (_, m) => ({ ...team.members[0]!, name: `m${m}` }));
      team.tasks = team.members.map((m, i) => task({ id: String(i + 1), owner: m.name }));
      for (const m of team.members) {
        const id = String(team.members.indexOf(m) + 1);
        calls.push(
          h.gates.taskCompleted(h.input("TaskUpdate", team, m.name, { id, status: "completed" })).then((r) => {
            answered.push(clock.now() - t0);
            return r;
          }),
        );
      }
    }
    for (let step = 0; step < 40 && answered.length < calls.length; step++) await advance(clock, 100);
    const results = await Promise.all(calls);
    expect(results.every((r) => r === undefined)).toBe(true);
    expect(answered).toHaveLength(20);
    expect(Math.max(...answered)).toBeLessThanOrEqual(12_000 - HOOK_DEADLINE_MARGIN_MS);
    expect(procs.peakAlive).toBeLessThanOrEqual(4);
    expect(h.deps.counters.get("hook_busy")).toBe(0);
  });
});
