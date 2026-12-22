import { describe, expect, it } from "vitest";
import { checkTree, parseEvents, type TreeRef } from "../index.js";
import { adapter, brief, check, config, create, type Event, events, type Files, type Json, link, move, random, regenerateAll, rules, schema, setKey, shuffle, type TicketSpec, text, tree, unlink } from "./helpers/fixture.js";
import { checkLanding, mergeBranches, withRepo } from "./helpers/git.js";

const SRC = { src: "jira" };
const FROM = { imported_from: "https://x.example/JNG-1" };
const D = (time: string) => ({ ts: `2026-11-20T${time}:00Z` });
const BORN = create("todo", { id: "CR0ATE", ts: "2026-11-01T10:00:00Z" });
const one = (key: string, events: Event[], spec: TicketSpec = {}): Files => tree({ tickets: { [key]: { events, ...spec } } });
const landed = (merged: Files, base: TreeRef, options = {}) => checkTree(adapter(merged), [...merged.keys()], { base, ...options });
/** Merge two versions of one ticket as the producer does: static keys from one side, derived ones re-derived. */
const mergeTicket = (key: string, base: Event[], ours: Event[], theirs: Event[]) => {
  const side = one(key, [...base, ...ours]);
  const { merged, tip, conflicts } = mergeBranches(one(key, base), side, one(key, [...base, ...theirs]));
  const raw = new Map(merged);
  merged.set(`tickets/${key}/ticket.md`, text(side, `tickets/${key}/ticket.md`));
  return { files: regenerateAll(merged), tip, conflicts, raw };
};

describe("the tree that would land", () => {
  const base = [BORN];
  const cancel = move("todo", "not-planned", { id: "AAAAAA", ...D("10:00") });

  it("finds a stale move (E8, E12)", () => {
    const { files, tip, conflicts } = mergeTicket("JNG-10", base, [cancel], [move("todo", "in-progress", { id: "7K2M9P", ...D("11:00") })]);
    expect(conflicts).not.toContain("tickets/JNG-10/events.jsonl");
    const found = landed(files, tip);
    expect(found).toMatchObject([{ rule: "move-from-stale", severity: "error", eventId: "7K2M9P", file: "tickets/JNG-10/events.jsonl" }]);
    expect(found[0].message).toContain("not-planned");
  });
  it("lets a repeated move pass and is deterministic at equal instants (E9)", () => {
    const same = mergeTicket("JNG-10", base, [cancel], [move("todo", "not-planned", { id: "7K2M9P", ...D("11:00") })]);
    expect(landed(same.files, same.tip)).toEqual([]);
    const tie = mergeTicket("JNG-10", base, [cancel], [move("todo", "in-progress", { id: "7K2M9P", ...D("10:00") })]);
    const path = "tickets/JNG-10/events.jsonl";
    const [first, ...rest] = text(tie.files, path).trimEnd().split("\n");
    const outcomes = [rest, rest, [...rest].reverse()].map((lines) => JSON.stringify(landed(new Map(tie.files).set(path, `${[first, ...lines].join("\n")}\n`), tie.tip).map((d) => [d.rule, d.eventId])));
    expect(new Set(outcomes).size).toBe(1);
  });
  it("does not judge the base's own moves (E10)", () => {
    const { files, tip } = mergeTicket("JNG-10", base, [cancel], [move("todo", "in-progress", { id: "7K2M9P", ...D("09:00") })]);
    expect(landed(files, tip)).toEqual([]);
    expect(text(files, "tickets/JNG-10/ticket.md")).toContain("status: not-planned\n");
  });
  it("does not blame a branch for being behind (E11)", () => {
    const start = tree({ tickets: { "T-3": {}, "T-4": {} } });
    const develop = tree({ tickets: { "T-3": { events: [create(), move("todo", "in-progress"), { op: "assign", assignee: "Jane Doe" }], comments: "### 2026-11-05 10:00 · Jane Doe · c-1\n\nx\n" }, "T-4": {}, "T-7": {} } });
    const branch = (status = "done") => tree({ tickets: { "T-3": {}, "T-4": { events: [create(), move("todo", status, { id: "AAAAAA" })] } } });
    withRepo((repo) => {
      const cut = repo.commit(start);
      const tip = repo.commit(develop);
      repo.git("switch", "-qc", "b", cut);
      const head = repo.commit(branch());
      expect(repo.check(head, { base: cut })).toEqual([]);
      expect(repo.check(head, { base: tip, mergeBase: cut })).toEqual([]);
      // Without the merge base the branch looks as if it had removed them.
      expect(brief(repo.check(head, { base: tip })).sort()).toEqual(["base-event-missing T-3/events.jsonl", "base-event-missing T-3/events.jsonl", "base-folder-removed T-7", "comment-changed T-3/comments.md"]);
      const wrong = repo.commit(branch("wip"));
      expect(rules(repo.check(wrong, { base: tip, mergeBase: cut }))).toEqual(["name-unknown"]);
    });
  });
});

describe("imports against a base", () => {
  const base = () => tree({ tickets: { "T-3": {}, "JNG-9": {} } });
  const plus = (tickets: Record<string, TicketSpec>): Files => tree({ tickets: { "T-3": {}, "JNG-9": {}, ...tickets } });
  const imported: TicketSpec = { events: [create("todo", SRC), move("todo", "done", SRC)] };
  const allow = { allowImport: true };

  it("needs allowImport for a new imported folder (E33, E37)", () => {
    const createLess: TicketSpec = { events: [move("todo", "done")], static: FROM };
    for (const spec of [createLess, imported]) {
      const head = plus({ "T-900": spec });
      expect(brief(checkLanding(base(), head))).toEqual(["import-not-allowed T-900"]);
      expect(checkLanding(base(), head, allow)).toEqual([]);
    }
  });
  it("rejects a create or a source event added to a base folder (E33, E36)", () => {
    const old: TicketSpec = { events: [move("todo", "in-progress", { id: "AAAAAA", ts: "2026-11-02T10:00:00Z", ...SRC })], static: FROM };
    const withEvent = (e: Event) => one("JNG-10", [...(old.events as Event[]), { id: "BBBBBB", ts: "2026-11-03T10:00:00Z", ...e }], { static: FROM });
    const before = one("JNG-10", old.events as Event[], { static: FROM });
    for (const options of [{}, allow]) {
      const found = checkLanding(before, withEvent(create("todo", { ts: "2026-11-01T10:00:00Z" })), options);
      expect(rules(found)).toContain("create-in-base-folder");
      expect(found.find((d) => d.rule === "create-in-base-folder")?.eventId).toBe("BBBBBB");
    }
    for (const event of [move("in-progress", "done", SRC), { op: "assign", assignee: "", ...SRC }]) {
      expect(checkLanding(before, withEvent(event))).toMatchObject([{ rule: "src-in-base-folder", eventId: "BBBBBB" }]);
    }
    expect(checkLanding(before, withEvent(move("in-progress", "backlog")))).toEqual([]);
    expect(checkLanding(before, before)).toEqual([]);
  });
  it("keeps base folders in place (E36)", () => {
    const before = one("JNG-10", [create()]);
    expect(brief(checkLanding(before, one("JNG-11", [create()])))).toEqual(["base-folder-removed JNG-10"]);
    expect(brief(checkLanding(before, tree({ tickets: {} })))).toEqual(["base-folder-removed JNG-10"]);
  });
  it("runs an import alone (E35)", () => {
    const appended = plus({ "JNG-10": imported, "T-3": { events: [create(), move("todo", "done")] } });
    const rewritten = plus({ "JNG-10": imported });
    setKey(rewritten, "tickets/T-3/ticket.md", "rank", "5");
    for (const head of [appended, rewritten]) expect(brief(checkLanding(base(), head, allow))).toEqual(["import-not-allowed T-3"]);
    const removed = tree({ tickets: { "T-3": {}, "JNG-10": imported } });
    expect(brief(checkLanding(base(), removed, allow))).toEqual(["base-folder-removed JNG-9"]);
    const cfg = tree({ config: config((c) => c.modules.push("z")), tickets: { "T-3": {}, "JNG-9": {}, "JNG-10": imported } });
    expect(checkLanding(base(), cfg, allow)).toEqual([]);
    expect(checkLanding(base(), plus({ "JNG-10": imported }), allow)).toEqual([]);
  });
  it("lets a branch renumber its own ticket (E37)", () => {
    const t5 = [create(), link("relates_to", "T-901")];
    const spec = (key: string, list: Event[]) => tree({ tickets: { "T-5": { events: list }, [key]: { events: [create(), link("relates_to", "T-5")] } } });
    const head = spec("T-902", [...t5, unlink("relates_to", "T-901"), link("relates_to", "T-902")]);
    expect(checkLanding(tree({ tickets: { "T-5": {} } }), head)).toEqual([]);
  });
  it("accepts a base without tickets/ (X8)", () => {
    const empty: Files = new Map([["README.md", "x"]]);
    expect(checkLanding(empty, one("T-1", [create()]))).toEqual([]);
    expect(rules(checkLanding(empty, one("T-1", imported.events as Event[])))).toEqual(["import-not-allowed"]);
    expect(checkLanding(empty, one("T-1", imported.events as Event[]), allow)).toEqual([]);
  });
});

describe("base events", () => {
  const path = "tickets/T-1/events.jsonl";
  const list = [create(), move("todo", "not-planned", { id: "AAAAAA" }), { op: "assign", assignee: "Jane Doe", id: "BBBBBB" }];
  const base = one("T-1", list);
  const lines = text(base, path).trimEnd().split("\n");
  const head = (next: string[]) => {
    const files = new Map(base).set(path, `${next.join("\n")}\n`);
    return checkLanding(base, regenerateAll(files)).map((d) => `${d.rule} ${d.eventId}`);
  };
  const [L1, L2, L3] = lines;
  const added = events({ op: "edit", fields: ["title"], id: "CCCCCC", ts: "2026-11-01T10:30:00Z" }).trimEnd();

  it("must stay, byte for byte and in order (E51)", () => {
    expect(head([L1, L3])).toEqual(["base-event-missing AAAAAA"]);
    expect(head([L1, L3, L2])).toEqual(["base-event-changed BBBBBB"]);
    expect(head([L1, L2.replace('{"id":', '{"id": '), L3])).toEqual(["base-event-changed AAAAAA"]);
    const reordered = JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(L2)).reverse()));
    expect(head([L1, reordered, L3])).toEqual(["base-event-changed AAAAAA"]);
    for (const next of [[L1, added, L2, L3], [L1, L2, L3, added], [L1, L2, L3, L2], [L1, `${L2}\r`, L3]]) expect(head(next)).toEqual([]);
  });

  it("may hold an identical line twice", () => {
    const twice = new Map(base).set(path, `${[L1, L2, L3, L2].join("\n")}\n`);
    const after = (next: string[]) => checkLanding(twice, regenerateAll(new Map(base).set(path, `${next.join("\n")}\n`))).map((d) => d.rule);
    expect(after([L1, L2, L3, L2, added])).toEqual([]);
    // Two equal lines are one event, so a later copy may go.
    expect(after([L1, L2, L3])).toEqual([]);
    expect(after([L1, L3, L2])).toEqual(["base-event-changed"]);
  });

  it("is never rewritten for a rename (E335)", () => {
    const start = one("T-1", [create(), move("todo", "in-review", { id: "AAAAAA" })]);
    const cfg = config((c) => {
      c.workflow.states[3] = { name: "review", formerly: ["in-review"] };
      for (const map of [c.workflow.category, c.workflow.labels]) {
        map.review = map["in-review"];
        delete map["in-review"];
      }
    });
    const renamed = tree({ config: cfg, tickets: { "T-1": { events: [create(), move("todo", "in-review", { id: "AAAAAA" })] } } });
    expect(text(renamed, "tickets/T-1/ticket.md")).toContain("status: review\n");
    expect(checkLanding(start, renamed)).toEqual([]);
    const rewritten = tree({ config: cfg, tickets: { "T-1": { events: [create(), move("todo", "review", { id: "AAAAAA" })] } } });
    expect(checkLanding(start, rewritten)).toMatchObject([{ rule: "base-event-changed", eventId: "AAAAAA", file: path }]);
  });
});

describe("merging two valid branches", () => {
  const base = [BORN];

  it("stays valid after regeneration (E66)", () => {
    const at = (minute: string) => ({ ts: `2026-11-20T10:${minute}:00Z` });
    const { files, tip, conflicts, raw } = mergeTicket("T-1", base, [move("todo", "in-progress", { id: "AAAAAA", ...at("00") })], [move("todo", "in-progress", { id: "BBBBBB", ...at("01") })]);
    expect(conflicts).toEqual(["tickets/T-1/ticket.md"]);
    expect(text(raw, "tickets/T-1/events.jsonl").trimEnd().split("\n")).toHaveLength(3);
    expect(rules(landed(raw, tip))).toContain("conflict-marker");
    expect(landed(files, tip)).toEqual([]);
    expect(text(files, "tickets/T-1/ticket.md")).toContain("status: in-progress\n");
  });

  it("is invalid when two branches move apart (E67)", () => {
    const { tip, files } = mergeTicket("T-1", base, [move("todo", "in-progress", { id: "AAAAAA", ...D("10:00") })], [move("todo", "not-planned", { id: "BBBBBB", ...D("11:00") })]);
    const stale = landed(files, tip).filter((d) => d.rule === "move-from-stale");
    expect(stale).toMatchObject([{ eventId: "BBBBBB" }]);
    expect(stale[0].message).toContain("in-progress");
  });

  /** Union of several folders' events; static files come from `ours`. */
  const union = (start: Record<string, Event[]>, ours: Record<string, Event[]>, theirs: Record<string, Event[]>, cfg?: Json) => {
    const build = (more: Record<string, Event[]>) => tree({ config: cfg, tickets: Object.fromEntries([...new Set([...Object.keys(start), ...Object.keys(more)])].map((k) => [k, { events: [...(start[k] ?? []), ...(more[k] ?? [])] }])) });
    const [a, b] = [build(ours), build(theirs)];
    const { merged, tip } = mergeBranches(build({}), a, b);
    for (const path of new Set([...a.keys(), ...b.keys()])) if (path.endsWith(".md")) merged.set(path, (a.get(path) ?? b.get(path)) as string);
    return { files: regenerateAll(merged), tip };
  };
  const T = (hour: number, id: string) => ({ id, ts: `2026-11-20T${String(hour).padStart(2, "0")}:00:00Z` });
  const summary = (files: Files, tip: TreeRef) => landed(files, tip).map((d) => d.rule);

  it("reports a link and unlink race until one event repairs it (E68 a)", () => {
    const pair = { "JNG-1": [create(), link("blocks", "JNG-2", T(1, "AAAAA1"))], "JNG-2": [create(), link("is_blocked_by", "JNG-1", T(1, "AAAAA2"))] };
    const { files, tip } = union(
      pair,
      { "JNG-1": [unlink("blocks", "JNG-2", T(2, "BBBBB1"))], "JNG-2": [unlink("is_blocked_by", "JNG-1", T(4, "BBBBB2"))] },
      { "JNG-1": [link("blocks", "JNG-2", T(3, "CCCCC1"))], "JNG-2": [link("is_blocked_by", "JNG-1", T(3, "CCCCC2"))] },
    );
    expect(summary(files, tip)).toEqual(["relation-asymmetric"]);
    const path = "tickets/JNG-1/events.jsonl";
    regenerateAll(files.set(path, text(files, path) + events(unlink("blocks", "JNG-2", T(5, "DDDDDD")))));
    expect(summary(files, tip)).toEqual([]);
  });

  it("reports two re-parentings, and allows a parent cycle (E68 b, c)", () => {
    const start = { "JNG-1": [create()], "JNG-2": [create()], "JNG-30": [create()] };
    const { files, tip } = union(
      start,
      { "JNG-30": [link("parent", "JNG-1", T(1, "AAAAA1"))], "JNG-1": [link("child", "JNG-30", T(1, "AAAAA2"))] },
      { "JNG-30": [link("parent", "JNG-2", T(2, "BBBBB1"))], "JNG-2": [link("child", "JNG-30", T(2, "BBBBB2"))] },
    );
    expect(landed(files, tip)).toMatchObject([{ rule: "relation-asymmetric", file: "tickets/JNG-1/events.jsonl" }]);
    const cycle = union(
      { "JNG-1": [create()], "JNG-2": [create()] },
      { "JNG-1": [link("parent", "JNG-2", T(1, "AAAAA1"))], "JNG-2": [link("child", "JNG-1", T(1, "AAAAA2"))] },
      { "JNG-2": [link("parent", "JNG-1", T(2, "BBBBB1"))], "JNG-1": [link("child", "JNG-2", T(2, "BBBBB2"))] },
    );
    expect(summary(cycle.files, cycle.tip)).toEqual([]);
    expect(text(cycle.files, "tickets/JNG-1/ticket.md")).toContain("parent: JNG-2\n");
    expect(text(cycle.files, "tickets/JNG-2/ticket.md")).toContain("parent: JNG-1\n");
  });

  it("reports one key created twice, retired and removed names (E68 d, e, i, j)", () => {
    const twice = union({ "T-1": [create()] }, { "JNG-40": [create("todo", { id: "AAAAAA" })] }, { "JNG-40": [create("todo", { id: "BBBBBB" })] });
    expect(summary(twice.files, twice.tip)).toEqual(["create-duplicate", "create-in-base-folder"]);
    const retired = config((c) => {
      c.workflow.states.push({ name: "blocked", retired: true });
      c.workflow.category.blocked = "in-progress";
      c.resolutions = ["Fixed", { name: "Duplicate", retired: true }];
    });
    const run = (e: Event, cfg: Json) => {
      const { files, tip } = union({ "T-1": [create()] }, {}, { "T-1": [{ ...e, ...T(1, "AAAAAA") }] }, cfg);
      return landed(files, tip);
    };
    expect(run(move("todo", "blocked"), retired)).toMatchObject([{ rule: "name-retired", file: "tickets/T-1/ticket.md" }]);
    expect(run(move("todo", "not-planned", { resolution: "Duplicate" }), retired)).toMatchObject([{ rule: "name-retired", file: "tickets/T-1/ticket.md" }]);
    const removed = config((c) => (c.resolutions = ["Fixed"]));
    expect(run(move("todo", "not-planned", { resolution: "Duplicate" }), removed)).toMatchObject([{ rule: "name-unknown", eventId: "AAAAAA" }]);
  });

  it("reports id collisions of comments and attachments; static edits conflict in git (E68 f, g, h)", () => {
    const block = (body: string) => `### 2026-11-05 10:00 · Jane Doe · c-100\n\n${body}\n\n`;
    const path = "tickets/T-1/comments.md";
    const files = tree({ tickets: { "T-1": { comments: block("a") + block("b") } } });
    expect(brief(check(files))).toEqual([`id-duplicate ${path.slice(8)}`]);
    const row = (file: string) => ["a-7K2M9P", file, "https://x.example/a", "", "text/plain", "", "Jane Doe", "2026-11-06T10:00:00Z"];
    const attachments = tree({ tickets: { "T-1": { attachments: [row("a")] } } });
    const at = "tickets/T-1/attachments.md";
    attachments.set(at, `${text(attachments, at).replace("count: 1", "count: 2")}| ${row("b").join(" | ")} |\n`);
    expect(rules(check(attachments))).toEqual(["id-duplicate"]);
    const titled = (title: string) => tree({ tickets: { "T-1": { static: { title } } } });
    expect(mergeBranches(titled("a"), titled("b"), titled("c")).conflicts).toEqual(["tickets/T-1/ticket.md"]);
  });

  it("conflicts on comments.md; the producer unions and regenerates (E70)", () => {
    const block = (minute: string, id: string, body: string) => `### ${minute} · Jane Doe · ${id}\n\n${body}\n\n`;
    const [c1, c3] = [block("2026-11-03 10:00", "c-1", "one"), block("2026-11-05 10:00", "c-3", "three")];
    const c2 = block("2026-11-04 09:00", "c-2", "two\n\nmore");
    const make = (...blocks: string[]) => tree({ tickets: { "T-1": { events: base, comments: blocks.join("") } } });
    const { conflicts, tip } = mergeBranches(make(c1), make(c1, c3), make(c1, c2));
    expect(conflicts).toContain("tickets/T-1/comments.md");
    expect(conflicts).not.toContain("tickets/T-1/events.jsonl");
    const files = make(c1);
    const path = "tickets/T-1/comments.md";
    files.set(path, `${text(files, path)}\n${c3}${c2}\n\n`);
    regenerateAll(files);
    expect(text(files, path).split("---\n")[2]).toBe(`# Comments on T-1\n\n${c1}${c2}${c3}`.trimEnd().concat("\n"));
    expect(landed(files, tip)).toEqual([]);
  });

  it("never loses an event to a broken last line (X15)", () => {
    const path = "tickets/T-1/events.jsonl";
    const files = (last: string) => new Map(one("T-1", base)).set(path, last);
    const start = events(...base);
    const second = events({ op: "assign", assignee: "Jane Doe", ...T(1, "AAAAAA") });
    const { merged, tip } = mergeBranches(files(start), files(start.trimEnd()), files(start + second));
    const found = landed(merged, tip).filter((d) => d.file === path);
    const reported = found.length > 0 && found.every((d) => ["event-line-end", "event-parse"].includes(d.rule));
    expect(reported || parseEvents(text(merged, path)).events.length === 2).toBe(true);
    // The other artefact of a missing newline: two events joined on one line.
    const joined = start.trimEnd() + second;
    expect(landed(files(joined), tip).some((d) => d.rule === "event-parse" && d.line === 1)).toBe(true);
  });
});

describe("move starts from the folded status (E72)", () => {
  const run = (before: Event[], added: Event, spec: TicketSpec = {}, cfg?: Json) =>
    checkLanding(tree({ tickets: { "T-1": { events: before, ...spec } }, config: cfg }), tree({ tickets: { "T-1": { events: [...before, added], ...spec } }, config: cfg }));
  const cancelled = [BORN, move("todo", "not-planned", { id: "AAAAAA", ...D("10:00") })];
  const stale = move("todo", "in-progress", { id: "7K2M9P", ...D("11:00") });

  it("reports a stale start and only with a base (a, b, g)", () => {
    const found = run(cancelled, stale);
    expect(found).toMatchObject([{ rule: "move-from-stale", eventId: "7K2M9P" }]);
    expect(found[0].message).toContain("not-planned");
    expect(run(cancelled, { ...stale, ...D("09:00") })).toEqual([]);
    expect(check(one("T-1", [...cancelled, stale]))).toEqual([]);
  });
  it("lets no-ops and imported history pass (c, d, f)", () => {
    const start = BORN;
    expect(run([start, move("todo", "in-progress", { id: "AAAAAA", ...D("10:00") })], move("todo", "in-progress", { id: "BBBBBB", ...D("11:00") }))).toEqual([]);
    const done = [start, move("todo", "done", { id: "AAAAAA", resolution: "Fixed", ...D("10:00") })];
    const again = (resolution: string) => run(done, move("in-review", "done", { id: "BBBBBB", resolution, ...D("11:00") }));
    expect(again("Fixed")).toEqual([]);
    expect(rules(again("Duplicate"))).toEqual(["move-from-stale"]);
    const imported = one("T-1", [create("todo", SRC), move("in-review", "done", SRC)]);
    expect(checkLanding(tree({ tickets: {} }), imported, { allowImport: true })).toEqual([]);
  });
  it("compares after a rename (e)", () => {
    const cfg = config((c) => {
      c.workflow.states[3] = { name: "review", formerly: ["in-review"] };
      for (const map of [c.workflow.category, c.workflow.labels]) {
        map.review = map["in-review"];
        delete map["in-review"];
      }
    });
    const before = [BORN, move("todo", "in-review", { id: "AAAAAA", ...D("10:00") })];
    expect(run(before, move("review", "done", { id: "BBBBBB", ...D("11:00") }), {}, cfg)).toEqual([]);
  });
});

describe("config and schema edits on two branches", () => {
  const start = () => tree();
  const merged = (cfg: Json, schemas: Record<string, unknown> = {}, tickets: Record<string, TicketSpec> = { "T-1": {} }) => tree({ config: cfg, schemas, tickets });

  it("catches a ticket written to the old type name (E356)", () => {
    const cfg = config((c) => (c.types[3] = { name: "Defect", formerly: ["Bug"] }));
    const found = checkLanding(start(), merged(cfg, {}, { "T-1": { static: { type: "Defect" } }, "T-9": {} }));
    expect(brief(found)).toEqual(["name-former T-9/ticket.md"]);
  });
  it("catches rules broken by the combination (E359)", () => {
    const ticket = schema("ticket");
    ticket.properties.team = { type: "string" };
    const team = config((c) => c.relations.push({ name: "team", inverse: "team_of" }));
    expect(rules(checkLanding(start(), merged(team, { ticket })))).toEqual(["config-reserved-relation"]);
    const withStates = (edit: (states: Json[]) => void) =>
      config((c) => {
        edit(c.workflow.states);
        c.workflow.category.qa = "in-progress";
      });
    const reused = withStates((s) => {
      s[3] = { name: "in-review", formerly: ["qa"] };
      s.push("qa");
    });
    expect(rules(checkLanding(start(), merged(reused)))).toEqual(["name-reused"]);
    const claimed = config((c) => {
      c.workflow.states[2] = { name: "in-progress", formerly: ["old"] };
      c.workflow.states[3] = { name: "in-review", formerly: ["old"] };
    });
    expect(rules(checkLanding(start(), merged(claimed)))).toEqual(["name-former-claimed"]);
  });
});

describe("states edited while history uses them", () => {
  const withQa = (category: string, extra: (c: Json) => void = () => {}) =>
    config((c) => {
      c.workflow.states.splice(4, 0, "qa", "closed");
      Object.assign(c.workflow.category, { qa: category, closed: "done" });
      extra(c);
    });
  const history = { "T-5": { events: [create(), move("todo", "qa")] }, "T-6": { events: [create(), move("todo", "closed"), move("closed", "todo")] } };

  it("freezes only the done boundary (E368)", () => {
    const base = tree({ config: withQa("in-progress"), tickets: history });
    const edited = (cfg: Json) => new Map(base).set("tickets/config.yaml", text(tree({ config: cfg, tickets: {} }), "tickets/config.yaml"));
    const open = edited(withQa("todo"));
    const found = checkLanding(base, open);
    expect(brief(found)).toEqual(["derived-mismatch T-5/ticket.md"]);
    expect(found[0].message).toContain("status_category");
    expect(checkLanding(base, regenerateAll(open))).toEqual([]);
    for (const [cfg, name] of [[withQa("done"), "`qa`"], [withQa("in-progress", (c) => (c.workflow.category.closed = "in-progress")), "`closed`"]] as const) {
      const crossed = checkLanding(base, regenerateAll(edited(cfg)));
      expect(brief(crossed)).toEqual(["config-edit-dependent config.yaml"]);
      expect(crossed[0].message).toContain(name);
    }
  });

  it("rejects a merge of two states through formerly (E370)", () => {
    const rename = (states: (c: Json) => void) =>
      config((c) => {
        states(c);
        delete c.workflow.category.qa;
      });
    const both = tree({ config: withQa("in-progress"), tickets: { "T-5": history["T-5"] } });
    const mergedCfg = rename((c) => {
      c.workflow.states[3] = { name: "in-review", formerly: ["qa"] };
      c.workflow.states.push("closed");
      c.workflow.category.closed = "done";
    });
    const found = checkLanding(both, tree({ config: mergedCfg, tickets: { "T-5": history["T-5"] } }));
    expect(brief(found)).toEqual(["name-reused config.yaml"]);
    expect(found[0].message).toContain("`qa`");
    const renamed = rename((c) => {
      c.workflow.states.splice(4, 0, { name: "testing", formerly: ["qa"] }, "closed");
      Object.assign(c.workflow.category, { testing: "in-progress", closed: "done" });
    });
    expect(checkLanding(both, tree({ config: renamed, tickets: { "T-5": history["T-5"] } }))).toEqual([]);
  });
});

it("gives the same result for any order of union lines (E9)", () => {
  const files = one("T-1", [create(), move("todo", "in-progress"), move("in-progress", "done", { resolution: "Fixed" })]);
  const path = "tickets/T-1/events.jsonl";
  const lines = text(files, path).trimEnd().split("\n");
  const next = random(5);
  for (let i = 0; i < 5; i++) expect(check(new Map(files).set(path, `${shuffle(lines, next).join("\n")}\n`))).toEqual([]);
});
