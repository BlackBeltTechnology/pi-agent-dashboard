// Part of the pi-blackhole fork; not upstream code.
/**
 * Threshold-check budget of the boundary consumer (test-plan #P1, task 4.24): 1,000 boundary events
 * below the threshold on a 2,000-entry branch, p95 evaluation < 2 ms (design B5). Timed like the P1
 * scenario of kb-extension's doctrine-hook.test.ts. A budget file: nightly lane (`RUN_BUDGET_TESTS=1`).
 */
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import { BranchBuilder, triggerRig } from "./helpers/trigger-rig.js";

const p95 = (times: number[]): number => [...times].sort((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1] ?? 0;

describe("boundary threshold check (P1)", () => {
  it("p95 < 2 ms over 1,000 turn_end/agent_before_settle events on a 2,000-entry branch below the threshold", async () => {
    const rig = triggerRig({ config: { compactAfterTokens: 10_000_000 } });
    const b = new BranchBuilder().exchanges(1000, 40); // 2,000 entries
    expect(b.entries).toHaveLength(2000);
    // pi's `getBranch()` walks the tree and builds a fresh array on every call
    rig.ctx.sessionManager.getBranch = () => b.entries.slice();
    const messages = b.messages();
    const event = (type: string) => ({ type, entries: [], continue: false, outcome: "completed", context: { contextMessages: messages, canContinue: true } });
    const handler = (name: string) => rig.handlers.get(name)!;
    rig.agentStart();
    for (let i = 0; i < 100; i++) await handler("turn_end")(event("turn_end"), rig.ctx); // warm

    const times: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const hook = i % 2 === 0 ? "turn_end" : "agent_before_settle";
      const t0 = performance.now();
      const result = await handler(hook)(event(hook), rig.ctx);
      times.push(performance.now() - t0);
      expect(result).toBeUndefined();
    }
    expect(p95(times)).toBeLessThan(2);
  });
});
