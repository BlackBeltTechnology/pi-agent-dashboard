import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeClock, NOW } from "../../../test-support/fakes.js";
import { runProcess, runWorker } from "../../../test-support/processes.js";
import { fails, World } from "../../../test-support/world.js";

const workers: { terminate(): Promise<number> }[] = [];
afterEach(async () => {
  await Promise.all(workers.splice(0).map((w) => w.terminate()));
});

describe("worker threads (A10)", () => {
  it("run the API; a stopped reader blocks nobody", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    for (const call of [["show", "T-1"], ["validate"], ["search", "ticket"], ["move", "T-2", "done"]] as [string, ...unknown[]][]) {
      const { worker, outcome } = runWorker(world, { call });
      workers.push(worker);
      expect(await outcome).toMatchObject({ ok: true });
    }
    const { worker } = runWorker(world, { call: ["show", "T-1"] });
    await worker.terminate();
    expect(await runProcess(world, { call: ["note", "T-1", "x"], lockTimeoutMs: 0 }).outcome).toMatchObject({ ok: true });
  });

  /** A worker that stopped for good while it held the lock. */
  async function stopped(world: World, call: [string, ...unknown[]], after: string) {
    const run = runWorker(world, { call, stop: { after, how: "hang" } });
    await run.stopped;
    await run.worker.terminate();
    expect(JSON.parse(world.read("tickets/.lock"))).toMatchObject({ worker: true, pid: process.pid });
  }
  const later = (world: World, ms: number) => world.open({ lockTimeoutMs: 0 }, world.seams({ clock: new FakeClock(NOW + ms) }));
  // The worker started its clock at `NOW` and took a moment to get to the lock.
  const SLACK = 30_000;

  it("its lock is free after two idle minutes; a write to one folder just goes on", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const second = join(world.base, "wt2");
    world.git("worktree", "add", "-q", second, "HEAD", "-b", "second");
    await stopped(world, ["move", "T-1", "done"], "T-1/events.jsonl");
    await fails((await later(world, 119_000)).note("T-2", "x"), "lock-busy");
    expect(await runProcess(world, { root: second, call: ["note", "T-1", "x"], lockTimeoutMs: 0 }).outcome).toMatchObject({ ok: true });
    await (await later(world, 120_000 + SLACK)).note("T-2", "x");
    expect((await (await world.open()).show("T-1")).status).toBe("done");
  });

  it("a write to two folders must be completed first", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    await stopped(world, ["link", "T-1", { rel: "blocks", key: "T-2" }], "T-1/events.jsonl");
    await fails((await later(world, 119_000)).note("T-2", "x"), "lock-busy");
    const error = await fails((await later(world, 120_000 + SLACK)).note("T-2", "x"), "conflict");
    expect(error.details.cause).toBe("journal");
    const tickets = await later(world, 120_000 + SLACK);
    await tickets.validate({ fixDerived: true });
    await tickets.note("T-2", "x");
    expect((await tickets.show("T-2")).relations).toEqual([{ rel: "is_blocked_by", key: "T-1" }]);
  });
});
