/**
 * Cost of the `mock-site:base-reservation` wait before a launch (D11): a listener that never settles delays the launch by
 * exactly the 2 s budget (fake timers). The "no listener / immediate null add < 100 ms" cases (a)(b) are timed and live in
 * `mock-site-reservation-wait.budget.test.ts`.
 * "Before launch" is measured emit → `child_process.spawn` call, so the figure is the emitter's own wait, not node boot time.
 * See change: serve-live-previews-on-capability-origin (D11; test-plan #P25); migrate-budget-assertions (B-mockup-03).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { children, RESERVATION_WAIT_MS, resetMockSites } from "../mock-site-serve.js";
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

const realSetTimeout = globalThis.setTimeout;
const realSleep = (ms: number) => new Promise<void>((r) => realSetTimeout(r, ms));
afterEach(() => {
  vi.useRealTimers();
  for (const c of children.values()) c.kill("SIGKILL");
  resetMockSites();
  spawned.at.length = 0;
  removeRoots();
});

describe("T.P25 — base-reservation wait before launch", () => {
  it("(c) a listener that never settles: the launch begins 2000 ms (±250) after the probe, signal aborted, root start; 3 runs", async () => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    for (let run = 0; run < RUNS; run++) {
      const { tool, emitted } = fakePi((p) => { p.pending = new Promise(() => {}); });
      const port = await freePort();
      spawned.at.length = 0;
      vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
      let settled = false;
      const p = tool.execute("t", { dir: root, port }).finally(() => { settled = true; });
      for (let i = 0; !settled; i++) {
        await realSleep(10);
        await vi.advanceTimersByTimeAsync(100);
        if (i > 2000) throw new Error("the start never settled");
      }
      const r = await p;
      vi.useRealTimers();
      expect(emitted, `run ${run}`).toHaveLength(1);
      expect(spawned.at, `run ${run}`).toHaveLength(1);
      const waited = spawned.at[0] - emitted[0].at;
      expect(waited, `run ${run}: probe → launch`).toBeGreaterThanOrEqual(RESERVATION_WAIT_MS - 250);
      expect(waited, `run ${run}: probe → launch`).toBeLessThanOrEqual(RESERVATION_WAIT_MS + 250);
      expect(emitted[0].probe.signal.aborted).toBe(true); // the wait expired: the host is told to release
      expect(r.details.local).toBe(`http://localhost:${port}`);
      expect(r.content[0].text).toContain("base reservation unavailable");
      await tool.execute("t", { stop: true, port });
    }
  }, 120_000);
});
