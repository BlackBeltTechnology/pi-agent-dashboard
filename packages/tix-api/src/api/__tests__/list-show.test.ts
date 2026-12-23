import { describe, expect, it } from "vitest";
import { NOW, realClock } from "../../../test-support/fakes.js";
import { runProcess } from "../../../test-support/processes.js";
import { event, fails, rulesOf, World } from "../../../test-support/world.js";
import { nodeFs } from "../seams.js";
import type { FilterField, TicketFilter } from "../types.js";

const keys = (list: { key: string }[]): string[] => list.map((t) => t.key);

describe("list (E17)", () => {
  it("filters by each option", async () => {
    const world = await World.create({
      "T-1": { assignee: "Levente Kiss", static: { referenced_modules: "[judo-tatami]", components: "[api]" }, comments: "### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\nthemes: decision\n\nWe decided.\n" },
      "T-2": { static: { referenced_modules: "[judo-core]" } },
      "T-3": { status: "in-progress", static: { referenced_modules: "[judo-tatami]", type: "Bug" }, links: { parent: ["T-5"] } },
      "T-4": { static: { referenced_modules: "[judo-tatami]" } },
      "T-5": { static: { type: "Epic" }, links: { child: ["T-3"] } },
    });
    const tickets = await world.open();
    const list = async (options: Parameters<typeof tickets.list>[0]) => keys((await tickets.list(options)).tickets);
    expect(await list({ module: "judo-tatami", status: "todo" })).toEqual(["T-1", "T-4"]);
    expect(await list({ type: "Bug" })).toEqual(["T-3"]);
    expect(await list({ parent: "T-5" })).toEqual(["T-3"]);
    expect(await list({ component: "api" })).toEqual(["T-1"]);
    expect(await list({ assignee: "Levente Kiss" })).toEqual(["T-1"]);
    expect(await list({ hasComments: true })).toEqual(["T-1"]);
    expect(await list({ hasComments: false })).toEqual(["T-2", "T-3", "T-4", "T-5"]);
    expect(await list({ theme: "decision" })).toEqual(["T-1"]);
    expect(await list({})).toEqual(["T-1", "T-2", "T-3", "T-4", "T-5"]);
  });

  it("shows everything a ticket has", async () => {
    const world = await World.create({
      "T-1": {
        status: "in-progress",
        assignee: "Levente Kiss",
        description: "First line.\n\nSecond.\n",
        static: { title: "Login", priority: "High", rank: "1000", fix_versions: '["1.2"]' },
        links: { blocks: ["T-2"] },
        events: [
          { op: "link", pr: "https://github.com/o/r/pull/7" },
          { op: "link", commit: "judo@3f2c1d0", url: "https://github.com/o/judo/commit/3f2c1d0" },
          { op: "link", change: "fix-x", path: "openspec/changes/fix-x" },
        ],
        comments: "### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\nthemes: decision\n\nWe decided.\n\n### 2026-12-02 11:00 · Levente Kiss · n-BBBBBB\n\nOk.\n",
        attachments: [["a-7HM2QX", "spec.pdf", "https://example.com/spec.pdf", "", "application/pdf", "", "Anna Szabó", "2026-12-02T12:00:00Z"]],
      },
      "T-2": { links: { is_blocked_by: ["T-1"] } },
    });
    const { events, revision, ...shown } = await (await world.open()).show("T-1");
    expect(events.map((e) => e.op)).toEqual(["create", "assign", "move", "link", "link", "link", "link"]);
    expect(events[0]).toEqual({ id: expect.any(String), ts: "2026-12-01T09:00:00Z", actor: "Levente Kiss", op: "create", status: "backlog" });
    expect(revision).toMatch(/^[0-9a-f]{64}$/);
    expect(shown).toEqual({
      key: "T-1",
      title: "Login",
      type: "Task",
      priority: "High",
      status: "in-progress",
      statusCategory: "in-progress",
      resolution: "",
      assignee: "Levente Kiss",
      reporter: "Levente Kiss",
      parent: "",
      rank: 1000,
      components: [],
      modules: [],
      labels: [],
      fixVersions: ["1.2"],
      created: "2026-12-01",
      updated: "2026-12-02",
      resolved: "",
      description: "First line.\n\nSecond.",
      fields: { key: "T-1", title: "Login", type: "Task", priority: "High", components: [], referenced_modules: [], labels: [], fix_versions: ["1.2"], rank: 1000, reporter: "Levente Kiss" },
      relations: [{ rel: "blocks", key: "T-2" }],
      changes: [{ change: "fix-x", path: "openspec/changes/fix-x" }],
      prs: ["https://github.com/o/r/pull/7"],
      commits: [{ commit: "judo@3f2c1d0", url: "https://github.com/o/judo/commit/3f2c1d0" }],
      comments: [
        { id: "n-AAAAAA", author: "Anna Szabó", created: "2026-12-02T10:00:00Z", themes: ["decision"], body: "We decided." },
        { id: "n-BBBBBB", author: "Levente Kiss", created: "2026-12-02T11:00:00Z", themes: [], body: "Ok." },
      ],
      attachments: [{ id: "a-7HM2QX", file: "spec.pdf", location: "https://example.com/spec.pdf", size: null, type: "application/pdf", sha256: "", author: "Anna Szabó", created: "2026-12-02T12:00:00Z" }],
    });
  });

  it("knows no ticket without a folder", async () => {
    const world = await World.create({ "T-1": {} });
    await fails((await world.open()).show("T-999"), "unknown-key");
  });
});

describe("damaged tickets", () => {
  it("are skipped by list and next, and fail show (E18)", async () => {
    const world = await World.create({ "T-1": { assignee: "Anna Szabó" }, "T-2": {}, "T-3": { assignee: "Anna Szabó" }, "T-4": {}, "T-5": { status: "in-progress" } });
    world.replace("tickets/T-2/ticket.md", "key: T-2", 'key: T-2\ntitle: "unclosed');
    world.write("tickets/T-5/events.jsonl", `${world.read("tickets/T-5/events.jsonl")}{"id":"e-`);
    const tickets = await world.open();
    const listed = await tickets.list();
    expect(keys(listed.tickets)).toEqual(["T-1", "T-3", "T-4", "T-5"]);
    expect(listed.warnings).toEqual([expect.objectContaining({ code: "ticket-unreadable", key: "T-2" })]);
    expect(rulesOf(await fails(tickets.show("T-2"), "validation-failed"))).toContain("frontmatter-parse T-2/ticket.md");
    expect(rulesOf(await fails(tickets.show("T-5"), "validation-failed"))).toEqual(["event-parse T-5/events.jsonl"]);
    const next = await tickets.next();
    expect(next.ticket?.key).toBe("T-4");
    expect(next.warnings).toEqual([expect.objectContaining({ code: "ticket-unreadable", key: "T-2" })]);
  });

  it("count their comments file too, whatever the filter (list and next)", async () => {
    const world = await World.create({ "T-1": { comments: "### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\n\nx\n" }, "T-2": {} });
    world.replace("tickets/T-1/comments.md", "count: 1", 'count: "1');
    const tickets = await world.open();
    const { tickets: found, warnings } = await tickets.list();
    expect([keys(found), warnings.map((w) => w.key)]).toEqual([["T-2"], ["T-1"]]);
    expect((await tickets.next()).ticket?.key).toBe("T-2");
  });

  /** Seams whose first read of a file returns half of it, and later reads all or still half. */
  const torn = (world: World, file: string, healed: boolean) => {
    const at: number[] = [];
    const seams = world.seams({
      fs: {
        read: (path) => {
          const bytes = nodeFs.read(path);
          if (!path.endsWith(file)) return bytes;
          at.push(seams.clock.now());
          return at.length > 1 && healed ? bytes : bytes.subarray(0, bytes.length - 20);
        },
      },
    });
    return { seams, at };
  };

  it.each([true, false])("a file read during a write is read once more, 50 ms later (E19, healed %s)", async (healed) => {
    const world = await World.create({ "T-1": {} });
    const { seams, at } = torn(world, "T-1/events.jsonl", healed);
    const shown = (await world.open({}, seams)).show("T-1");
    if (healed) expect((await shown).events).toHaveLength(2);
    else await fails(shown, "validation-failed");
    expect(at).toEqual([NOW, NOW + 50]);
  });

  it.each(["list", "validate"] as const)("so does %s (E19)", async (method) => {
    const world = await World.create({ "T-1": {} });
    // Cut inside the frontmatter: no closing line.
    const cut = world.read("tickets/T-1/ticket.md").indexOf("status:");
    const at: number[] = [];
    const seams = world.seams({
      fs: {
        read: (path) => {
          const bytes = nodeFs.read(path);
          if (!path.endsWith("T-1/ticket.md")) return bytes;
          at.push(seams.clock.now());
          return at.length > 1 ? bytes : bytes.subarray(0, cut);
        },
      },
    });
    const tickets = await world.open({}, seams);
    const result = await tickets[method]();
    expect(result.warnings).toEqual([]);
    if ("tickets" in result) expect(keys(result.tickets)).toEqual(["T-1"]);
    expect(at).toEqual([NOW, NOW + 50]);
  });

  it("show reads a ticket another process is writing to", async () => {
    const world = await World.create({ "T-1": {} });
    const tickets = await world.open({}, world.seams({ clock: realClock() }));
    const writer = runProcess(world, { call: ["move", "T-1", "in-review"] });
    let done = false;
    void writer.outcome.finally(() => (done = true));
    while (!done) expect(["todo", "in-review"]).toContain((await tickets.show("T-1")).status);
    expect(await writer.outcome).toMatchObject({ ok: true });
  });

  it("a stale derived file does not show through (E20)", async () => {
    const world = await World.create({ "T-1": { status: "in-progress" } });
    world.write("tickets/T-1/events.jsonl", world.read("tickets/T-1/events.jsonl") + event({ op: "move", from: "in-progress", to: "in-review" }));
    const before = world.snapshot();
    const shown = await (await world.open()).show("T-1");
    expect(shown.status).toBe("in-review");
    expect(shown.warnings).toEqual([expect.objectContaining({ code: "derived-stale", file: "tickets/T-1/ticket.md" })]);
    expect(world.snapshot()).toEqual(before);
  });
});

describe("filters of list (S8)", () => {
  const seeds = {
    "T-1": {
      status: "in-review",
      assignee: "Anna Szabó",
      static: { type: "Bug", priority: "High", reporter: "Anna Szabó", components: "[api]", labels: "[x]", referenced_modules: "[judo-core]", rank: "10" },
      links: { parent: ["T-9"] },
      events: [{ op: "link", change: "fix-x", path: "openspec/changes/fix-x" }],
      comments: "### 2026-12-02 10:00 · Anna Szabó · n-AAAAAA\nthemes: decision\n\nX.\n",
    },
    "T-2": { status: "todo" },
  };
  const only = (filter: Omit<TicketFilter, "field">, field: FilterField) => ({ filters: [{ field, ...filter }] });
  const values: [FilterField, string | number][] = [
    ["status", "in-review"],
    ["status_category", "in-progress"],
    ["type", "Bug"],
    ["priority", "High"],
    ["assignee", "Anna Szabó"],
    ["reporter", "Anna Szabó"],
    ["components", "api"],
    ["labels", "x"],
    ["referenced_modules", "judo-core"],
    ["rank", 10],
    ["changes", "openspec/changes/fix-x"],
    ["updated", "2026-12-02"],
    ["parent", "T-9"],
    ["theme", "decision"],
  ];

  it("each field with each operator finds the matching ticket only", async () => {
    const world = await World.create(seeds);
    const tickets = await world.open();
    const list = async (field: FilterField, op: TicketFilter["op"], value: TicketFilter["value"]) => {
      const { tickets: found, warnings } = await tickets.list(only({ op, value }, field));
      expect([field, op, warnings]).toEqual([field, op, []]);
      return keys(found);
    };
    for (const [field, value] of values) {
      expect([field, await list(field, "eq", value)]).toEqual([field, ["T-1"]]);
      expect([field, await list(field, "in", [value])]).toEqual([field, ["T-1"]]);
      if (field === "theme") continue;
      expect([field, (await list(field, "exists", true)).includes("T-1")]).toEqual([field, true]);
      expect([field, (await list(field, "exists", false)).includes("T-1")]).toEqual([field, false]);
    }
    expect(await list("rank", "gte", 10)).toEqual(["T-1"]);
    expect(await list("rank", "lte", 9)).toEqual([]);
    expect(await list("updated", "gte", "2026-12-02")).toEqual(["T-1"]);
    expect(await list("updated", "lte", "2026-12-01")).toEqual(["T-2"]);
    expect(await list("created", "eq", "2026-12-01")).toEqual(["T-1", "T-2"]);
    expect(await list("resolved", "exists", false)).toEqual(["T-1", "T-2"]);
    expect(await list("has_comments", "eq", true)).toEqual(["T-1"]);
    expect(await list("rank", "exists", false)).toEqual(["T-2"]);
    expect(await list("status", "eq", "IN-REVIEW")).toEqual(["T-1"]);
  });

  it("an operator or value that does not fit is refused by field", async () => {
    const world = await World.create(seeds);
    const tickets = await world.open();
    const bad: [FilterField, string, unknown][] = [
      ["status", "gte", "todo"],
      ["labels", "lte", "x"],
      ["has_comments", "exists", true],
      ["has_comments", "eq", "yes"],
      ["theme", "exists", true],
      ["rank", "eq", "abc"],
      ["updated", "gte", "2026-13-01"],
      ["updated", "eq", "yesterday"],
      ["status", "in", []],
      ["status", "in", "todo"],
      ["status", "exists", "true"],
      ["status", "eq", ""],
      ["status", "eq", ["todo"]],
    ];
    for (const [field, op, value] of bad) {
      const error = await fails(tickets.list({ filters: [{ field, op, value } as TicketFilter] }), "usage");
      expect([op, value, error.details.field]).toEqual([op, value, field]);
      expect(error.message).toContain(field);
    }
    await fails(tickets.list({ filters: [{ field: "title" as FilterField, op: "eq", value: "x" }] }), "usage");
  });

  it("follows renames, aliases, retired names and bound roles", async () => {
    const world = await World.create({}, { config: (c) => {
      c.priorities = [{ name: "P1", formerly: ["High"] }, "Medium", { name: "Low", retired: true }];
    } });
    world.seed({ "T-1": { static: { priority: "P1" }, assignee: "Anna Szabó" }, "T-2": { static: { priority: "Low" } } });
    const tickets = await world.open();
    const run = async (field: FilterField, value: string) => {
      const { tickets: found, warnings } = await tickets.list({ filters: [{ field, op: "eq", value }] });
      return { keys: keys(found), warnings: warnings.map(({ message: _, ...w }) => w) };
    };
    expect(await run("priority", "High")).toEqual({ keys: ["T-1"], warnings: [{ code: "filter-renamed", field: "priority", from: "High", to: "P1" }] });
    expect(await run("assignee", "anna")).toEqual({ keys: ["T-1"], warnings: [{ code: "filter-renamed", field: "assignee", from: "anna", to: "Anna Szabó" }] });
    expect(await run("priority", "Low")).toEqual({ keys: ["T-2"], warnings: [] });
    expect(await run("priority", "Huge")).toEqual({ keys: [], warnings: [{ code: "filter-unknown-value", field: "priority", value: "Huge" }] });
    expect(await run("labels", "whatever")).toEqual({ keys: [], warnings: [] });

    world.editSchema("ticket", (s) => {
      s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === "priority" ? ["severity", { ...(v as object), formerly: ["priority"] }] : [k, v])));
      s.required = s.required.map((k: string) => (k === "priority" ? "severity" : k));
    });
    world.editConfig((c) => (c.key_roles = { priority: "severity" }));
    world.replace("tickets/T-1/ticket.md", "priority: P1", "severity: P1");
    expect((await run("priority", "P1")).keys).toEqual(["T-1"]);
  });
});
