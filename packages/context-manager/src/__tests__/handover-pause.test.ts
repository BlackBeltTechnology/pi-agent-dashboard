// The guard pause under the kernel (test-plan #E10): in an `active` session
// `kb_guard_pause` for 3 turns, then a 3-search chain in each of turns 1-4: no guard
// text in turns 1-3, guard text in turn 4. The guard dispatched by the kernel and the
// `kb_guard_pause` tool share one closure, in both load orders.
// See change: context-manager-kernel (task 6.2).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { getSessionState } from "../state.js";
import { useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { GUARD_TEXT, loadOrders, searchChain } from "./helpers/kb-rig.js";

const env = useKernelEnv();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

describe("guard pause under the kernel (E10)", () => {
  for (const i of [0, 1]) {
    it(`${["kernel first", "kb first"][i]}: silent in turns 1-3, fires in turn 4`, async () => {
      const fake = createFakePi({ cwd: env.cwd, extensions: loadOrders(env.loadDir)[i][1] });
      await fake.start();
      expect(getSessionState(fake.ctx.sessionManager)).toBe("active");

      const turns: string[][] = [];
      for (let turn = 1; turn <= 4; turn++) {
        await fake.turnStart(turn);
        if (turn === 1) {
          const paused = (await fake.callTool("kb_guard_pause", { turns: 3 })) as { details: { suspended: number } };
          expect(paused.details.suspended).toBe(3);
        }
        turns.push(await searchChain(fake, `t${turn}`));
      }
      for (const t of [0, 1, 2]) expect(turns[t].join("\n")).not.toContain(GUARD_TEXT);
      expect(turns[3].join("\n")).toContain(GUARD_TEXT);
    });
  }
});
