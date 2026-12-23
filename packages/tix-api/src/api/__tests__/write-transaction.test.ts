import { existsSync, readdirSync, utimesSync, writeFileSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandLines, FakeClock, NOW } from "../../../test-support/fakes.js";
import { runProcess } from "../../../test-support/processes.js";
import { changedPaths, event, fails, rulesOf, snapshot, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";

const failing = (code: string) => Object.assign(new Error(`${code}: injected`), { code });
const at = (iso: string) => event({ op: "edit", fields: ["title"], ts: iso });

describe("a write", () => {
  it("appends the event and rewrites the derived files (E6)", async () => {
    const world = await World.create({ "T-1": { status: "in-progress", links: { blocks: ["T-2"] } }, "T-2": { links: { is_blocked_by: ["T-1"] } } });
    const tickets = await world.open();
    const before = world.read("tickets/T-1/events.jsonl");
    await tickets.move("T-1", "in-review");
    expect(world.read("tickets/T-1/events.jsonl").startsWith(before)).toBe(true);
    expect(world.events("T-1").at(-1)).toMatchObject({ op: "move", from: "in-progress", to: "in-review", ts: "2026-12-03T10:00:00.000Z" });
    expect(world.front("T-1").status).toBe("in-review");
    await tickets.unlink("T-1", { rel: "blocks", key: "T-2" });
    expect([world.exists("tickets/T-1/relations.md"), world.exists("tickets/T-2/relations.md")]).toEqual([false, false]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("that is refused changes nothing (E7)", async () => {
    const world = await World.create({ "T-1": {} });
    world.write("shot.png", "x");
    const tickets = await world.open();
    const good = world.read("tickets/T-1/events.jsonl");
    const refused = async (text: string, run: () => Promise<unknown>, code: Parameters<typeof fails>[1]) => {
      world.write("tickets/T-1/events.jsonl", text);
      const before = world.snapshot({ locks: true });
      const error = await fails(run(), code);
      expect(world.snapshot({ locks: true })).toEqual(before);
      return error;
    };
    await refused(good, () => tickets.move("T-1", "shipped"), "unknown-value");
    await refused(good, () => tickets.new("Saga", "X"), "unknown-value");

    const open = await refused(good.trimEnd(), () => tickets.move("T-1", "in-review"), "validation-failed");
    expect(open.message).toContain("tix validate --fix-derived");
    expect(rulesOf(open)).toEqual(["event-line-end T-1/events.jsonl"]);

    const torn = await refused(`${good}{"id":"e-`, () => tickets.note("T-1", "x"), "validation-failed");
    expect(torn.message).toContain("tix validate --fix-derived --drop-torn-line T-1");

    const empty = await refused("", () => tickets.move("T-1", "in-progress"), "validation-failed");
    expect(rulesOf(empty)).toEqual(["layout-missing-entry T-1/events.jsonl"]);
  });

  it("leaves only the broken lock behind when it is refused after breaking one (E7 e)", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open({}, world.seams({ isAlive: () => false, host: hostname() }));
    world.write("tickets/.lock", JSON.stringify({ pid: 999_999, host: hostname(), started: "x", token: "dead" }));
    const before = world.snapshot({ locks: true });
    await fails(tickets.move("T-1", "shipped"), "unknown-value");
    const changed = changedPaths(before, world.snapshot({ locks: true }));
    expect(changed).toEqual([expect.stringMatching(/^\.git\/tix\/broken-/), "tickets/.lock"]);
    expect(world.exists("tickets/.lock")).toBe(false);
  });

  it("orders its event after the newest one, up to a day ahead (E8)", async () => {
    const run = async (newest: string, now = NOW) => {
      const world = await World.create({ "T-1": { status: "in-progress" } });
      world.write("tickets/T-1/events.jsonl", world.read("tickets/T-1/events.jsonl") + at(newest));
      const open = () => world.open({}, world.seams({ clock: new FakeClock(now) }));
      await (await open()).validate({ fixDerived: true }).catch(() => {});
      // Repair waited, so take a clock that is still at `now`.
      return { world, tickets: await open() };
    };
    const edge = await run("2026-12-04T10:00:00.000Z");
    expect((await edge.tickets.validate()).diagnostics).toEqual([]);
    await edge.tickets.move("T-1", "in-review");
    expect(edge.world.events("T-1").at(-1).ts).toBe("2026-12-04T10:00:00.001Z");

    for (const newest of ["2026-12-04T10:00:00.001Z", "2026-12-05T10:00:00.000Z"]) {
      const { world, tickets } = await run(newest);
      const before = world.snapshot();
      expect((await fails(tickets.move("T-1", "in-review"), "validation-failed")).message).toContain("check the clock");
      expect(world.snapshot()).toEqual(before);
      const error = await fails(tickets.validate(), "validation-failed");
      expect(error.details.diagnostics).toEqual([expect.objectContaining({ rule: "event-future", eventId: world.events("T-1").at(-1).id })]);
    }

    const behind = await run("2026-12-03T10:00:00.000Z", NOW - 3_600_000);
    expect((await behind.tickets.move("T-1", "in-review")).ticket.status).toBe("in-review");
    expect(behind.world.events("T-1").at(-1).ts).toBe("2026-12-03T10:00:00.001Z");
  });

  it("touches nothing else in the repository, HOME or git (E54, without LFS)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    const outside = () => {
      const all = { ...snapshot(world.root, "repo"), ...snapshot(world.home, "home") };
      return Object.fromEntries(Object.entries(all).filter(([p]) => !/^repo\/(tickets\/|\.git\/tix\/)/.test(p)));
    };
    const [head, staged, before] = [world.git("rev-parse", "HEAD"), world.git("ls-files", "-s"), outside()];
    const writes: (() => Promise<unknown>)[] = [
      () => tickets.new("Task", "X"),
      () => tickets.move("T-1", "in-review"),
      () => tickets.link("T-1", { rel: "blocks", key: "T-2" }),
      () => tickets.unlink("T-1", { rel: "blocks", key: "T-2" }),
      () => tickets.note("T-1", "x"),
      () => tickets.edit("T-1", { rank: 3 }),
      () => tickets.claim("T-2"),
      () => tickets.release("T-2"),
      () => tickets.next(),
      () => tickets.attach("T-1", "https://example.com/spec.pdf"),
      () => tickets.validate({ fixDerived: true }),
      () => tickets.search("x"),
    ];
    for (const run of writes) {
      await run();
      expect([world.git("rev-parse", "HEAD"), world.git("ls-files", "-s")]).toEqual([head, staged]);
      expect(changedPaths(before, outside()).filter((p) => p !== "repo/.git/index")).toEqual([]);
    }
  });
});

describe("a failing write", () => {
  const linked = () => World.create({ "T-1": {}, "T-2": {}, "T-3": {} });

  it("restores every file (X4)", async () => {
    const world = await linked();
    const seams = world.seams({
      fs: {
        rename: (from, to) => {
          if (from.endsWith("T-2/.relations.md.tix-tmp")) throw failing("EIO");
          nodeFs.rename(from, to);
        },
      },
    });
    const before = world.snapshot({ locks: true });
    await fails((await world.open({}, seams)).link("T-1", { rel: "blocks", key: "T-2" }), "io");
    expect(world.snapshot({ locks: true })).toEqual(before);
    expect(readdirSync(world.sharedDirectory).filter((n) => n.startsWith("journal"))).toEqual([]);
    // The lock is free: another process writes at once (A3).
    expect(await runProcess(world, { call: ["move", "T-1", "done"], lockTimeoutMs: 0 }).outcome).toMatchObject({ ok: true });
  });

  it("removes a new ticket and gives its claim back", async () => {
    const world = await linked();
    const seams = world.seams({
      fs: {
        rename: (from, to) => {
          if (/ticket\.md\.tix-tmp$/.test(from)) throw failing("ENOSPC");
          nodeFs.rename(from, to);
        },
      },
    });
    const tickets = await world.open({}, seams);
    const before = world.snapshot();
    await fails(tickets.claim("T-1"), "io");
    await fails(tickets.new("Task", "X", { parent: "T-3" }), "io");
    const after = world.snapshot();
    // The number is burned, never handed out twice.
    expect(changedPaths(before, after)).toEqual([".git/tix/claims", ".git/tix/keys"]);
    expect(world.registry("claims")).toEqual([]);
    expect(world.exists("tickets/T-4")).toBe(false);
  });

  it("restores nothing once another writer has the lock", async () => {
    const world = await linked();
    const seams = world.seams({
      fs: {
        rename: (from, to) => {
          if (!from.endsWith("T-1/.relations.md.tix-tmp")) return nodeFs.rename(from, to);
          // Taken over in the middle of the folder, and written to by the new holder.
          nodeFs.write(world.path("tickets/.lock"), JSON.stringify({ pid: 1, host: "other", started: "x", token: "theirs" }));
          nodeFs.append(world.path("tickets/T-1/events.jsonl"), event({ op: "edit", fields: ["rank"] }));
          throw failing("EIO");
        },
      },
    });
    const before = world.lines("T-1").length;
    await fails((await world.open({}, seams)).link("T-1", { rel: "blocks", key: "T-2" }), "lock-busy");
    expect(world.lines("T-1")).toHaveLength(before + 2);
    expect(readdirSync(world.sharedDirectory).filter((n) => n.startsWith("journal"))).toHaveLength(1);
  });

  it("reports why it failed, also when the claim can no longer be taken back", async () => {
    const world = await linked();
    const seams = world.seams({
      fs: {
        rename: (from, to) => {
          if (!from.endsWith("T-1/.ticket.md.tix-tmp")) return nodeFs.rename(from, to);
          nodeFs.write(join(world.sharedDirectory, "keys.lock"), '{"pid":1,"host":"other","started":"x","token":"theirs"}');
          throw failing("EIO");
        },
      },
    });
    const before = world.read("tickets/T-1/events.jsonl");
    await fails((await world.open({}, seams)).claim("T-1"), "io");
    expect(world.read("tickets/T-1/events.jsonl")).toBe(before);
  });

  it("a journal that is no journal is cleared by the repair", async () => {
    for (const content of ["null", "7", '{"checkout":1}', "{", '{"folders":[null]}']) {
      const world = await linked();
      world.writeRegistry("claims", []);
      writeFileSync(join(world.sharedDirectory, "journal-x"), content);
      const tickets = await world.open();
      await fails(tickets.note("T-1", "x"), "conflict");
      await tickets.validate({ fixDerived: true });
      await tickets.note("T-1", "x");
    }
  });

  it("a damaged journal of another checkout is left to that checkout", async () => {
    const world = await linked();
    world.writeRegistry("claims", []);
    const path = join(world.sharedDirectory, "journal-x");
    writeFileSync(path, JSON.stringify({ checkout: "/another/checkout/.git", folders: [null] }));
    const tickets = await world.open();
    await tickets.note("T-1", "x");
    await tickets.validate({ fixDerived: true });
    expect(existsSync(path)).toBe(true);
  });

  it("a line torn inside a character is completed from the journal", async () => {
    const world = await linked();
    await runProcess(world, { call: ["link", "T-1", { rel: "blocks", key: "T-2" }], stop: { after: "T-1/events.jsonl", how: "kill" } }).outcome;
    const name = readdirSync(world.sharedDirectory).find((n) => n.startsWith("journal")) as string;
    const path = join(world.sharedDirectory, name);
    // As if a person with an accent had written it, and the crash came earlier.
    writeFileSync(path, nodeFs.read(path).toString("utf8").replaceAll("Levente Kiss", "Anna Szabó"));
    const [first] = JSON.parse(nodeFs.read(path).toString("utf8")).folders;
    const own = Buffer.from(first.lines[0]);
    const kept = Buffer.from(`${world.lines("T-1").slice(0, -1).join("\n")}\n`);
    writeFileSync(world.path("tickets/T-1/events.jsonl"), Buffer.concat([kept, own.subarray(0, own.indexOf(Buffer.from("ó")) + 1)]));
    const tickets = await world.open();
    expect((await tickets.validate({ fixDerived: true })).diagnostics).toEqual([]);
    expect(world.lines("T-1").at(-1)).toBe(first.lines[0]);
  });

  it("on Windows waits up to a second for a reader to close the file (X5)", async () => {
    for (const [code, until, ok] of [["EPERM", 900, true], ["EBUSY", 1100, false]] as const) {
      const world = await World.create({ "T-1": {} });
      const seams = world.seams({
        platform: "win32",
        fs: {
          rename: (from, to) => {
            if (from.endsWith("T-1/.ticket.md.tix-tmp") && seams.clock.now() < NOW + until) throw failing(code);
            nodeFs.rename(from, to);
          },
        },
      });
      const before = world.snapshot();
      const moved = (await world.open({}, seams)).move("T-1", "in-review");
      if (ok) expect((await moved).ticket.status).toBe("in-review");
      else {
        await fails(moved, "io");
        expect(world.snapshot()).toEqual(before);
      }
    }
  });

  it("that was killed between two folders is completed by --fix-derived (X3)", async () => {
    const world = await linked();
    const killed = await runProcess(world, { call: ["link", "T-1", { rel: "blocks", key: "T-2" }], stop: { after: "T-1/events.jsonl", how: "kill" } }).outcome;
    expect(killed).toMatchObject({ code: "killed" });
    const journal = readdirSync(world.sharedDirectory).filter((n) => n.startsWith("journal"));
    expect(journal).toHaveLength(1);
    const written = JSON.parse(nodeFs.read(join(world.sharedDirectory, journal[0])).toString());

    const tickets = await world.open();
    const error = await fails(tickets.note("T-3", "x"), "conflict");
    expect(error.details).toMatchObject({ cause: "journal", journal: join(world.sharedDirectory, journal[0]) });

    const { paths } = await tickets.validate({ fixDerived: true });
    expect(paths).toEqual(["tickets/T-1/relations.md", "tickets/T-1/ticket.md", "tickets/T-2/events.jsonl", "tickets/T-2/relations.md", "tickets/T-2/ticket.md"]);
    expect(world.lines("T-2").at(-1)).toBe(written.folders[1].lines[0]);
    expect(readdirSync(world.sharedDirectory).filter((n) => n.startsWith("journal"))).toEqual([]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("completes an interrupted new ticket with its text and an interrupted duplicate with its reason", async () => {
    const world = await linked();
    await runProcess(world, { call: ["new", "Task", "Half", { parent: "T-3", description: "Kept." }], stop: { after: "T-4/events.jsonl", how: "kill" } }).outcome;
    const tickets = await world.open();
    await tickets.validate({ fixDerived: true });
    expect(await tickets.show("T-4")).toMatchObject({ title: "Half", parent: "T-3", description: "Kept." });
    await runProcess(world, { call: ["move", "T-1", "duplicate", { of: "T-2", reason: "same bug" }], stop: { after: "T-1/events.jsonl", how: "kill" } }).outcome;
    await tickets.validate({ fixDerived: true });
    expect((await tickets.show("T-1")).comments.map((c) => c.body)).toEqual(["same bug"]);
    expect((await tickets.show("T-2")).relations).toEqual([{ rel: "is_duplicated_by", key: "T-1" }]);
  });

  it("a sibling worktree ignores the journal, tree mode keeps it beside tickets/", async () => {
    const world = await linked();
    const second = join(world.base, "wt2");
    world.git("worktree", "add", "-q", second, "HEAD", "-b", "second");
    const stop = { after: "T-1/events.jsonl", how: "kill" } as const;
    await runProcess(world, { call: ["link", "T-1", { rel: "blocks", key: "T-2" }], stop }).outcome;
    expect(await runProcess(world, { root: second, call: ["note", "T-1", "x"] }).outcome).toMatchObject({ ok: true });

    const tree = await World.createTree({ "T-1": {}, "T-2": {} });
    await runProcess(tree, { mode: "tree", call: ["link", "T-1", { rel: "blocks", key: "T-2" }], stop }).outcome;
    expect(readdirSync(tree.root).filter((n) => n.startsWith(".tix-journal-"))).toHaveLength(1);
    const tickets = await tree.open();
    await fails(tickets.note("T-1", "x"), "conflict");
    await tickets.validate({ fixDerived: true });
    expect((await tickets.show("T-2")).relations).toEqual([{ rel: "is_blocked_by", key: "T-1" }]);
  });
});

describe("reads the lock-free way", () => {
  it("show, list and validate start no writer and leave no file", async () => {
    const world = await World.create({ "T-1": {} });
    const seams = world.seams();
    const tickets = await world.open({ lockTimeoutMs: Number.NaN }, seams);
    writeFileSync(world.path("tickets/.lock"), "");
    utimesSync(world.path("tickets/.lock"), NOW / 1000, NOW / 1000);
    await tickets.show("T-1");
    await tickets.list();
    await tickets.validate();
    expect(existsSync(world.sharedDirectory)).toBe(false);
    expect(commandLines(seams).filter((c) => /^(add|commit|push|checkout|update)/.test(c))).toEqual([]);
  });
});
