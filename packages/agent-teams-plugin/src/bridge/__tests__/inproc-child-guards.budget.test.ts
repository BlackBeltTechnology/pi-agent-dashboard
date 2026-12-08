/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * S58: a foreign extension that misbehaves in one in-process child leaves the lead's event loop responsive: the longest
 * gap between two 10 ms heartbeat ticks while the children run stays < 1 s. The isolation outcomes (the other child
 * finishes, the faulty child stays contained, the never-resolving child stays busy) stay covered by the blocking
 * `inproc-child-guards.test.ts`.
 *
 * Split from `inproc-child-guards.test.ts`. See change: migrate-budget-assertions (X-teams-01).
 */
import { describe, expect, it } from "vitest";
import { createChildWorld } from "../../__tests__/harness/inproc-child-env.js";
import { childOf, done } from "./helpers/child-of.js";

describe("S58 a foreign extension that misbehaves is scoped to its own child", () => {
  const faulty = {
    throws: 'export default function (pi) { pi.on("before_agent_start", () => { throw new Error("boom"); }); }',
    rejects: 'export default function (pi) { pi.on("before_agent_start", async () => { throw new Error("boom"); }); }',
    never: 'export default function (pi) { pi.on("before_agent_start", () => new Promise(() => {})); }',
  } as const;

  /** Heartbeat of the "lead": the longest gap between two ticks while `during` runs. */
  async function maxGap(during: () => Promise<unknown>): Promise<number> {
    let last = Date.now();
    let max = 0;
    const timer = setInterval(() => {
      const now = Date.now();
      max = Math.max(max, now - last);
      last = now;
    }, 10);
    try {
      await during();
    } finally {
      clearInterval(timer);
    }
    return max;
  }

  for (const kind of ["throws", "rejects"] as const) {
    it(`(${kind}) the other child and the lead are unaffected; the faulty child cannot crash the process`, async () => {
      const w = await createChildWorld();
      const bad = await childOf(w, "bob", [done], {}, { discovered: { faulty: faulty[kind] } });
      const good = await childOf(w, "carol", [done]);
      const gap = await maxGap(async () => {
        const [a, b] = await Promise.allSettled([bad.child.run("go"), good.child.run("go")]);
        expect(b.status).toBe("fulfilled");
        void a; // observed (pi 1.6): pi reports the handler error and the run carries on; either way it stays inside that child's run
      });
      expect(good.child.requests).toHaveLength(1);
      expect(gap).toBeLessThan(1000);
    });
  }

  it("(never resolves) no run watchdog: that child stays busy, never auto-failed; the other child finishes and the event loop keeps ticking", async () => {
    const w = await createChildWorld();
    const bad = await childOf(w, "bob", [done], {}, { discovered: { faulty: faulty.never } });
    const good = await childOf(w, "carol", [done]);
    let settled = false;
    void bad.child.run("go").then(
      () => (settled = true),
      () => (settled = true),
    );
    const gap = await maxGap(async () => {
      await good.child.run("go");
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(good.child.requests).toHaveLength(1);
    expect(settled).toBe(false); // still busy: nothing failed it
    expect(bad.child.requests).toHaveLength(0); // it never reached its first model call
    expect(gap).toBeLessThan(1000);
  });
});
