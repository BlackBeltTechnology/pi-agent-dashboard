import { mkdirSync, renameSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { fails, type Seed, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";
import type { BoardResult, Tickets } from "../types.js";

const SECRET = "hunter2";
const comments = (n: number): string => Array.from({ length: n }, (_, i) => `### 2026-12-02 10:0${i} · Anna Szabó · c-${i + 1}\n\nText ${i}.\n`).join("\n");

/** Move an entry out of the tree and leave a symlink to it. */
function link(world: World, path: string): void {
  const outside = join(world.base, "outside", path.replaceAll("/", "_"));
  mkdirSync(join(outside, ".."), { recursive: true });
  renameSync(world.path(path), outside);
  symlinkSync(outside, world.path(path));
}

/** Records without their counts are the entries of `list`. */
async function sameAsList(tickets: Tickets): Promise<BoardResult> {
  const result = await tickets.board();
  expect(result.tickets.map(({ relationCount: _r, commentCount: _c, ...summary }) => summary)).toEqual((await tickets.list()).tickets);
  return result;
}

describe("records", () => {
  it("count relations and comments, in key order, and nothing is written (B1, B3)", async () => {
    const world = await World.createTree({
      "T-10": {},
      "T-2": {
        links: { parent: ["T-10"], blocks: ["T-10"] },
        events: [{ op: "link", pr: "https://github.com/o/r/pull/7" }, { op: "link", change: "fix-x", path: "openspec/changes/fix-x" }],
        comments: comments(3),
      },
      "T-3": { links: { child: ["T-2", "T-10"], relates_to: ["T-2"] } },
    });
    const seams = world.seams();
    const before = world.snapshot({ locks: true });
    // No identity: `board` is a read.
    const result = await (await world.open({ identity: undefined }, seams)).board();
    expect(result.tickets.map((t) => [t.key, t.relationCount, t.commentCount])).toEqual([["T-2", 2, 3], ["T-3", 3, 0], ["T-10", 0, 0]]);
    expect([result.unreadable, result.missing]).toEqual([[], []]);
    expect(seams.reads.filter((path) => path.endsWith("events.jsonl"))).toEqual([]);
    expect(seams.calls).toEqual([]);
    expect(world.snapshot({ locks: true })).toEqual(before);
  });

  it("say what list says, former, retired and unknown names included (B2)", async () => {
    const world = await World.create({
      "T-1": { status: "in-review", static: { type: "Task", priority: "High" } },
      "T-2": { status: "todo", static: { type: "Bug", priority: "Low" } },
      "T-3": { status: "in-progress" },
      "T-4": {},
      "T-5": { static: { rank: "7", labels: "[a, b]" }, assignee: "Anna Szabó" },
    });
    world.replace("tickets/T-3/ticket.md", "status: in-progress", "status: nowhere");
    world.replace("tickets/T-4/ticket.md", "key: T-4\n", "key: T-4\nforeign: x\n");
    world.editConfig((c) => {
      c.workflow.states = ["backlog", { name: "todo", retired: true }, "ready", "in-progress", { name: "review", formerly: ["in-review"] }, "done", "not-planned", "duplicate"];
      c.workflow.ready = "ready";
      c.workflow.category = { ...c.workflow.category, ready: "todo", review: "in-progress" };
      delete c.workflow.category["in-review"];
      delete c.workflow.labels;
      c.types = [{ name: "Work", formerly: ["Task"] }, { name: "Bug", retired: true }, "Epic"];
      c.priorities = [{ name: "P1", formerly: ["High"] }, "Medium", { name: "Low", retired: true }];
    });
    const { tickets, unreadable, config } = await sameAsList(await world.open());
    expect(unreadable).toEqual([]);
    expect(tickets.map((t) => [t.key, t.status, t.type, t.priority])).toEqual([
      ["T-1", "in-review", "Task", "High"],
      ["T-2", "todo", "Bug", "Low"],
      ["T-3", "nowhere", "Task", ""],
      ["T-4", "todo", "Task", ""],
      ["T-5", "todo", "Task", ""],
    ]);
    expect(config.formerNames).toEqual({ status: { "in-review": "review" }, type: { Task: "Work" }, priority: { High: "P1" } });
    expect(config.priorities).toEqual(["P1", "Medium"]);
  });

  it("follow the keys the repo binds to a role (B4)", async () => {
    const world = await World.create({ "T-1": { static: { priority: "High" } } });
    world.editSchema("ticket", (s) => {
      s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === "priority" ? ["severity", { ...(v as object), formerly: ["priority"] }] : [k, v])));
      s.required = s.required.map((k: string) => (k === "priority" ? "severity" : k));
    });
    world.editConfig((c) => (c.key_roles = { priority: "severity" }));
    world.replace("tickets/T-1/ticket.md", "priority: High", "severity: Medium");
    expect((await sameAsList(await world.open())).tickets[0].priority).toBe("Medium");
  });
});

describe("the config (B5)", () => {
  const config = async (edit?: (c: any) => void) => (await (await World.create({}, { origin: false, ...(edit ? { config: edit } : {}) })).open()).board().then((b) => b.config);

  it("is that of the workflow", async () => {
    expect(await config()).toEqual({
      states: [
        { name: "backlog", category: "todo" },
        { name: "todo", category: "todo" },
        { name: "in-progress", category: "in-progress" },
        { name: "in-review", category: "in-progress" },
        { name: "done", category: "done" },
        { name: "not-planned", category: "done" },
        { name: "duplicate", category: "done" },
      ],
      initial: "backlog",
      start: "in-progress",
      ready: "todo",
      labels: { backlog: "Backlog", todo: "Todo", "in-progress": "In progress", "in-review": "In review", done: "Done", "not-planned": "Not planned", duplicate: "Duplicate" },
      // Every `done` state ranks as the first one.
      stateRank: { backlog: 0, todo: 1, "in-progress": 2, "in-review": 3, done: 4, "not-planned": 4, duplicate: 4 },
      priorities: ["High", "Medium", "Low"],
      formerNames: { status: {}, type: {}, priority: {} },
    });
  });

  it("leaves retired names out", async () => {
    const found = await config((c) => {
      c.workflow.states.splice(1, 0, { name: "blocked", formerly: ["stuck"], retired: true });
      c.workflow.category.blocked = "todo";
      delete c.workflow.labels;
    });
    expect(found.states.map((s) => s.name)).not.toContain("blocked");
    expect(found.stateRank).toMatchObject({ backlog: 0, todo: 2 });
    expect(Object.keys(found.stateRank)).not.toContain("blocked");
    expect(found.formerNames.status).toEqual({});
    expect(found).not.toHaveProperty("labels");
  });
});

describe("a config that cannot be used (B6)", () => {
  it.each<[string, (w: World) => void, string]>([
    ["no YAML", (w) => w.write("tickets/config.yaml", "a: ["), "config-unparseable"],
    ["a missing schema", (w) => rmSync(w.path("tickets/.schema/config.json")), "config-schema-unusable"],
    ["a schema with a pattern", (w) => w.editSchema("config", (s) => (s.properties.prefix.pattern = "^T")), "config-schema-unusable"],
    ["a config its schema refuses", (w) => w.editConfig((c) => (c.extra = 1)), "config-invalid"],
  ])("stops the read: %s", async (_name, damage, cause) => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    damage(world);
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const error = await fails(tickets.board(), "validation-failed");
    expect(error.details.cause).toBe(cause);
    expect(error.details).toEqual((await fails(tickets.search("x"), "validation-failed")).details);
    expect(seams.reads.filter((path) => path.includes("/T-1/"))).toEqual([]);
  });
});

describe("unreadable tickets", () => {
  it("are named with a reason that quotes nothing, and leave the others alone (B7)", async () => {
    const all: Seed = { links: { blocks: ["T-1"] }, comments: comments(1) };
    const world = await World.create(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`T-${i + 1}`, all])), { origin: false });
    const path = (n: number, name = "ticket.md") => `tickets/T-${n}/${name}`;
    world.replace(path(2), "title: ", `title: "${SECRET}" x`);
    world.replace(path(3, "relations.md"), "key: T-3", `key: T-3\n${SECRET}: a\n${SECRET}: b`);
    world.replace(path(4, "comments.md"), "count: 1", `count: 1\n${SECRET} without a colon`);
    link(world, path(6));
    link(world, "tickets/T-7");
    rmSync(world.path(path(8)));
    mkdirSync(world.path(path(8)));
    world.replace(path(9), "title: ", `title: null\n${SECRET}: `);
    world.write(path(10), SECRET);
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const { tickets: found, unreadable } = await tickets.board();
    expect(found.map((t) => t.key)).toEqual(["T-1", "T-5", "T-11", "T-12"]);
    expect(unreadable.map((u) => u.key)).toEqual((await tickets.list()).warnings.map((w) => w.key));
    expect(unreadable).toEqual([
      { key: "T-2", reason: expect.stringMatching(/^tickets\/T-2\/ticket\.md, line \d+: the frontmatter holds/) },
      { key: "T-3", reason: expect.stringMatching(/^tickets\/T-3\/relations\.md, line \d+: the frontmatter/) },
      { key: "T-4", reason: expect.stringMatching(/^tickets\/T-4\/comments\.md, line \d+: the frontmatter/) },
      { key: "T-6", reason: expect.stringContaining("symlink") },
      { key: "T-7", reason: expect.stringContaining("symlink") },
      { key: "T-8", reason: expect.stringContaining("no regular file") },
      { key: "T-9", reason: expect.stringMatching(/^tickets\/T-9\/ticket\.md, line \d+: the frontmatter holds a value/) },
      { key: "T-10", reason: expect.stringContaining("does not start with") },
    ]);
    expect(JSON.stringify(unreadable)).not.toContain(SECRET);
    expect(seams.reads.filter((read) => read.includes("/outside/") || read.endsWith("/T-6/ticket.md") || read.includes("/T-7/"))).toEqual([]);
  });

  it("include one the system does not let us read, and asking for its key gives the same (B7)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} }, { origin: false });
    const readAsync = (path: string): Promise<Buffer> =>
      path.endsWith("/T-2/ticket.md") ? Promise.reject(Object.assign(new Error(`EACCES: permission denied, open '${path}'`), { code: "EACCES" })) : nodeFs.readAsync(path);
    const tickets = await world.open({}, world.seams({ fs: { readAsync } }));
    const unreadable = [{ key: "T-2", reason: "tickets/T-2 cannot be read (EACCES)" }];
    const result = await tickets.board();
    expect([result.tickets.map((t) => t.key), result.unreadable]).toEqual([["T-1"], unreadable]);
    expect((await tickets.board({ keys: ["T-2"] })).unreadable).toEqual(unreadable);
    // `list` keeps failing as a whole.
    await fails(tickets.list(), "io");
  });

  it("do not hide that the system is out of files", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} }, { origin: false });
    const readAsync = () => Promise.reject(Object.assign(new Error("too many open files"), { code: "EMFILE" }));
    const error = await fails((await world.open({}, world.seams({ fs: { readAsync } }))).board(), "io");
    expect(error.details.errno).toBe("EMFILE");
  });

  it("do not include one that was read during a write (B8)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} }, { origin: false });
    let reads = 0;
    const readAsync = async (path: string): Promise<Buffer> => {
      const bytes = await nodeFs.readAsync(path);
      return path.endsWith("/T-1/ticket.md") && ++reads === 1 ? bytes.subarray(0, 30) : bytes;
    };
    const { tickets, unreadable } = await (await world.open({}, world.seams({ fs: { readAsync } }))).board();
    expect([tickets.map((t) => t.key), unreadable, reads]).toEqual([["T-1", "T-2"], [], 2]);
  });

  it("do not depend on the repo's ticket schema (B9)", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} }, { origin: false });
    world.editSchema("ticket", (s) => (s.additionalProperties = true));
    const { tickets, unreadable } = await sameAsList(await world.open());
    expect([tickets.length, unreadable]).toEqual([2, []]);
  });
});

describe("by keys (B10)", () => {
  it("reads those tickets only", async () => {
    const world = await World.create(Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`T-${i + 1}`, {}])), { origin: false });
    link(world, "tickets/T-9");
    const seams = world.seams();
    const tickets = await world.open({}, seams);
    const all = await tickets.board();
    seams.reads.length = 0;
    const some = await tickets.board({ keys: ["T-20", "T-99", "T-3", "T-20", "T-9", "T-50"] });
    expect(some.tickets).toEqual(all.tickets.filter((t) => ["T-3", "T-20"].includes(t.key)));
    expect(some.config).toEqual(all.config);
    expect(some.unreadable).toEqual(all.unreadable);
    expect(some.missing).toEqual(["T-50", "T-99"]);
    const folders = seams.reads.flatMap((path) => /\/tickets\/([^/]+)\//.exec(path)?.[1] ?? []);
    expect([...new Set(folders)].sort()).toEqual([".schema", "T-20", "T-3"]);

    seams.reads.length = 0;
    expect(await tickets.board({ keys: [] })).toEqual({ config: all.config, tickets: [], unreadable: [], missing: [] });
    expect(seams.reads.filter((path) => /\/T-\d+\//.test(path))).toEqual([]);
  });

  it("refuses what is no list of keys", async () => {
    const world = await World.create({ "T-1": {} }, { origin: false });
    const tickets = await world.open();
    for (const keys of [["../x"], ["t-1"], [1], new Array(1), "T-1", null]) await fails(tickets.board({ keys } as object), "usage");
    await fails(tickets.board({ key: ["T-1"] } as object), "usage");
  });
});
