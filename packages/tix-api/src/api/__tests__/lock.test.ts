import { existsSync, readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOW, realClock } from "../../../test-support/fakes.js";
import { installGitShim } from "../../../test-support/git-shim.js";
import { at, branches, merge } from "../../../test-support/merge.js";
import { runProcess } from "../../../test-support/processes.js";
import { event, fails, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";

const LOCK = "tickets/.lock";

/** Put a lock of another holder in place, `idle` ms without a heartbeat. */
function hold(world: World, record: object | string, idle: number, path = world.path(LOCK)): string {
  const text = typeof record === "string" ? record : JSON.stringify({ started: "2026-12-03T09:00:00.000Z", token: "theirs", ...record });
  writeFileSync(path, text);
  utimesSync(path, (NOW - idle) / 1000, (NOW - idle) / 1000);
  return text;
}

const HERE = hostname();
const brokenFiles = (world: World) => (existsSync(world.sharedDirectory) ? readdirSync(world.sharedDirectory).filter((n) => n.startsWith("broken-")) : []);

describe("parallel writers (E9)", () => {
  it("two `next` in one tree: one ticket, one winner", async () => {
    const world = await World.create({ "T-1": {} });
    const [good, seeds] = [world.snapshot(), { "T-1": {} }];
    for (let i = 0; i < 20; i++) {
      world.seed(seeds);
      world.writeRegistry("claims", []);
      const seams = () => world.seams({ clock: realClock() });
      const results = await Promise.all([world.open({}, seams()), world.open({ identity: { login: "anna" } }, seams())].map(async (t) => (await t).next()));
      expect(results.map((r) => r.ticket?.key ?? null).sort()).toEqual(["T-1", null]);
      expect(world.events("T-1").filter((e) => e.op === "assign")).toHaveLength(1);
    }
    expect(Object.keys(good)).toContain("tickets/T-1/ticket.md");
  });

  it("two processes in one tree and in two worktrees", async () => {
    const world = await World.create({ "T-3": {} });
    const second = join(world.base, "wt2");
    world.git("worktree", "add", "-q", second, "HEAD", "-b", "second");
    for (const roots of [[world.root, world.root], [world.root, second]]) {
      world.seed({ "T-3": {} });
      world.writeRegistry("claims", []);
      const outcomes = await Promise.all(roots.map((root) => runProcess(world, { root, call: ["next"] }).outcome));
      expect(outcomes.map((o) => (o.ok ? (o.result.ticket?.key ?? null) : o)).sort()).toEqual(["T-3", null]);
      expect(world.registry("claims").map((c) => c.key)).toEqual(["T-3"]);
    }
  });
});

describe("edit on a changed ticket (E10, A5)", () => {
  it("is refused after a move and after a hand edit, and keeps a note", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    let { revision } = await tickets.show("T-1");
    await tickets.move("T-1", "in-review");
    const moved = world.snapshot();
    await fails(tickets.edit("T-1", { title: "New" }, { expect: revision }), "stale");
    expect(world.snapshot()).toEqual(moved);

    ({ revision } = await tickets.show("T-1"));
    world.replace("tickets/T-1/ticket.md", "Text.", "Text by hand.");
    await fails(tickets.edit("T-1", { title: "New" }, { expect: revision }), "stale");

    ({ revision } = await tickets.show("T-1"));
    await tickets.note("T-1", "keep me");
    const { ticket } = await tickets.edit("T-1", { title: "New" }, { expect: revision });
    expect(ticket.title).toBe("New");
    expect(world.read("tickets/T-1/ticket.md")).toContain("# New\n");
    expect((await tickets.show("T-1")).comments.map((c) => c.body)).toEqual(["keep me"]);
  });
});

describe("waiting (E11)", () => {
  it.each([["", "usage"], ["abc", "usage"], [-1, "usage"], [1.5, "usage"]] as const)("a limit of %j is refused", async (limit, code) => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open({ lockTimeoutMs: limit as number });
    expect((await fails(tickets.note("T-1", "x"), code)).message).toContain("lockTimeoutMs");
    expect((await tickets.show("T-1")).key).toBe("T-1");
  });

  it.each([[0, 1, 0], [500, 6, 500], [undefined, 101, 10_000]] as const)("a limit of %s means %i attempts and ends after %i ms", async (limit, attempts, waited) => {
    const world = await World.create({ "T-1": {} });
    hold(world, { pid: process.pid, host: HERE }, 0);
    const tries: number[] = [];
    const seams = world.seams({
      fs: {
        create: (path, data) => {
          if (path.endsWith(".lock")) tries.push(seams.clock.now() - NOW);
          nodeFs.create(path, data);
        },
      },
    });
    const before = world.snapshot();
    const error = await fails((await world.open(limit === undefined ? {} : { lockTimeoutMs: limit }, seams)).note("T-1", "x"), "lock-busy");
    expect(error.details).toMatchObject({ pid: process.pid, host: HERE });
    expect(tries).toHaveLength(attempts);
    expect(tries.at(-1)).toBe(waited);
    expect(world.snapshot()).toEqual(before);
  });
});

describe("stale locks (E12)", () => {
  const cases: [name: string, record: object | string, idle: number, broken: boolean, dead?: boolean][] = [
    ["dead process on this host", { pid: 4242, host: HERE }, 0, true, true],
    ["live process with a heartbeat, held for 11 minutes", { pid: process.pid, host: HERE }, 20_000, false],
    ["live process idle for 599 s", { pid: process.pid, host: HERE }, 599_000, false],
    ["live process idle for 600 s", { pid: process.pid, host: HERE }, 600_000, true],
    ["worker thread idle for 119 s", { pid: process.pid, host: HERE, worker: true }, 119_000, false],
    ["worker thread idle for 120 s", { pid: process.pid, host: HERE, worker: true }, 120_000, true],
    ["other host idle for 119 s", { pid: 1, host: "other" }, 119_000, false],
    ["other host idle for 120 s", { pid: 1, host: "other" }, 120_000, true],
    ["empty file of 119 s", "", 119_000, false],
    ["empty file of 120 s", "", 120_000, true],
  ];
  it.each(cases)("%s", async (_name, record, idle, broken, dead = false) => {
    const world = await World.create({ "T-1": {} });
    const text = hold(world, record, idle);
    const tickets = await world.open({ lockTimeoutMs: 200 }, world.seams({ isAlive: () => !dead }));
    if (broken) {
      await tickets.note("T-1", "x");
      const [file] = brokenFiles(world);
      expect(readFileSync(join(world.sharedDirectory, file), "utf8")).toBe(text);
      expect(world.exists(LOCK)).toBe(false);
    } else {
      await fails(tickets.note("T-1", "x"), "lock-busy");
      expect(world.read(LOCK)).toBe(text);
      expect(brokenFiles(world)).toEqual([]);
    }
  });

  it("the lock on the shared registry follows the same rules (A10)", async () => {
    for (const [idle, broken] of [[599_000, false], [600_000, true]] as const) {
      const world = await World.create({ "T-1": {} });
      nodeFs.makeDirectory(world.sharedDirectory);
      hold(world, { pid: process.pid, host: HERE }, idle, join(world.sharedDirectory, "keys.lock"));
      const created = (await world.open({ lockTimeoutMs: 200 })).new("Task", "X");
      if (broken) expect((await created).key).toBe("T-2");
      else await fails(created, "lock-busy");
      expect(world.exists(LOCK)).toBe(false);
    }
  });

  it("in tree mode the lock is deleted, with nothing left (E12 g)", async () => {
    const world = await World.createTree({ "T-1": {} });
    hold(world, { pid: 4242, host: HERE }, 0);
    await (await world.open({ lockTimeoutMs: 200 }, world.seams({ isAlive: () => false }))).note("T-1", "x");
    expect(readdirSync(world.path("tickets")).filter((n) => /lock/.test(n))).toEqual([]);
    expect(readdirSync(world.root).filter((n) => /broken|journal/.test(n))).toEqual([]);
  });

  it("a lock that could not be completed does not stay", async () => {
    for (const broken of ["touch", "create"] as const) {
      const world = await World.create({ "T-1": {} });
      const seams = world.seams();
      const { [broken]: real } = seams.fs;
      let failed = false;
      seams.fs[broken] = ((path: string, value: never) => {
        const fails = path.endsWith("/.lock") && !failed;
        if (broken === "create" || !fails) real(path, fails ? ("" as never) : value);
        if (!fails) return;
        failed = true;
        throw Object.assign(new Error("EIO"), { code: "EIO" });
      }) as never;
      const tickets = await world.open({ lockTimeoutMs: 0 }, seams);
      await fails(tickets.note("T-1", "x"), "io");
      expect(world.exists(LOCK)).toBe(false);
      await tickets.note("T-1", "x");
    }
  });

  it("on Windows a directory that refuses the lock ends in an error, not in a loop", async () => {
    const world = await World.create({ "T-1": {} });
    const seams = world.seams({
      platform: "win32",
      fs: {
        create: (path, data) => {
          if (path.endsWith("/.lock")) throw Object.assign(new Error("EPERM: denied"), { code: "EPERM" });
          nodeFs.create(path, data);
        },
      },
    });
    const error = await fails((await world.open({ lockTimeoutMs: 300 }, seams)).note("T-1", "x"), "io");
    expect(error.message).toContain("denied");
    expect(seams.clock.sleeps).toEqual([100, 100, 100]);
  });

  it.each([200, 0])("does not judge a new lock by the age of the old one (limit %i)", async (lockTimeoutMs) => {
    const world = await World.create({ "T-1": {} });
    hold(world, { pid: 1, host: "other" }, 600_000);
    let swapped = false;
    const seams = world.seams({
      fs: {
        read: (path) => {
          // Replaced between the look at its age and the look at its content.
          if (path.endsWith("/.lock") && !swapped) {
            swapped = true;
            hold(world, { pid: 1, host: "other", token: "newer" }, 0);
          }
          return nodeFs.read(path);
        },
      },
    });
    await fails((await world.open({ lockTimeoutMs }, seams)).note("T-1", "x"), "lock-busy");
    expect(JSON.parse(world.read(LOCK)).token).toBe("newer");
  });

  it("a writer that moved away a newer lock puts it back", async () => {
    const world = await World.create({ "T-1": {} });
    hold(world, { pid: 4242, host: HERE }, 0);
    let swapped = false;
    const seams = world.seams({
      // Another writer broke the same lock first and took its own.
      isAlive: (pid) => pid !== 4242,
      fs: {
        rename: (from, to) => {
          if (from.endsWith("/.lock") && !swapped) {
            swapped = true;
            hold(world, { pid: process.pid, host: HERE, token: "newer" }, 0);
          }
          nodeFs.rename(from, to);
        },
      },
    });
    await fails((await world.open({ lockTimeoutMs: 200 }, seams)).note("T-1", "x"), "lock-busy");
    expect(JSON.parse(world.read(LOCK)).token).toBe("newer");
    expect(brokenFiles(world)).toEqual([]);
  });
});

describe("while the lock is held", () => {
  it("a long run keeps it fresh, and nobody breaks it (E13)", async () => {
    const world = await World.create(Object.fromEntries(Array.from({ length: 65 }, (_, i) => [`T-${i + 1}`, {}])));
    const samples: number[] = [];
    let intruder: Promise<unknown> | undefined;
    const others = world.seams();
    const other = await world.open({ lockTimeoutMs: 0 }, others);
    const seams = world.seams({
      fs: {
        // Each folder takes a second.
        read: (path) => {
          if (path.endsWith("/events.jsonl") && existsSync(world.path(LOCK))) {
            seams.clock.advance(1000);
            samples.push(statSync(world.path(LOCK)).mtimeMs - NOW);
            if (samples.length === 40) {
              others.clock.time = seams.clock.now();
              intruder = fails(other.note("T-9", "x"), "lock-busy");
            }
          }
          return nodeFs.read(path);
        },
      },
    });
    await (await world.open({}, seams)).validate({ fixDerived: true });
    await intruder;
    expect(intruder).toBeDefined();
    // Refreshed every 30 s, on the holder's clock.
    expect([...new Set(samples)].slice(0, 3)).toEqual([0, 30_000, 60_000]);
    expect(brokenFiles(world)).toEqual([]);
  });

  it("so does a long resolve (E13)", async () => {
    const world = await World.create({ "T-1": {}, "T-9": {} });
    await branches(world, { develop: async () => void (await (await at(world, "09:00")).note("T-1", "x")), feature: async () => void (await (await at(world, "09:30")).move("T-1", "done")) });
    merge(world);
    const others = world.seams();
    const other = await world.open({ lockTimeoutMs: 0 }, others);
    const samples: number[] = [];
    let intruder: Promise<unknown> | undefined;
    const seams = world.seams({
      // Each `git` call takes ten seconds.
      exec: () => {
        if (!existsSync(world.path(LOCK))) return undefined;
        seams.clock.advance(10_000);
        samples.push(statSync(world.path(LOCK)).mtimeMs - NOW);
        if (samples.length === 5) {
          others.clock.time = seams.clock.now();
          intruder = fails(other.note("T-9", "x"), "lock-busy");
        }
        return undefined;
      },
    });
    expect((await (await world.open({}, seams)).resolve()).conflicts).toEqual([]);
    expect(intruder).toBeDefined();
    await intruder;
    expect(samples).toEqual(expect.arrayContaining([0, 30_000, 60_000]));
  });

  it("a writer that lost it stops before the next folder (X2)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const seams = world.seams({
      fs: {
        append: (path, data) => {
          nodeFs.append(path, data);
          if (path.endsWith("T-1/events.jsonl")) {
            nodeFs.rename(world.path(LOCK), join(world.base, "lost"));
            hold(world, { pid: process.pid, host: HERE }, 0);
          }
        },
      },
    });
    const before = world.snapshot();
    await fails((await world.open({}, seams)).link("T-1", { rel: "blocks", key: "T-2" }), "lock-busy");
    const after = world.snapshot();
    expect(after["tickets/T-2/events.jsonl"]).toBe(before["tickets/T-2/events.jsonl"]);
    expect(world.exists("tickets/T-2/relations.md")).toBe(false);
    // The new holder's lock is not ours to remove; the journal tells how to complete the write.
    expect(JSON.parse(world.read(LOCK)).token).toBe("theirs");
    nodeFs.unlink(world.path(LOCK));
    await (await world.open()).validate({ fixDerived: true });
    expect((await (await world.open()).show("T-2")).relations).toEqual([{ rel: "is_blocked_by", key: "T-1" }]);
  });

  it("validate confirms its errors, and says so when it cannot (X11)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const good = world.read("tickets/T-1/ticket.md");
    world.write("tickets/T-1/events.jsonl", world.read("tickets/T-1/events.jsonl") + event({ op: "move", from: "todo", to: "in-review" }));
    const seams = world.seams();
    const { sleep } = seams.clock;
    // The writer finishes while `validate` waits.
    seams.clock.sleep = async (ms, signal) => {
      world.write("tickets/T-1/ticket.md", good.replace("status: todo", "status: in-review").replace("status_category: todo", "status_category: in-progress").replace(/updated: .*/, "updated: 2026-12-02").replace(/Updated \S+/, "Updated 2026-12-02T09:00:00Z"));
      await sleep.call(seams.clock, ms, signal);
    };
    expect((await (await world.open({}, seams)).validate()).diagnostics).toEqual([]);

    world.replace("tickets/T-2/ticket.md", "status: todo", "status: done");
    hold(world, { pid: process.pid, host: HERE }, 0);
    const error = await fails((await world.open({ lockTimeoutMs: 200 })).validate(), "validation-failed");
    expect(error.details.diagnostics?.map((d) => d.file)).toEqual(["tickets/T-2/ticket.md"]);
    expect(error.details.warnings).toEqual([expect.objectContaining({ code: "errors-unconfirmed" })]);
  });
});

describe("git under the lock (X14)", () => {
  /** A merge in progress, so that `resolve` reads blobs under the lock. */
  async function merging(): Promise<World> {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    world.git("switch", "-qc", "feature");
    await tickets.move("T-1", "in-progress");
    world.commit("feature");
    world.git("switch", "-q", "develop");
    await tickets.note("T-1", "x");
    world.push("develop");
    world.git("switch", "-q", "feature");
    world.tryGit("merge", "-q", "--no-commit", "origin/develop");
    return world;
  }

  it.each([false, true])("a hung call is killed and frees the lock (index.lock left: %s)", async (leaveIndexLock) => {
    const world = await merging();
    const shim = installGitShim(world, { when: 'existsSync(root + "/tickets/.lock")', sleepMs: 60_000, leaveIndexLock });
    const start = Date.now();
    const resolving = (await world.open({ lockedGitTimeoutMs: 300 }, world.seams({ clock: realClock() }))).resolve();
    while (!shim()) await new Promise((resolve) => setTimeout(resolve, 10));
    const waiting = (await world.open({ lockTimeoutMs: 10_000 }, world.seams({ clock: realClock() }))).note("T-2", "x");
    const error = await fails(resolving, "external-tool");
    expect(Date.now() - start).toBeGreaterThanOrEqual(300);
    const { pid, args } = shim() as { pid: number; args: string[] };
    expect(error.details.command).toBe(`git ${args.join(" ")}`);
    await expect.poll(() => { try { return process.kill(pid, 0); } catch (e) { return (e as NodeJS.ErrnoException).code; } }).toBe("ESRCH");
    expect((await waiting).id).toMatch(/^n-/);
    const indexLock = join(world.root, ".git/index.lock");
    expect(existsSync(indexLock)).toBe(leaveIndexLock);
    expect(error.details.indexLock).toBe(leaveIndexLock ? indexLock : undefined);
  });

  it.each(["abc", "", 0, -5, 2 ** 31])("a time limit of %j is refused", async (limit) => {
    const world = await World.create({ "T-1": {} });
    const before = world.snapshot();
    const error = await fails((await world.open({ lockedGitTimeoutMs: limit as number })).move("T-1", "in-progress"), "usage");
    expect(error.message).toContain("lockedGitTimeoutMs");
    expect(world.snapshot()).toEqual(before);
  });
});

