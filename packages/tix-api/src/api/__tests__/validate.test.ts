import { utimesSync, writeFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { describe, expect, it } from "vitest";
import { NOW } from "../../../test-support/fakes.js";
import { event, fails, rulesOf, World } from "../../../test-support/world.js";
import { create } from "../../format/__tests__/helpers/fixture.js";

const BASE = "origin/develop";

describe("validate (E47, E48, E49)", () => {
  it("checks new files, ignores its own, and can look at one ticket", async () => {
    for (const make of [World.create, World.createTree]) {
      const world = await make({ "T-1": {} });
      const tickets = await world.open();
      const { key } = await tickets.new("Task", "X");
      world.replace(`tickets/${key}/ticket.md`, "status: backlog", "status: backlog\n  bad");
      world.write("tickets/T-1/.ticket.md.tix-tmp", "x");
      const error = await fails(tickets.validate(), "validation-failed");
      expect(new Set(error.details.diagnostics?.map((d) => d.file))).toEqual(new Set([`tickets/${key}/ticket.md`]));
      expect((await tickets.validate({ key: "T-1" })).diagnostics).toEqual([]);
      await fails(tickets.validate({ key }), "validation-failed");
      await fails(tickets.validate({ key: "T-77" }), "unknown-key");
    }
  });

  it("needs a base it can compare with", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open();
    expect((await fails(tickets.validate({ base: "origin/no-such-branch" }), "usage")).message).toContain("origin/no-such-branch");
    world.git("checkout", "-q", "--orphan", "other");
    world.commit("unrelated");
    expect((await fails(tickets.validate({ base: BASE }), "usage")).message).toContain(BASE);
  });

  it("finds a key that is another ticket on the base (E48 c)", async () => {
    const world = await World.create({ "T-1": {} });
    world.git("switch", "-qc", "feature");
    world.git("switch", "-q", "develop");
    world.seed({ "T-43": {} });
    world.push("theirs");
    world.git("switch", "-q", "feature");
    world.seed({ "T-43": {} });
    world.commit("ours");
    expect(rulesOf(await fails((await world.open()).validate({ base: BASE }), "validation-failed"))).toEqual(["key-collision T-43/events.jsonl"]);
  });

  const variants: [string, (world: World) => void, string[]][] = [
    ["a new required key, on every ticket at once", (w) => w.editSchema("ticket", (s) => { s.properties.team = { type: "string" }; s.required.push("team"); }), ["T-1", "T-2", "T-3"].map((k) => `schema-missing-key ${k}/ticket.md`)],
    ["a binding with an unknown key", (w) => w.write("tickets/.frontmatter.yaml", `${w.read("tickets/.frontmatter.yaml")}extra: 1\n`), ["schema-unknown-key .frontmatter.yaml"]],
    ["an open schema", (w) => w.editSchema("ticket", (s) => (s.additionalProperties = true)), ["meta-schema .schema/ticket.json"]],
    ["a file of another version", (w) => w.write("tickets/.schema/ticket@1.json", "{}"), ["layout-unexpected-file .schema/ticket@1.json"]],
    ["a missing schema", (w) => w.git("rm", "-q", "tickets/.schema/event.json"), ["schema-file-missing .schema/event.json"]],
  ];
  it.each(variants)("reports %s (E49)", async (_name, change, expected) => {
    const world = await World.create({ "T-1": {}, "T-2": {}, "T-3": {} });
    change(world);
    expect(rulesOf(await fails((await world.open()).validate(), "validation-failed"))).toEqual(expected);
  });
});

describe("the workflow of the config (E87)", () => {
  it.each<[string, (w: any) => void, string]>([
    ["transitions", (w) => (w.transitions = [{ from: "todo", to: "done" }]), "transitions"],
    ["retired transitions", (w) => (w.retired_transitions = []), "retired_transitions"],
    ["no start", (w) => delete w.start, "start"],
    ["a start of another category", (w) => (w.start = "todo"), "start"],
    ["no ready", (w) => delete w.ready, "ready"],
    ["a ready of another category", (w) => (w.ready = "in-review"), "ready"],
    ["an unknown start", (w) => (w.start = "on-hold"), "start"],
  ])("%s is an error", async (_name, edit, named) => {
    const world = await World.create({ "T-1": {} });
    world.editConfig((c) => edit(c.workflow));
    const { details } = await fails((await world.open()).validate(), "validation-failed");
    expect(details.diagnostics?.some((d) => d.file === "tickets/config.yaml" && d.message.includes(named))).toBe(true);
  });
});

describe("what a branch may change (E50, E79, E80)", () => {
  it("warns about the LFS server, its filter and its lines", async () => {
    const lfs = (...args: string[]) => (w: World) => void w.git("config", "-f", ".lfsconfig", ...args);
    const cases: [(w: World) => void, object[]][] = [
      [lfs("lfs.url", "https://evil.example.com/x"), [{ file: ".lfsconfig", setting: "url" }]],
      [lfs("lfs.fetchexclude", "other/**"), [{ file: ".lfsconfig", setting: "fetchexclude" }]],
      [(w) => w.replace(".gitattributes", /^tickets\/\*\/attachments.*\n/m, ""), [{ file: ".gitattributes" }]],
      [(w) => w.write(".gitattributes", `${w.read(".gitattributes")}*.psd filter=lfs\n`), []],
    ];
    for (const [change, expected] of cases) {
      const world = await World.create({ "T-1": {} });
      world.git("switch", "-qc", "feature");
      change(world);
      world.commit();
      const { warnings } = await (await world.open()).validate({ base: BASE });
      expect(warnings).toEqual(expected.map((e) => expect.objectContaining({ code: "lfs-config-changed", ...e })));
    }
  });

  it("accepts an import only when asked to", async () => {
    const world = await World.create({}, { config: (c) => (c.local_prefixes = ["JNG"]) });
    world.git("switch", "-qc", "import");
    world.seed({ "JNG-10": { create: { src: "jira" } } });
    world.commit();
    const tickets = await world.open();
    expect(rulesOf(await fails(tickets.validate({ base: BASE }), "validation-failed"))).toEqual(["import-not-allowed JNG-10"]);
    expect((await tickets.validate({ base: BASE, allowImport: true })).diagnostics).toEqual([]);
  });

  it("folds an imported ticket from a renamed initial state", async () => {
    const world = await World.create({}, { config: (c) => (c.local_prefixes = ["JNG"]) });
    world.seed({ "JNG-5": { static: { imported_from: "https://jira.example.com/browse/JNG-5", created: "2026-11-01" } } });
    // No create and no move: the state is the initial one.
    world.write("tickets/JNG-5/events.jsonl", event({ op: "assign", assignee: "Levente Kiss", src: "jira" }));
    const tickets = await world.open();
    await tickets.validate({ fixDerived: true });
    world.push("import");
    world.git("switch", "-qc", "feature");
    world.editConfig((c) => {
      c.workflow.states[0] = { name: "open", formerly: ["backlog"] };
      c.workflow.initial = "open";
      c.workflow.category = { open: "todo", ...c.workflow.category };
      delete c.workflow.category.backlog;
      delete c.workflow.labels.backlog;
    });
    await tickets.validate({ fix: true });
    expect(world.front("JNG-5").status).toBe("open");
    world.commit();
    expect((await tickets.validate({ base: BASE })).diagnostics).toEqual([]);
  });

  it("compares with the tip while it is being merged", async () => {
    const world = await World.create({ "T-1": {} }, { config: (c) => (c.local_prefixes = ["JNG"]) });
    world.git("switch", "-qc", "feature");
    world.write("x", "x");
    world.commit("ours");
    world.git("switch", "-q", "develop");
    world.seed({ "JNG-10": { create: { src: "jira" } } });
    world.push("an import on develop");
    world.git("switch", "-q", "feature");
    world.git("merge", "-q", "--no-commit", BASE);
    expect((await (await world.open()).validate({ base: BASE })).diagnostics).toEqual([]);
  });

  it("blames a branch that merged the base for its own stale move only", async () => {
    const world = await World.create({ "T-1": {} });
    world.git("switch", "-qc", "feature");
    world.git("switch", "-q", "develop");
    const theirs = world.read("tickets/T-1/events.jsonl") + event({ op: "move", from: "todo", to: "not-planned", ts: "2026-12-02T10:00:00Z" });
    world.write("tickets/T-1/events.jsonl", theirs);
    const tickets = await world.open();
    await tickets.validate({ fixDerived: true });
    world.push("theirs");
    world.git("switch", "-q", "feature");
    world.git("merge", "-q", "--no-ff", "-m", "merge", BASE);
    const own = event({ op: "move", from: "todo", to: "in-progress", ts: "2026-12-02T11:00:00Z" });
    world.write("tickets/T-1/events.jsonl", theirs + own);
    await tickets.validate({ fixDerived: true });
    const { details } = await fails(tickets.validate({ base: BASE }), "validation-failed");
    expect(details.diagnostics).toEqual([expect.objectContaining({ rule: "move-from-stale", eventId: JSON.parse(own).id })]);
  });
});

describe("--fix-derived (E51, E52, E53)", () => {
  const TEMPORARY = "tickets/T-1/.ticket.md.tix-tmp";
  const age = (world: World, path: string, ms: number) => utimesSync(isAbsolute(path) ? path : world.path(path), (NOW - ms) / 1000, (NOW - ms) / 1000);

  it("completes an interrupted write", async () => {
    const world = await World.create({ "T-1": { status: "in-progress" } });
    world.write("tickets/T-1/events.jsonl", world.read("tickets/T-1/events.jsonl") + event({ op: "move", from: "in-progress", to: "in-review" }));
    world.write(TEMPORARY, "x");
    age(world, TEMPORARY, 300_000);
    const result = await (await world.open()).validate({ fixDerived: true });
    expect(result).toMatchObject({ diagnostics: [], paths: ["tickets/T-1/ticket.md"] });
    expect([world.front("T-1").status, world.exists(TEMPORARY)]).toEqual(["in-review", false]);
  });

  it("adds a missing newline, and drops a torn line only when named", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const tickets = await world.open();
    const text = world.read("tickets/T-1/events.jsonl");
    world.write("tickets/T-1/events.jsonl", text.trimEnd());
    await tickets.validate({ fixDerived: true });
    expect(world.read("tickets/T-1/events.jsonl")).toBe(text);

    const torn = `${text}{"id":"e-`;
    world.write("tickets/T-1/events.jsonl", torn);
    for (const dropTornLine of [[], ["T-2"]]) {
      expect(rulesOf(await fails(tickets.validate({ fixDerived: true, dropTornLine }), "validation-failed"))).toContain("event-parse T-1/events.jsonl");
      expect(world.read("tickets/T-1/events.jsonl")).toBe(torn);
    }
    await tickets.validate({ fixDerived: true, dropTornLine: ["T-1"] });
    expect(world.read("tickets/T-1/events.jsonl")).toBe(text);
    await fails(tickets.validate({ dropTornLine: ["T-1"] }), "usage");
  });

  it("removes only leftovers that are old enough", async () => {
    const world = await World.create({ "T-1": {}, "T-2": {} });
    const second = "tickets/T-2/.ticket.md.tix-tmp";
    for (const [path, ms] of [[TEMPORARY, 119_000], [second, 120_000]] as const) {
      world.write(path, "x");
      age(world, path, ms);
    }
    world.writeRegistry("claims", []);
    const HOUR = 3_600_000;
    const broken = (name: string) => join(world.sharedDirectory, `broken-${name}`);
    for (const [name, ms] of [["aaa", 24 * HOUR - 60_000], ["bbb", 24 * HOUR + 60_000]] as const) {
      writeFileSync(broken(name), "x");
      age(world, broken(name), ms);
    }
    await (await world.open()).validate({ fixDerived: true });
    expect([world.exists(TEMPORARY), world.exists(second), world.exists(".git/tix/broken-aaa"), world.exists(".git/tix/broken-bbb")]).toEqual([true, false, true, false]);
  });

  it("completes what a producer wrote, once", async () => {
    const world = await World.createTree({});
    const instant = "2026-11-01T10:00:00Z";
    const line = (id: string, fields: object) => `${JSON.stringify({ id, ts: instant, actor: "Levente Kiss", ...fields })}\n`;
    const sources = (key: string) => `---\nschema: ticket\nkey: ${key}\ntitle: Ticket ${key}\ntype: Task\npriority: High\ncomponents: []\nreferenced_modules: []\nlabels: [x]\nfix_versions: []\nrank:\nreporter: Levente Kiss\n---\nText of ${key}.\n`;
    world.write("tickets/T-1/ticket.md", sources("T-1"));
    world.write("tickets/T-2/ticket.md", sources("T-2"));
    world.write("tickets/T-1/events.jsonl", [line("AAAAA1", create("backlog")), line("AAAAA2", { op: "link", rel: "parent", key: "T-2" }), line("AAAAA3", { op: "link", rel: "blocks", key: "T-2" })].join(""));
    world.write("tickets/T-2/events.jsonl", [line("BBBBB1", create("backlog")), line("BBBBB2", { op: "link", rel: "child", key: "T-1" }), line("BBBBB3", { op: "link", rel: "is_blocked_by", key: "T-1" })].join(""));
    world.write("tickets/T-1/comments.md", "### 2026-11-02 10:00 · Anna Szabó · n-AAAAAA\nthemes: decision\n\nWe decided.\n\n### 2026-11-03 10:00 · Levente Kiss · n-BBBBBB\n\nOk.\n");
    world.write("tickets/T-1/attachments.md", "| id | file | location | size | type | sha256 | author | created |\n|---|---|---|---|---|---|---|---|\n| 1 | s.pdf | https://example.com/s.pdf |  | application/pdf |  | Anna Szabó | 2026-11-04T10:00:00Z |\n");
    const tickets = await world.open();
    await tickets.validate({ fixDerived: true });
    expect(world.read("tickets/T-1/ticket.md")).toBe(
      '---\nschema: ticket\nkey: T-1\ntitle: Ticket T-1\ntype: Task\npriority: High\ncomponents: []\nreferenced_modules: []\nlabels: [x]\ntags: ["label:x"]\nfix_versions: []\nrank:\nreporter: Levente Kiss\ncreated: 2026-11-01\nparent: T-2\nstatus: backlog\nstatus_category: todo\nresolution:\nassignee:\nupdated: 2026-11-04\nresolved:\n---\n# Ticket T-1\n\nCreated 2026-11-01T10:00:00Z · Updated 2026-11-04T10:00:00Z\nParent: [T-2](../T-2/ticket.md)\n\nText of T-1.\n',
    );
    expect(world.front("T-1", "comments.md")).toEqual({ schema: "comments", key: "T-1", title: "Comments on T-1", count: 2, authors: ["Anna Szabó", "Levente Kiss"], themes: ["decision"], tags: ["theme:decision"], first: "2026-11-02", last: "2026-11-03" });
    expect(world.front("T-1", "attachments.md")).toEqual({ schema: "attachments", key: "T-1", count: 1, mimes: ["application/pdf"], total_bytes: 0 });
    expect(world.front("T-2", "relations.md")).toMatchObject({ children: ["T-1"], is_blocked_by: ["T-1"] });
    expect((await tickets.validate()).diagnostics).toEqual([]);
    const before = world.snapshot();
    expect((await tickets.validate({ fixDerived: true })).paths).toEqual([]);
    expect(world.snapshot()).toEqual(before);
  });
});

describe("imported tickets (E78)", () => {
  it("move like any other", async () => {
    const world = await World.create({}, { config: (c) => {
      c.local_prefixes = ["JNG"];
      c.workflow.states.splice(3, 0, "on-hold");
      c.workflow.category["on-hold"] = "in-progress";
    } });
    world.seed({ "JNG-77": { create: { src: "jira" }, status: "not-planned" }, "JNG-78": { create: { src: "jira" }, status: "on-hold" }, "T-1": { status: "not-planned" } });
    world.editConfig((c) => (c.workflow.states[3] = { name: "on-hold", retired: true }));
    const tickets = await world.open();
    for (const key of ["JNG-77", "T-1"]) {
      expect((await tickets.move(key, "in-review")).warnings).toEqual([{ code: "move-backward", key, from: "not-planned", to: "in-review" }]);
      expect(world.events(key).at(-1)).toEqual({ id: expect.any(String), ts: expect.any(String), actor: "Levente Kiss", op: "move", from: "not-planned", to: "in-review" });
      expect((await tickets.validate({ key })).diagnostics).toEqual([]);
    }
    const before = world.snapshot();
    await fails(tickets.move("JNG-78", "on-hold"), "unknown-value");
    expect(world.snapshot()).toEqual(before);
    await tickets.move("JNG-78", "in-review");
    expect((await tickets.validate()).diagnostics).toEqual([]);
  });
});
