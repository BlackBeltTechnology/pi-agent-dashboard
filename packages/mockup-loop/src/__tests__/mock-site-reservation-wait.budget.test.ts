/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Cost of the `mock-site:base-reservation` wait before a launch (D11): no listener and an immediate `null` answer add no
 * measurable delay. "Before launch" is measured emit → `child_process.spawn` call, so the figure is the emitter's own wait,
 * not node boot time. The outcome (root URL, one probe, signal not aborted) stays covered by `mock-site-base.test.ts`; the
 * fake-clock case (c) stays blocking in `mock-site-reservation-wait.test.ts`.
 * See change: serve-live-previews-on-capability-origin (D11; test-plan #P25); migrate-budget-assertions (B-mockup-03).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { children, resetMockSites } from "../mock-site-serve.js";
import { freePort, makeFakeLauncherProject } from "./mock-site-fake-launcher";
import { fakePi, removeRoots, roots, RUNS } from "./mock-site-reservation-harness";

const spawned = vi.hoisted(() => ({ at: [] as number[] }));
vi.mock("node:child_process", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:child_process")>();
  return {
    ...actual,
    spawn: (...args: Parameters<typeof actual.spawn>) => {
      spawned.at.push(Date.now());
      return actual.spawn(...args);
    },
  };
});

afterEach(() => {
  for (const c of children.values()) c.kill("SIGKILL");
  resetMockSites();
  spawned.at.length = 0;
  removeRoots();
});

describe("T.P25 — base-reservation wait before launch (budgets)", () => {
  it("(a) no listener and (b) a listener answering null at once: < 100 ms between the probe and the launch, over 3 runs each", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    for (const [name, answer] of [["no listener", undefined], ["immediate null", () => Promise.resolve(null)]] as const) {
      for (let run = 0; run < RUNS; run++) {
        const { tool, emitted } = fakePi(answer ? (p) => { p.pending = answer(); } : undefined);
        const port = await freePort();
        spawned.at.length = 0;
        const r = await tool.execute("t", { dir: root, port });
        expect(r.details.local, `${name} #${run}`).toBe(`http://localhost:${port}`);
        expect(emitted, `${name} #${run}`).toHaveLength(1);
        expect(spawned.at, `${name} #${run}`).toHaveLength(1);
        expect(spawned.at[0] - emitted[0].at, `${name} #${run}: probe → launch`).toBeLessThan(100);
        expect(emitted[0].probe.signal.aborted).toBe(false); // an absent / null answer is not a failure
        await tool.execute("t", { stop: true, port });
      }
    }
  }, 60_000);
});
