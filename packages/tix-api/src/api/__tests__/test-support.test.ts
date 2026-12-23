import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { FakeClock, fixedIds, NOW } from "../../../test-support/fakes.js";
import { installGitShim } from "../../../test-support/git-shim.js";
import { LfsServer } from "../../../test-support/lfs.js";
import { runProcess } from "../../../test-support/processes.js";
import { changedPaths, fails, World } from "../../../test-support/world.js";
import { newId } from "../render.js";

describe("the shared test helpers", () => {
  it("World: a valid repository with origin/HEAD, and a snapshot that sees every change", async () => {
    const world = await World.create({ "T-1": {} });
    expect(world.git("rev-parse", "--abbrev-ref", "origin/HEAD")).toBe("origin/develop");
    expect(world.git("status", "--porcelain")).toBe("");
    expect((await (await world.open()).validate({ base: "origin/develop" })).diagnostics).toEqual([]);
    const before = world.snapshot();
    world.write("tickets/T-1/extra", "x");
    world.write("tickets/.lock", "x");
    expect(changedPaths(before, world.snapshot())).toEqual(["tickets/T-1/extra"]);
    expect(changedPaths(before, world.snapshot({ locks: true }))).toEqual(["tickets/.lock", "tickets/T-1/extra"]);
  });

  it("fails: takes only a TicketError with the right code", async () => {
    await expect(fails(Promise.resolve(1), "usage")).rejects.toThrow("resolved with 1");
    await expect(fails(Promise.reject(new TypeError("bug")), "usage")).rejects.toThrow(TypeError);
  });

  it("FakeClock: time passes by sleeping, and timers fire on the way", async () => {
    const clock = new FakeClock();
    const fired: number[] = [];
    const stop = clock.every(30, () => fired.push(clock.now() - NOW));
    await clock.sleep(100);
    stop();
    clock.advance(100);
    expect([clock.now() - NOW, fired]).toEqual([200, [30, 60, 90]]);
  });

  it("fixedIds: hands out the ids it was given, first", async () => {
    const world = await World.create();
    expect(newId(world.seams({ random: fixedIds("7HM2QX", "A1B2C3") }), (id) => id === "7HM2QX")).toBe("A1B2C3");
  });

  it("the git shim: sleeps once on the chosen call and forwards every call", async () => {
    const world = await World.create();
    const slept = installGitShim(world, { when: 'args[0] === "log"', sleepMs: 1 });
    expect(world.git("rev-parse", "--is-inside-work-tree")).toBe("true");
    expect(slept()).toBeUndefined();
    expect(world.git("log", "--format=%s")).toBe("base");
    expect(slept()).toMatchObject({ args: ["log", "--format=%s"], pid: expect.any(Number) });
  });

  it("LfsServer: keeps uploads by content hash, and can refuse", async () => {
    const [server, refusing] = [await LfsServer.start(), await LfsServer.start(401)];
    try {
      const oid = createHash("sha256").update("x").digest("hex");
      await fetch(`${server.origin}/object/${oid}`, { method: "PUT", body: "x" });
      expect(await (await fetch(`${server.origin}/object/${oid}`)).text()).toBe("x");
      expect(server.downloads).toEqual([oid]);
      expect((await fetch(`${refusing.url}/objects/batch`, { method: "POST", body: "{}" })).status).toBe(401);
    } finally {
      await server.stop();
      await refusing.stop();
    }
  });

  it("runProcess: reports results, codes and a kill", async () => {
    const world = await World.create({ "T-1": {} });
    expect(await runProcess(world, { call: ["show", "T-1"] }).outcome).toMatchObject({ ok: true, result: { key: "T-1" } });
    expect(await runProcess(world, { call: ["show", "T-9"] }).outcome).toMatchObject({ ok: false, code: "unknown-key" });
    expect(await runProcess(world, { call: ["note", "T-1", "x"], stop: { after: "tickets/.lock", how: "kill" } }).outcome).toMatchObject({ code: "killed", message: "SIGKILL" });
  });
});
