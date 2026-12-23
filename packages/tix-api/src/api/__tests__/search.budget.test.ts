import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { realClock } from "../../../test-support/fakes.js";
import { jngTree, writeTree } from "../../../test-support/generator.js";
import { fails, World } from "../../../test-support/world.js";
import type { SearchOptions, Tickets } from "../types.js";

const QUERIES = ["transfer object", "validation", "login timeout", "expression filter", "model"];
const FILTER: SearchOptions = { filters: [{ field: "status", op: "eq", value: "done" }, { field: "updated", op: "gte", value: "2024-03-01" }] };

/** The world is made per test: `World` removes itself after each one. */
async function jng(): Promise<{ world: World; tickets: Tickets }> {
  const world = await World.create({}, { origin: false });
  writeTree(world.root, files);
  return { world, tickets: await world.open({}, world.seams({ clock: realClock() })) };
}
let files = new Map<string, string | Uint8Array>();
beforeAll(() => {
  files = jngTree();
}, 120_000);

const timed = async (run: () => Promise<unknown>): Promise<number> => {
  const start = performance.now();
  await run();
  return performance.now() - start;
};
const p95 = (times: number[]): number => times.toSorted((a, b) => a - b)[Math.ceil(times.length * 0.95) - 1];

describe("search on 6,324 tickets (S10)", () => {
  it("answers within 1.5 s, and within 3 s with filters", { timeout: 300_000 }, async () => {
    const { tickets } = await jng();
    const cold = await timed(() => tickets.search("model"));
    const run = async (options: SearchOptions): Promise<number[]> => {
      const times: number[] = [];
      for (let i = 0; i < 20; i++) times.push(await timed(() => tickets.search(QUERIES[i % QUERIES.length], options)));
      return times;
    };
    const [plain, filtered] = [p95(await run({})), p95(await run(FILTER))];
    console.info(`search: first ${Math.round(cold)} ms, p95 ${Math.round(plain)} ms, with filters ${Math.round(filtered)} ms`);
    expect(plain).toBeLessThanOrEqual(1_500);
    expect(filtered).toBeLessThanOrEqual(3_000);
  });

  it("stops within 500 ms while it builds and while it waits, and never blocks the event loop", { timeout: 300_000 }, async () => {
    const { world, tickets } = await jng();
    const cancelAfter = async (ms: number): Promise<number> => {
      const controller = new AbortController();
      let aborted = 0;
      setTimeout(() => {
        aborted = performance.now();
        controller.abort();
      }, ms);
      await fails(tickets.search("model", {}, { signal: controller.signal }), "cancelled");
      return performance.now() - aborted;
    };
    // The delay of the timer itself counts too: a build that blocks would hide it from the time after the abort.
    let [ticked, blocked] = [performance.now(), 0];
    const ticks = setInterval(() => {
      blocked = Math.max(blocked, performance.now() - ticked - 10);
      ticked = performance.now();
    }, 10);
    expect(await cancelAfter(100)).toBeLessThanOrEqual(500);
    clearInterval(ticks);
    expect(blocked).toBeLessThanOrEqual(500);
    expect((await tickets.search("model")).hits).toHaveLength(10);

    await tickets.note("JNG-1", "zebra");
    const holder = new DatabaseSync(join(world.root, ".git/tix/search.db"));
    holder.exec("BEGIN IMMEDIATE");
    try {
      expect(await cancelAfter(300)).toBeLessThanOrEqual(500);
      let last = performance.now();
      let latest = 0;
      const timer = setInterval(() => {
        latest = Math.max(latest, performance.now() - last - 10);
        last = performance.now();
      }, 10);
      // Only the wait: looking for changes and the search itself come before and after it.
      const waiting = tickets.search("model");
      await new Promise((resolve) => setTimeout(resolve, 600));
      latest = 0;
      last = performance.now();
      await new Promise((resolve) => setTimeout(resolve, 1_000));
      clearInterval(timer);
      expect(latest).toBeLessThanOrEqual(100);
      expect((await waiting).notices.map((n) => n.code)).toEqual(["index-stale"]);
    } finally {
      holder.close();
    }
  });
});
