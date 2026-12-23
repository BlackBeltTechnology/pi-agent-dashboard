import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fails, rulesOf, type Seed, World } from "../../../test-support/world.js";
import { stateRank } from "../../format/index.js";
import { nodeFs } from "../seams.js";

const STATES = ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"];
const LEVENTE = "Levente Kiss";
const ANNA = "Anna Szabó";
const last = (world: World, key: string) => {
  const { id: _i, ts: _t, actor: _a, ...event } = world.events(key).at(-1);
  return event;
};
const codes = (warnings: { code: string }[]) => warnings.map((w) => w.code);

describe("move (E22, E23)", () => {
  it("goes from every state to every other, warning exactly when the rank falls", async () => {
    const world = await World.create({ "T-50": {} });
    const tickets = await world.open();
    let number = 100;
    for (const from of STATES) {
      for (const to of STATES) {
        const key = `T-${number++}`;
        world.seed({ [key]: { status: from } });
        const count = world.lines(key).length;
        const options = to === "duplicate" ? { of: "T-50", reason: "x" } : to === "not-planned" ? { reason: "x" } : {};
        const { ticket, warnings } = await tickets.move(key, to, from === to ? {} : options);
        expect(ticket.status).toBe(to);
        if (from === to) {
          expect([from, world.lines(key).length, warnings]).toEqual([from, count, []]);
          continue;
        }
        const backward = (stateRank(world.config, to) as number) < (stateRank(world.config, from) as number);
        expect([from, to, warnings]).toEqual([from, to, backward ? [{ code: "move-backward", key, from, to }] : []]);
        expect(world.events(key).find((e) => e.op === "move" && e.from === from && e.to === to)).toBeDefined();
      }
    }
    await fails(tickets.move("T-50", "shipped"), "unknown-value");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("knows no state names of its own", async () => {
    const world = await World.create({}, { config: (c) => {
      c.workflow = { states: ["open", "doing", "closed"], initial: "open", start: "doing", ready: "open", category: { open: "todo", doing: "in-progress", closed: "done" }, labels: {} };
      c.search_weights = [];
    } });
    const tickets = await world.open();
    const { key } = await tickets.new("Task", "X");
    expect((await tickets.claim(key)).ticket.status).toBe("doing");
    expect((await tickets.release(key)).ticket.status).toBe("open");
    expect((await tickets.move(key, "closed")).ticket.statusCategory).toBe("done");
  });

  const fresh = async (seed: Seed = { status: "in-progress" }) => {
    const world = await World.create({ "T-1": seed, "T-2": {} });
    return { world, tickets: await world.open() };
  };

  it.each([undefined, "", "   "])("not-planned with the reason %j succeeds with a warning and no comment", async (reason) => {
    const { world, tickets } = await fresh();
    const { warnings } = await tickets.move("T-1", "not-planned", reason === undefined ? {} : { reason });
    expect(warnings).toEqual([{ code: "reason-missing", key: "T-1", to: "not-planned" }]);
    expect(last(world, "T-1")).toEqual({ op: "move", from: "in-progress", to: "not-planned" });
    expect(world.exists("tickets/T-1/comments.md")).toBe(false);
  });

  it("records a reason as a comment", async () => {
    const { world, tickets } = await fresh();
    expect((await tickets.move("T-1", "not-planned", { reason: "superseded by T-2" })).warnings).toEqual([]);
    expect((await tickets.show("T-1")).comments).toEqual([expect.objectContaining({ author: LEVENTE, body: "superseded by T-2" })]);
    expect(last(world, "T-1").op).toBe("move");
  });

  it("done needs no reason; closed states are equal", async () => {
    const { tickets } = await fresh();
    expect((await tickets.move("T-1", "done")).warnings).toEqual([]);
    expect((await tickets.move("T-1", "not-planned")).warnings).toEqual([{ code: "reason-missing", key: "T-1", to: "not-planned" }]);
  });

  it("a duplicate links both tickets, or warns", async () => {
    const { world, tickets } = await fresh();
    expect((await tickets.move("T-1", "duplicate", { of: "T-2", reason: "same bug" })).warnings).toEqual([]);
    expect(world.front("T-1", "relations.md").duplicates).toEqual(["T-2"]);
    expect(world.front("T-2", "relations.md").is_duplicated_by).toEqual(["T-1"]);
    const second = await fresh();
    expect((await second.tickets.move("T-1", "duplicate", { reason: "same bug" })).warnings).toEqual([{ code: "duplicate-target-missing", key: "T-1" }]);
    expect(second.world.exists("tickets/T-1/relations.md")).toBe(false);
  });

  it("refuses a wrong original, resolution or name, and writes nothing", async () => {
    const { world, tickets } = await fresh();
    const before = world.snapshot();
    await fails(tickets.move("T-1", "done", { of: "T-2" }), "usage");
    await fails(tickets.move("T-1", "duplicate", { of: "T-404", reason: "x" }), "unknown-key");
    await fails(tickets.move("T-1", "not-planned", { reason: "x", resolution: "Bogus" }), "unknown-value");
    await fails(tickets.move("T-1", "todo", { resolution: "Fixed" }), "usage");
    expect(world.snapshot()).toEqual(before);
    expect((await tickets.move("T-1", "not-planned", { reason: "x", resolution: "Obsolete" })).ticket.resolution).toBe("Obsolete");
  });

  it("--of needs the fixed names duplicate and duplicates", async () => {
    const { world, tickets } = await fresh();
    world.editConfig((c) => (c.relations[1].retired = true));
    await fails(tickets.move("T-1", "duplicate", { of: "T-2", reason: "x" }), "unknown-value");
    world.editConfig((c) => {
      c.workflow.states[6] = { name: "twin", formerly: ["duplicate"] };
      c.workflow.category = { ...c.workflow.category, twin: "done" };
      delete c.workflow.category.duplicate;
      delete c.workflow.labels.duplicate;
    });
    await fails(tickets.move("T-1", "duplicate", { of: "T-2" }), "unknown-value");
    world.editConfig((c) => (c.workflow.states[6] = "twin"));
    await fails(tickets.move("T-1", "duplicate", { of: "T-2" }), "usage");
  });
});

describe("claim and release (E24, E75)", () => {
  const WT2 = (world: World) => join(world.base, "wt2");
  const claimed = async (seed: Seed) => {
    const world = await World.create({ "T-1": seed });
    return { world, tickets: await world.open(), before: world.snapshot() };
  };

  it.each<[string, Seed, object]>([
    ["todo, unassigned", {}, {}],
    ["backlog, own", { status: "backlog", assignee: LEVENTE }, {}],
    ["another person's, forced", { assignee: ANNA }, { force: true }],
    ["in review, confirmed", { status: "in-review" }, { backward: true }],
    ["closed with a resolution, confirmed", { status: "not-planned", resolution: "Obsolete" }, { backward: true }],
  ])("starts %s", async (_name, seed, options) => {
    const { world, tickets } = await claimed(seed);
    const { ticket, warnings } = await tickets.claim("T-1", options);
    expect(ticket).toMatchObject({ assignee: LEVENTE, status: "in-progress", resolution: "", resolved: "" });
    expect(warnings).toEqual([]);
    expect(world.registry("claims")).toEqual([{ key: "T-1", worktree: world.root, person: LEVENTE, ts: "2026-12-03T10:00:00.000Z" }]);
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("does nothing for the own ticket already started", async () => {
    const { world, tickets, before } = await claimed({ status: "in-progress", assignee: LEVENTE });
    await tickets.claim("T-1");
    expect(world.snapshot()).toEqual(before);
  });

  it("refuses a backward move, also when forced", async () => {
    for (const [seed, options] of [[{ status: "in-review" }, {}], [{ status: "in-review", assignee: ANNA }, { force: true }]] as const) {
      const { world, tickets, before } = await claimed(seed);
      const error = await fails(tickets.claim("T-1", options), "move-backward");
      expect(error.details).toEqual({ key: "T-1", from: "in-review", to: "in-progress" });
      expect(world.snapshot()).toEqual(before);
    }
  });

  it("refuses what belongs to somebody else", async () => {
    const { world, tickets, before } = await claimed({ assignee: ANNA });
    expect((await fails(tickets.claim("T-1"), "assigned-to-other")).details).toEqual({ key: "T-1", assignee: ANNA });
    await fails(tickets.release("T-1"), "assigned-to-other");
    expect(world.snapshot()).toEqual(before);

    const other = await claimed({});
    other.world.git("worktree", "add", "-q", WT2(other.world), "HEAD", "-b", "second");
    other.world.writeRegistry("claims", [{ key: "T-1", worktree: WT2(other.world), person: ANNA, ts: "2026-12-03T09:00:00Z" }]);
    const snapshot = other.world.snapshot();
    expect((await fails(other.tickets.claim("T-1"), "assigned-to-other")).details).toMatchObject({ worktree: WT2(other.world) });
    expect(other.world.snapshot()).toEqual(snapshot);
    expect((await other.tickets.claim("T-1", { force: true })).ticket.assignee).toBe(LEVENTE);
  });

  it("a forced claim takes over the registry entry of a ticket that is the writer's already", async () => {
    const { world, tickets } = await claimed({ status: "in-progress", assignee: LEVENTE });
    world.git("worktree", "add", "-q", WT2(world), "HEAD", "-b", "second");
    world.writeRegistry("claims", [{ key: "T-1", worktree: WT2(world), person: LEVENTE, ts: "2026-12-03T09:00:00Z" }]);
    await tickets.claim("T-1", { force: true });
    expect(world.registry("claims").map((c) => c.worktree)).toEqual([world.root]);
    await tickets.release("T-1");
  });

  it("writes no claim once another process has the registry", async () => {
    const { world, tickets: _ } = await claimed({ status: "in-progress", assignee: LEVENTE });
    world.git("worktree", "add", "-q", WT2(world), "HEAD", "-b", "second");
    world.writeRegistry("claims", [{ key: "T-1", worktree: WT2(world), person: ANNA, ts: "2026-12-03T09:00:00Z" }]);
    const seams = world.seams({
      fs: {
        read: (path) => {
          const bytes = nodeFs.read(path);
          if (path.endsWith("/claims")) nodeFs.write(join(world.sharedDirectory, "keys.lock"), '{"pid":1,"host":"other","started":"x","token":"theirs"}');
          return bytes;
        },
      },
    });
    const before = world.registry("claims");
    await fails((await world.open({}, seams)).claim("T-1", { force: true }), "lock-busy");
    expect(world.registry("claims")).toEqual(before);
  });

  it("release goes back to the start of the workflow, but reopens nothing", async () => {
    const { world, tickets } = await claimed({ status: "in-review", assignee: LEVENTE });
    world.writeRegistry("claims", [{ key: "T-1", worktree: world.root, person: LEVENTE, ts: "2026-12-03T09:00:00Z" }]);
    const { ticket, warnings } = await tickets.release("T-1");
    expect(ticket).toMatchObject({ assignee: "", status: "backlog" });
    expect(warnings).toEqual([]);
    expect(world.events("T-1").slice(-2)).toMatchObject([{ op: "assign", assignee: "" }, { op: "move", from: "in-review", to: "backlog" }]);
    expect(world.registry("claims")).toEqual([]);

    const closed = await claimed({ status: "done", assignee: LEVENTE });
    expect((await closed.tickets.release("T-1")).ticket).toMatchObject({ assignee: "", status: "done" });
    expect((await closed.tickets.validate()).diagnostics).toEqual([]);
  });
});

describe("next (E25, E26, E95)", () => {
  const ticket = (priority: string, rank: string, fields = {}): Seed => ({ static: { priority, rank, ...fields } });

  it("takes the first by priority, rank and key", async () => {
    const world = await World.create({
      "T-1": ticket("Low", "1000"),
      "T-2": ticket("High", "5000"),
      "T-3": ticket("High", "2000"),
      "T-4": ticket("", "1"),
      "T-5": ticket("High", ""),
      "T-9": ticket("Medium", "3000"),
      "T-10": ticket("Medium", "3000"),
      "T-6": ticket("High", "100", { components: "[ui]" }),
      "T-7": { status: "backlog", ...ticket("High", "1") },
      "T-8": { assignee: ANNA, ...ticket("High", "1") },
    });
    const tickets = await world.open();
    expect((await tickets.next({ component: "api" })).ticket).toBeNull();
    const order: (string | undefined)[] = [];
    for (;;) {
      const { ticket: taken, warnings } = await tickets.next();
      expect(warnings).toEqual([]);
      if (!taken) break;
      expect(taken).toMatchObject({ status: "in-progress", assignee: LEVENTE });
      order.push(taken.key);
    }
    expect(order).toEqual(["T-6", "T-3", "T-2", "T-5", "T-9", "T-10", "T-1", "T-4"]);
  });

  it("leaves claims of another worktree alone for a day", async () => {
    for (const [ts, exists, free] of [["2026-12-02T10:01:00Z", true, false], ["2026-12-02T09:59:00Z", true, true], ["2026-12-03T09:00:00Z", false, true]] as const) {
      const world = await World.create({ "T-1": {} });
      const other = join(world.base, "wt2");
      if (exists) world.git("worktree", "add", "-q", other, "HEAD", "-b", "second");
      world.writeRegistry("claims", [{ key: "T-1", worktree: other, person: ANNA, ts }]);
      const { ticket: taken } = await (await world.open()).next();
      expect([ts, taken?.key]).toEqual([ts, free ? "T-1" : undefined]);
      expect(world.registry("claims").map((c) => c.worktree)).toEqual([free ? world.root : other]);
    }
  });

  it("asks before it moves a ticket back", async () => {
    const world = await World.create({ "T-1": {} }, { config: (c) => {
      c.workflow.states = ["backlog", "in-progress", "todo", "in-review", "done", "not-planned", "duplicate"];
    } });
    const tickets = await world.open();
    const before = world.snapshot();
    expect((await fails(tickets.next(), "move-backward")).details).toEqual({ key: "T-1", from: "todo", to: "in-progress" });
    expect(world.snapshot()).toEqual(before);
    const { ticket: taken, warnings } = await tickets.next({ backward: true });
    expect(taken).toMatchObject({ key: "T-1", assignee: LEVENTE, status: "in-progress" });
    expect(codes(warnings)).toEqual([]);
    expect(world.registry("claims").map((c) => c.key)).toEqual(["T-1"]);
  });
});

describe("resolutions (E84, E86)", () => {
  const config = (c: { resolutions: unknown[]; workflow: { states: unknown[]; category: Record<string, string> } }) => {
    c.resolutions.push("Won't do");
    c.workflow.states.splice(3, 0, "on-hold");
    c.workflow.category["on-hold"] = "in-progress";
  };
  const obsolete: Seed = { status: "not-planned", resolution: "Obsolete" };
  const retire = (world: World) => world.editConfig((c) => {
    c.resolutions = c.resolutions.map((r: unknown) => (r === "Obsolete" ? { name: r, retired: true } : r));
  });
  const namesRetired = async (world: World) => rulesOf(await fails((await world.open()).validate(), "validation-failed"));

  it("are changed in place on a closed ticket", async () => {
    const world = await World.create({ "T-4": obsolete, "T-5": obsolete, "T-8": obsolete, "T-6": { status: "done", resolution: "Fixed" }, "T-7": { status: "in-progress" } }, { config });
    const tickets = await world.open();
    const wont = { op: "move", from: "not-planned", to: "not-planned", resolution: "Won't do" };
    // (a) and (b)
    expect((await tickets.move("T-4", "not-planned", { resolution: "Won't do", reason: "still valid, not doing it" })).ticket).toMatchObject({ resolution: "Won't do", resolved: "2026-12-01" });
    expect(last(world, "T-4")).toEqual(wont);
    expect(codes((await tickets.move("T-8", "not-planned", { resolution: "Won't do" })).warnings)).toEqual(["reason-missing"]);
    expect(world.exists("tickets/T-8/comments.md")).toBe(false);
    // (c), (c2), (e): nothing to change
    const settled = world.snapshot();
    for (const reason of ["x", undefined]) expect((await tickets.move("T-4", "not-planned", { resolution: "Won't do", ...(reason ? { reason } : {}) })).warnings).toEqual([]);
    await tickets.move("T-7", "in-progress", { resolution: "Fixed", reason: "x" });
    expect(world.snapshot()).toEqual(settled);
    // (d), (g)
    expect((await tickets.move("T-6", "done", { resolution: "Obsolete" })).ticket).toMatchObject({ resolution: "Obsolete", resolved: "2026-12-01" });
    await fails(tickets.move("T-4", "not-planned", { resolution: "Nope", reason: "x" }), "unknown-value");
    expect((await tickets.validate()).diagnostics).toEqual([]);
    // (h) to (k)
    retire(world);
    expect(await namesRetired(world)).toEqual(["name-retired T-5/ticket.md", "name-retired T-6/ticket.md"]);
    await tickets.move("T-5", "not-planned", { resolution: "Won't do", reason: "retired value" });
    await tickets.move("T-6", "done", { resolution: "Fixed" });
    expect((await fails(tickets.move("T-4", "not-planned", { resolution: "Obsolete", reason: "x" }), "unknown-value")).message).toContain("Obsolete");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });

  it("that are retired are left with the state", async () => {
    const world = await World.create({ "T-4": obsolete, "T-5": obsolete, "T-6": obsolete, "T-8": obsolete, "T-9": { status: "done", resolution: "Obsolete" }, "T-7": { status: "not-planned", resolution: "Fixed" } }, { config });
    retire(world);
    world.editConfig((c) => (c.workflow.states[3] = { name: "on-hold", retired: true }));
    expect(await namesRetired(world)).toEqual(["T-4", "T-5", "T-6", "T-8", "T-9"].map((k) => `name-retired ${k}/ticket.md`));
    const tickets = await world.open();
    const { ticket, warnings } = await tickets.move("T-4", "todo");
    expect(ticket).toMatchObject({ resolution: "", resolved: "", statusCategory: "todo" });
    expect(codes(warnings)).toEqual(["move-backward"]);
    await tickets.move("T-5", "in-review");
    expect((await fails(tickets.move("T-6", "on-hold"), "unknown-value")).message).toContain("on-hold");
    const count = world.lines("T-8").length;
    await tickets.move("T-8", "not-planned");
    expect(world.lines("T-8")).toHaveLength(count);
    expect((await tickets.move("T-9", "not-planned", { reason: "retired value", resolution: "Won't do" })).ticket.resolved).toBe("2026-12-01");
    await tickets.move("T-7", "todo");
    expect(await namesRetired(world)).toEqual(["name-retired T-6/ticket.md", "name-retired T-8/ticket.md"]);
  });
});
