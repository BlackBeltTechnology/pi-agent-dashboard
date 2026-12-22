import { describe, expect, it } from "vitest";
import { orderEvents } from "../events.js";
import { derive, type Fold, fold, parseEvents, regenerate } from "../index.js";
import { check, config, create, type Event, errors, events, type Files, folderSources, type Json, link, move, regenerateAll, rules, setKey, type TicketSpec, text, tree, unlink } from "./helpers/fixture.js";

const EVENTS = "tickets/T-1/events.jsonl";
const folded = (list: Event[], cfg: Json = config()): Fold => fold(parseEvents(events(...list)).events, cfg);
const checked = (spec: TicketSpec, cfg?: Json) => check(tree({ config: cfg, tickets: { "T-1": spec } }));
/** Append raw event text to a valid folder. */
const append = (source: string, files: Files = tree()): Files => files.set(EVENTS, text(files, EVENTS) + source);
const assign = (extra: object = {}): Event => ({ op: "assign", assignee: "", ...extra });
/** Diagnostics of one more event in a valid folder, with derived files refreshed when that is possible. */
const extra = (event: Json, spec: TicketSpec = {}) =>
  check(regenerateAll(append(typeof event === "string" ? event : events({ id: "AAAAAA", ts: "2026-11-02T10:00:00Z", ...event }), tree({ tickets: { "T-1": spec } }))));
const derivedTicket = (spec: TicketSpec, cfg: Json = config()) => {
  const { derived, diagnostics } = derive(folderSources("T-1", spec), cfg);
  expect(errors(diagnostics)).toEqual([]);
  return derived?.ticket as NonNullable<typeof derived>["ticket"];
};

describe("event lines", () => {
  it("judges actors (E43)", () => {
    const actor = (value: string) => extra(assign({ actor: value }));
    for (const value of ["jane@example.com", "Jane@Doe"]) {
      expect(actor(value)).toMatchObject([{ rule: "person-email", severity: "error", file: EVENTS, line: 2 }]);
    }
    for (const value of ["3f2a9c1e-0b1d-4c2e-9a3f-1234567890ab", "pi-agent", "Jane Doe"]) expect(actor(value)).toEqual([]);
    expect(actor("Ghost")).toMatchObject([{ rule: "person-unknown", severity: "warning", line: 2 }]);
    for (const value of ["", "  ", "3F2A9C1E-0B1D-4C2E-9A3F-1234567890AB"]) {
      expect(actor(value)).toMatchObject([{ rule: "event-schema", severity: "error", line: 2 }]);
    }
  });

  it("accepts Crockford ids only (E44)", () => {
    for (const id of ["7K2M9P", "000000", "ZZZZZZ"]) expect(extra(assign({ id }))).toEqual([]);
    for (const id of ["7K2M9", "7K2M9PQ", "7k2m9p", "7K2M9I", "7K2M9L", "7K2M9O", "7K2M9U", "7K2M9-", "7K2M9P\n", 123456]) {
      expect(extra(assign({ id })), String(id)).toMatchObject([{ rule: "event-schema", line: 2 }]);
    }
  });

  it("accepts two sources (E45)", () => {
    const spec = { events: [create("todo", { src: "jira" })] };
    for (const src of ["jira", "github"]) expect(extra(assign({ src }), spec)).toEqual([]);
    for (const src of ["JIRA", "gitlab", "", null, ["jira"]]) expect(extra(assign({ src }), spec)).toMatchObject([{ rule: "event-schema", line: 2 }]);
  });

  it.each([
    "2026-11-01T10:00:00.1Z", "2026-11-01T10:00:00.12Z", "2026-11-01T10:00:00.1234Z", "2026-11-01T10:00:00.Z", "2026-11-01T10:00Z",
    "2026-11-01T10:00:00+00:00", "2026-11-01T10:00:00", "2026-11-01t10:00:00z", "2026-11-01 10:00:00Z", "2026-1-01T10:00:00Z", "+002026-11-01T10:00:00Z", 1793527200000,
    "2026-02-30T10:00:00Z", "2027-02-29T00:00:00Z", "2026-04-31T00:00:00Z", "2026-13-01T00:00:00Z", "2026-00-10T00:00:00Z", "2026-11-01T24:00:00Z", "2026-11-01T23:60:00Z", "2026-12-31T23:59:60Z",
  ])("rejects ts %s (E46, E47)", (ts) => {
    expect(extra(assign({ ts }))).toMatchObject([{ rule: "event-schema", line: 2 }]);
  });
  it.each(["2026-11-01T10:00:00Z", "2026-11-01T10:00:00.123Z", "2028-02-29T00:00:00Z", "2026-12-31T23:59:59.999Z", "2026-11-02T00:00:00.000Z"])("accepts ts %s (E46, E47)", (ts) => {
    expect(extra(assign({ ts }))).toEqual([]);
  });

  it("checks line ends (E49)", () => {
    const two = tree({ tickets: { "T-1": { events: [create(), assign()] } } });
    const source = text(two, EVENTS);
    const cases: [string, number | undefined][] = [
      [source.slice(0, -1), 2],
      [source.replaceAll("\n", "\r\n"), undefined],
      [source.replace("\n", "\n\n"), 2],
      [`${source}\n`, 3],
      ["\n", 1],
      [source.replace('"todo"', '"todo"\r'), 1],
      [source, undefined],
    ];
    for (const [content, line] of cases) {
      const found = check(new Map(two).set(EVENTS, content)).filter((d) => d.file === EVENTS);
      expect(found.map((d) => d.line)).toEqual(line === undefined ? [] : [line]);
    }
    expect(parseEvents(source.replaceAll("\n", "\r\n")).events).toEqual(parseEvents(source).events);
  });

  it("rejects a repeated member name (E50)", () => {
    const line = '{"id":"7K2M9P","ts":"2026-11-01T12:00:00Z","actor":"Jane Doe","op":"assign","assignee":"A","assignee":"B"}\n';
    expect(extra(line)).toMatchObject([{ rule: "event-parse", line: 2 }]);
    expect(extra(line.replace('{"id"', '{"id":"AAAAAA","id"').replace(',"assignee":"B"', ""))).toMatchObject([{ rule: "event-parse", line: 2 }]);
    expect(parseEvents(line).events).toEqual([]);
    expect(extra(assign({ assignee: 'a "assignee": b' })).map((d) => d.rule)).not.toContain("event-parse");
  });

  it("reports every bad line and skips only what needs the fold (X12)", () => {
    const files = tree({ tickets: { "JNG-10": {}, "JNG-11": {} } });
    const at = "tickets/JNG-10/events.jsonl";
    files.set(at, `${text(files, at)}{"id":"7K2M9P",\n${events(assign({ id: "AAAAAA", assignee: "Jane Doe" }))}nope\n`);
    const other = "tickets/JNG-11/events.jsonl";
    files.set(other, text(files, other) + events(assign({ id: "BBBBBB", actor: "jane@example.com" })));
    expect(check(files)).toMatchObject([
      { rule: "event-parse", file: at, line: 2 },
      { rule: "event-parse", file: at, line: 4 },
      { rule: "person-email", file: other, line: 2 },
    ]);
  });

  it("is total over hostile lines (X13)", () => {
    const good = events(assign({ id: "AAAAAA" }));
    const bytes = (s: string) => new TextEncoder().encode(s);
    const lines: (string | Uint8Array)[] = [
      `\uFEFF${good}`,
      `{"id":"BBBBBB\u0000"}\n`,
      `${"[".repeat(8000)}${"]".repeat(8000)}\n`,
      good.replace("Jane Doe", "\\ud800"),
      "null\n",
      "[]\n",
      '"x"\n',
      "123\n",
      new Uint8Array([...bytes('{"id":"'), 0xc3, 0x28, ...bytes('"}\n')]),
      good.replace('"Jane Doe"', "1e999"),
    ];
    for (const line of lines) {
      const files = tree();
      const parts = [bytes(text(files, EVENTS)), typeof line === "string" ? bytes(line) : line, bytes(good)];
      const found = check(files.set(EVENTS, new Uint8Array(Buffer.concat(parts))));
      expect(found.map((d) => d.line)).toEqual([2]);
    }
  });

  it("parses any text without throwing (E15)", () => {
    const good = events(create());
    const { events: list, diagnostics } = parseEvents(`${good}\n{"id":\n[]\n"str"\nnull\n\uFEFF${good}${good.trimEnd()}`);
    expect(list).toHaveLength(1);
    expect(diagnostics.map((d) => d.line)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });
});

describe("event ids", () => {
  const twice = (a: Event, b: Event) => [create(), a, b];
  it("reports a collision with both lines (E52)", () => {
    const list = [create(), assign(), assign({ id: "7K2M9P", assignee: "Jane Doe" }), assign({ actor: "pi-agent" }), move("todo", "in-progress", { id: "7K2M9P" })];
    expect(checked({ events: list })).toMatchObject([{ rule: "event-id-collision", eventId: "7K2M9P", relatedLines: [3, 5] }]);
    const instants = twice(assign({ id: "7K2M9P", ts: "2026-11-01T12:00:00Z" }), assign({ id: "7K2M9P", ts: "2026-11-01T12:00:00.000Z" }));
    expect(rules(checked({ events: instants }))).toEqual(["event-id-collision"]);
  });
  it("counts equal content as one event and rewrites nothing (E52)", () => {
    const line = events(assign({ id: "7K2M9P", ts: "2026-11-01T12:00:00Z", actor: "René" }));
    const reordered = `${JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(line)).reverse()))}\n`;
    const variants = [line, reordered, line.replace("é", "\\u00e9"), line.replace("é", "e\u0301")];
    for (const variant of variants) {
      const source = events(create()) + line + variant;
      const files = tree({ tickets: { "T-1": { events: source } }, config: config((c) => (c.people.René = [])) });
      expect(check(files)).toEqual([]);
      expect(text(files, EVENTS)).toBe(source);
      expect(Object.keys(regenerate(folderSources("T-1", { events: source }), config()).files)).not.toContain("events.jsonl");
    }
  });
  it("keeps a collision until a line goes, while the rewritten event folds (X20)", () => {
    const list = [create(), assign({ id: "7K2M9P" }), move("todo", "in-progress", { id: "7K2M9P" }), move("in-progress", "in-review", { id: "9QRSTV" })];
    expect(folded(list).status).toBe("in-review");
    expect(rules(checked({ events: list }))).toEqual(["event-id-collision"]);
  });
});

describe("op fields", () => {
  const SHA = "a".repeat(40);
  it("checks commits (E53)", () => {
    const commit = (value: string) => extra({ op: "link", commit: value, url: "https://github.com/o/r/commit/x", src: "github" }, { events: [create("todo", { src: "jira" })] });
    for (const v of ["judo-tatami@3f2a9c1", `a@${SHA}`, "A.b_c-d@3f2a9c1"]) expect(commit(v), v).toEqual([]);
    for (const v of ["judo-tatami@3f2a9c", `a@${SHA}a`, "judo-tatami@3F2A9C1", "judo tatami@3f2a9c1", "@3f2a9c1", "judo-tatami@", "a@b@3f2a9c1", "judo-tatami@3f2a9c1\n"]) {
      expect(commit(v), v).toMatchObject([{ rule: "event-schema", line: 2 }]);
    }
  });

  it("wants exactly one link target (E54)", () => {
    const url = "https://x.example/1";
    const good = [{ rel: "blocks", key: "X-1" }, { rel: "blocks", key: "X-1", url }, { change: "x", path: "openspec/changes/x" }, { pr: url }, { commit: "a@3f2a9c1", url }];
    const bad = [{ pr: url, change: "x" }, { rel: "blocks" }, { key: "X-1" }, { commit: "a@3f2a9c1" }, { change: "x" }, { pr: url, commit: "a@3f2a9c1", url }, {}, { rel: "blocks", key: "X-1", pr: url }];
    for (const op of ["link", "unlink"]) {
      for (const target of good) expect(rules(extra({ op, ...target })), JSON.stringify(target)).not.toContain("event-schema");
      for (const target of bad) expect(extra({ op, ...target }), JSON.stringify(target)).toMatchObject([{ rule: "event-schema", line: 2 }]);
    }
  });

  it("checks assign, move and create fields (E55)", () => {
    expect(folded([create(), assign({ assignee: "Jane Doe" }), assign()]).assignee).toBe("");
    for (const event of [{ op: "assign" }, assign({ assignee: null }), { op: "move", to: "done" }, create("todo", { assignee: "x" })]) {
      expect(extra(event)).toMatchObject([{ rule: "event-schema", line: 2 }]);
    }
    expect(extra(move("todo", "done", { resolution: "Fixed" }))).toEqual([]);
  });

  it("limits the fields of an edit (E56)", () => {
    const fields = (value: unknown) => extra({ op: "edit", fields: value });
    for (const v of [["description"], ["title", "labels", "team"], ["fix_versions"]]) expect(fields(v)).toEqual([]);
    const fixed = ["parent", "schema", "key", "tags", "created", "status", "updated", "resolution", "Foo"].map((f) => [f]);
    for (const v of [[], ["title", "title"], "title", ...fixed]) expect(fields(v), JSON.stringify(v)).toMatchObject([{ rule: "event-schema", line: 2 }]);
  });
});

describe("create", () => {
  it("allows one, outside done unless imported (E57)", () => {
    expect(rules(checked({ events: [create(), create("todo", { id: "AAAAAA" })] }))).toEqual(["create-duplicate"]);
    for (const status of ["not-planned", "done"]) {
      expect(checked({ events: [create(status, { src: "jira", ts: "2027-01-03T10:00:00Z" })] })).toEqual([]);
      expect(folded([create(status, { src: "jira" })])).toMatchObject({ status, resolution: "", resolvedAt: undefined });
    }
    expect(checked({ events: [create("done")] })).toMatchObject([{ rule: "create-status", severity: "error" }]);
    expect(extra({ ...create("in-review"), resolution: "Fixed" })).toMatchObject([{ rule: "event-schema" }]);
  });
  it("does not check when the first assign is written (X19)", () => {
    expect(checked({ events: [create("todo", { ts: "2026-11-01T10:00:00Z" }), assign({ assignee: "Jane Doe", ts: "2026-11-01T10:00:01Z" })] })).toEqual([]);
  });
});

describe("order", () => {
  it("compares instants, then ids, with the create first (E48, E270)", () => {
    const list = [
      create("todo", { id: "ZZZZZZ", ts: "2026-11-01T10:00:00Z" }),
      move("todo", "in-progress", { id: "AAAAAA", ts: "2026-11-01T10:00:00.000Z" }),
      assign({ id: "000000", ts: "2026-11-01T10:00:00Z" }),
      move("in-progress", "in-review", { id: "111111", ts: "2026-11-01T10:00:00.500Z" }),
    ];
    expect(orderEvents(parseEvents(events(...list)).events).map((e) => e.id)).toEqual(["ZZZZZZ", "000000", "AAAAAA", "111111"]);
    expect(folded(list).status).toBe("in-review");
    expect(checked({ events: list })).toEqual([]);
  });

  it("folds the same from any line order (E61)", () => {
    const [a, b, c] = [move("in-progress", "in-review", { id: "AAAAAA", ts: "2026-11-03T10:00:00Z" }), create("todo", { id: "BBBBBB", ts: "2026-11-01T10:00:00Z" }), move("todo", "in-progress", { id: "CCCCCC", ts: "2026-11-02T10:00:00Z" })];
    const outputs = [[a, b, c], [a, c, b], [b, a, c], [b, c, a], [c, a, b], [c, b, a]].map((list) => {
      expect(folded(list).status).toBe("in-review");
      return regenerate(folderSources("T-1", { events: list }), config()).files["ticket.md"];
    });
    expect(new Set(outputs).size).toBe(1);
  });

  it("starts an imported folder without create from the initial state (E62)", () => {
    const imported = { events: [move("todo", "in-progress")], static: { created: "2019-04-02", imported_from: "https://x.example/1" } };
    expect(checked(imported)).toEqual([]);
    expect(derivedTicket(imported).facts).toContain("Created 2019-04-02 ·");
    expect(folded([assign()]).status).toBe("todo");
  });

  it.each(["UTC", "Pacific/Kiritimati", "America/Los_Angeles"])("takes created from the UTC date of the create in %s (E62)", (zone) => {
    const before = process.env.TZ;
    process.env.TZ = zone;
    try {
      const files = tree({ tickets: { "T-1": { events: [create("todo", { ts: "2026-11-01T23:30:00Z" })] } } });
      expect(check(files)).toEqual([]);
      const found = check(setKey(files, "tickets/T-1/ticket.md", "created", "2026-11-02"));
      expect(rules(found)).toEqual(["derived-mismatch"]);
      expect(found[0].message).toContain("`created`");
    } finally {
      if (before === undefined) delete process.env.TZ;
      else process.env.TZ = before;
    }
  });

  it("rejects events before the create and a source move in a created folder (X18)", () => {
    const at = (ts: string) => ({ ts });
    const born = create("todo", at("2026-11-01T00:00:00Z"));
    expect(checked({ events: [create(), move("todo", "not-planned"), move("not-planned", "in-review")] })).toEqual([]);
    for (const early of [move("todo", "in-progress", at("2026-10-31T23:59:59.999Z")), assign(at("2026-10-31T23:59:59.999Z"))]) {
      expect(checked({ events: [born, early] })).toMatchObject([{ rule: "event-before-create", eventId: "000002", line: 2 }]);
    }
    expect(checked({ events: [create(), move("todo", "done", { src: "jira" })] })).toMatchObject([{ rule: "src-move-not-imported", eventId: "000002" }]);
  });
});

describe("fold", () => {
  const COMMENT = (minute: string) => `### ${minute} · Jane Doe · c-1\n\nx\n`;
  const row = (created: string) => ["1", "a", "https://x.example/a", "", "text/plain", "", "Jane Doe", created];

  it("takes updated from events, comments and attachments (E63)", () => {
    const events_ = [create("todo", { ts: "2026-11-01T10:00:00Z" })];
    expect(derivedTicket({ events: events_, comments: COMMENT("2026-11-05 09:00") }).frontmatter.updated).toBe("2026-11-05");
    expect(derivedTicket({ events: events_, comments: COMMENT("2026-11-05 09:00"), attachments: [row("2026-11-07T00:00:00Z")] }).frontmatter.updated).toBe("2026-11-07");
    expect(derivedTicket({ events: [create("todo", { ts: "2026-11-09T00:00:00Z" })], comments: COMMENT("2026-11-08 23:59") }).frontmatter.updated).toBe("2026-11-09");
  });
  it("maps former names and defaults to the initial state (E63)", () => {
    const cfg = config((c) => {
      c.workflow.states[3] = { name: "review", formerly: ["in-review"] };
      c.workflow.category = { ...c.workflow.category, review: "in-progress" };
      delete c.workflow.category["in-review"];
    });
    expect(folded([create(), move("todo", "in-review")], cfg)).toMatchObject({ status: "review", status_category: "in-progress" });
    expect(folded([{ op: "edit", fields: ["title"] }])).toMatchObject({ status: "todo", status_category: "todo", assignee: "", parent: "" });
  });

  it("sets resolution and resolved on entering done (E64, E308)", () => {
    const on = (day: string, from: string, to: string, resolution?: string) => move(from, to, { ts: `${day}T10:00:00Z`, ...(resolution ? { resolution } : {}) });
    const first = create("todo", { ts: "2026-11-01T10:00:00Z" });
    const state = (list: Event[], cfg?: Json) => {
      const { frontmatter } = derivedTicket({ events: [first, ...list] }, cfg);
      return [frontmatter.resolution, frontmatter.resolved, frontmatter.status_category];
    };
    const reopened = [on("2026-11-20", "todo", "done", "Fixed"), on("2026-11-22", "done", "todo")];
    expect(state(reopened)).toEqual(["", "", "todo"]);
    expect(state([reopened[0], on("2026-11-21", "done", "not-planned", "Duplicate")])).toEqual(["Duplicate", "2026-11-20", "done"]);
    expect(state([...reopened, on("2026-11-24", "todo", "in-progress"), on("2026-11-25", "in-progress", "done", "Done")])).toEqual(["Done", "2026-11-25", "done"]);
    expect(state([])).toEqual(["", "", "todo"]);
    const renamed = config((c) => (c.resolutions[0] = { name: "Fixed", formerly: ["Fixd"] }));
    expect(state([on("2026-11-20", "todo", "done", "Fixd")], renamed)).toEqual(["Fixed", "2026-11-20", "done"]);
    expect(state([on("2026-11-20", "in-review", "done")])).toEqual(["", "2026-11-20", "done"]);
    const retired = config((c) => {
      c.workflow.states.push({ name: "closed", retired: true });
      c.workflow.category.closed = "done";
    });
    const through = [on("2027-01-03", "in-review", "closed"), on("2027-02-01", "closed", "done")];
    expect(state(through, retired)).toEqual(["", "2027-01-03", "done"]);
    expect(check(tree({ config: retired, tickets: { "T-1": { events: [first, ...through] } } }))).toEqual([]);
    retired.workflow.category.closed = "in-progress";
    expect(state(through, structuredClone(retired))).toEqual(["", "2027-02-01", "done"]);
  });

  it("folds links as a set and parent as the latest (E65)", () => {
    const targets = (list: Event[], cfg?: Json) => folded([create(), ...list], cfg).relations.map((r) => `${r.rel} ${r.key}`);
    const [p1, p2] = [link("parent", "JNG-1"), link("parent", "JNG-2")];
    expect(targets([link("blocks", "JNG-20"), link("blocks", "JNG-20")])).toEqual(["blocks JNG-20"]);
    expect(folded([p1, p2]).parent).toBe("JNG-2");
    expect(folded([p1, p2, unlink("parent", "JNG-1")]).parent).toBe("JNG-2");
    expect(folded([p1, p2, unlink("parent", "JNG-2")]).parent).toBe("");
    expect(targets([link("blocks", "JNG-20"), unlink("blocks", "JNG-20"), link("blocks", "JNG-20")])).toEqual(["blocks JNG-20"]);
    expect(targets([unlink("blocks", "JNG-99")])).toEqual([]);
    const pr = "https://github.com/o/r/pull/1";
    expect(folded([{ op: "link", pr }, { op: "link", pr }, { op: "unlink", pr }]).prs).toEqual([]);
    const cfg = config((c) => (c.relations[0] = { name: "prevents", inverse: "is_blocked_by", formerly: ["blocks"] }));
    expect(targets([link("blocks", "JNG-20"), unlink("prevents", "JNG-20")], cfg)).toEqual([]);
  });

  it("allows any move between configured states (E71)", () => {
    const imported = { imported_from: "https://x.example/1" };
    const src = { src: "jira" };
    expect(checked({ events: [create(), move("backlog", "done"), move("done", "in-progress")] })).toEqual([]);
    expect(checked({ events: [move("todo", "done", src)], static: imported })).toEqual([]);
    expect(checked({ events: [move("todo", "done")], static: imported })).toEqual([]);
    const unknown = extra(move("todo", "wip"));
    expect(unknown).toMatchObject([{ rule: "name-unknown", eventId: "AAAAAA" }]);
    expect(unknown[0].message).toContain("wip");
    const states: string[] = config().workflow.states;
    const every = states.flatMap((from) => states.map((to) => move(from, to)));
    expect(every).toHaveLength(49);
    expect(checked({ events: [create(), ...every] })).toEqual([]);
  });

  it("replaces a resolution in place and keeps the resolved date (E206)", () => {
    const list = [create(), move("todo", "not-planned", { resolution: "Duplicate", ts: "2027-01-03T10:00:00Z" }), move("not-planned", "not-planned", { resolution: "Won't do", ts: "2027-06-01T10:00:00Z" })];
    expect(checked({ events: list })).toEqual([]);
    expect(derivedTicket({ events: list }).frontmatter).toMatchObject({ resolution: "Won't do", resolved: "2027-01-03" });
  });
});

it("drops fractions from every instant on the facts line (E90, E91)", () => {
  const updated = (ts: string, comments?: string, created?: string) => {
    const spec: TicketSpec = { events: [create("todo", { ts })] };
    if (comments) spec.comments = `### ${comments} · Jane Doe · c-1\n\nx\n`;
    if (created) spec.attachments = [["1", "a", "https://x.example/a", "", "text/plain", "", "Jane Doe", created]];
    const { facts, frontmatter } = derivedTicket(spec);
    const at = facts.split("Updated ")[1];
    expect(frontmatter.updated).toBe(at.slice(0, 10));
    return at;
  };
  expect(updated("2026-11-23T14:22:18.500Z", "2026-11-23 14:30")).toBe("2026-11-23T14:30:00Z");
  expect(updated("2026-11-23T14:30:59.999Z", "2026-11-23 14:30")).toBe("2026-11-23T14:30:59Z");
  expect(updated("2026-11-23T14:29:59.999Z", "2026-11-23 14:30")).toBe("2026-11-23T14:30:00Z");
  expect(updated("2026-11-23T14:30:59.999Z", "2026-11-23 14:30", "2026-11-23T14:31:00Z")).toBe("2026-11-23T14:31:00Z");
  expect(updated("2026-12-31T23:59:59.999Z")).toBe("2026-12-31T23:59:59Z");
});

