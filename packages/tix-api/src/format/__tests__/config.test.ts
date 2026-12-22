import { describe, expect, it } from "vitest";
import { checkTree, derive, regenerate } from "../index.js";
import { adapter, brief, check, config, create, type Event, errors, type Files, folder, folderSources, type Json, link, move, random, ref, regenerateAll, rules, schema, setKey, shuffle, type TicketSpec, text, tree, unlink } from "./helpers/fixture.js";

const CONFIG = "tickets/config.yaml";
const TICKET = "tickets/T-1/ticket.md";
/** Diagnostics of a config alone, without its folders. */
const judged = (edit: (c: Json) => void) => check(tree({ config: config(edit), tickets: {} }));
const briefly = (edit: (c: Json) => void) => brief(judged(edit)).map((b) => b.replace(" config.yaml", ""));
/** Rename a state in the list and in the maps keyed by it. */
const renameState = (c: Json, from: string, to: string, formerly = [from]) => {
  const at = c.workflow.states.findIndex((s: Json) => (s.name ?? s) === from);
  c.workflow.states[at] = { name: to, formerly };
  for (const map of [c.workflow.category, c.workflow.labels]) {
    if (from in map) map[to] = map[from];
    delete map[from];
  }
  for (const key of ["initial", "start", "ready"]) if (c.workflow[key] === from) c.workflow[key] = to;
};
const retireState = (c: Json, name: string, category = "in-progress") => {
  c.workflow.states.push({ name, retired: true });
  c.workflow.category[name] = category;
};
const state = (list: Event[], cfg: Json) => derive(folderSources("T-1", { events: list }), cfg).derived?.ticket.frontmatter;
const one = (events: Event[], cfg: Json, spec: TicketSpec = {}): Files => tree({ config: cfg, tickets: { "T-1": { events, ...spec } } });

describe("config.yaml", () => {
  it("defines the values tickets use (E179)", () => {
    for (const [key, value] of [["status", "wip"], ["type", "Epicc"], ["priority", "P0"], ["resolution", "Nope"]]) {
      const found = check(setKey(tree(), TICKET, key, value));
      expect(found).toMatchObject([{ severity: "error", file: TICKET }]);
      expect(found[0].message).toContain(value);
    }
  });
  it("is closed (E181, E74)", () => {
    expect(briefly((c) => (c.attachments = { lfs: true }))).toEqual(["schema-unknown-key"]);
    expect(judged((c) => (c.attachments = { lfs: true }))[0].message).toContain("attachments");
    expect(briefly((c) => (c.workflow.category.todo = "blocked"))).toContain("schema-value");
    expect(briefly((c) => (c.workflow.transitions = [{ from: "todo", to: "done" }]))).toEqual(["schema-unknown-key"]);
    expect(briefly((c) => (c.workflow.retired_transitions = []))).toEqual(["schema-unknown-key"]);
  });

  it.each([
    "kb", "parent", "child", "title", "description", "aliases", "keywords", "tags", "status", "author", "category", "date", "authors", "count", "themes", "first", "last", "children", "changes", "prs", "commits", "rank", "schema", "key",
  ])("reserves the relation name %s (E180, E183)", (name) => {
    for (const pair of [{ name, inverse: "other" }, { name: "other", inverse: name }]) {
      const found = judged((c) => c.relations.push(pair));
      expect(brief(found)).toEqual(["config-reserved-relation config.yaml"]);
      expect(found[0].message).toContain(`\`${name}\``);
    }
  });
  it("checks relation names in code (E184)", () => {
    for (const name of ["Blocks", "1x", "x-y"]) expect(briefly((c) => c.relations.push({ name, inverse: "other" }))).toEqual(["schema-value"]);
    for (const name of ["x", "x_1"]) expect(briefly((c) => c.relations.push({ name, inverse: "other" }))).toEqual([]);
  });

  it("checks initial, start and ready (E182, E316, E357)", () => {
    const retire = (c: Json) => retireState(c, "blocked");
    const cases: [key: string, value: string, expected: string[]][] = [
      ["initial", "done", ["workflow-ref"]], ["initial", "not-planned", ["workflow-ref"]], ["initial", "blocked", ["name-retired"]], ["initial", "wip", ["name-unknown"]], ["initial", "backlog", []],
      ["start", "todo", ["workflow-ref"]], ["start", "done", ["workflow-ref"]], ["start", "blocked", ["name-retired"]], ["start", "wip", ["name-unknown"]], ["start", "in-review", []],
      ["ready", "in-progress", ["workflow-ref"]], ["ready", "not-planned", ["workflow-ref"]], ["ready", "blocked", ["name-retired"]], ["ready", "wip", ["name-unknown"]], ["ready", "backlog", []],
    ];
    for (const [key, value, expected] of cases) {
      const found = briefly((c) => {
        retire(c);
        c.workflow[key] = value;
      });
      expect(found, `${key}: ${value}`).toEqual(expected);
    }
    for (const key of ["start", "ready"]) expect(briefly((c) => delete c.workflow[key])).toEqual(["schema-missing-key"]);
    expect(briefly((c) => renameState(c, "in-progress", "doing"))).toEqual([]);
    const former = judged((c) => {
      renameState(c, "in-progress", "doing");
      c.workflow.start = "in-progress";
    });
    expect(rules(former)).toEqual(["name-former"]);
    expect(former[0].message).toContain("doing");
    expect(check(one([create("not-planned")], config()))).toMatchObject([{ rule: "create-status", severity: "error" }]);
  });

  it("labels active states with safe strings (E211)", () => {
    const label = (state: string, value: string, edit: (c: Json) => void = () => {}) =>
      briefly((c) => {
        edit(c);
        c.workflow.labels[state] = value;
      });
    expect(label("wip", "WIP")).toEqual(["workflow-label"]);
    for (const value of ['Say "hi"', "C:\\x", "a\tb", "", " x"]) expect(label("todo", value)).toEqual(["workflow-label"]);
    expect(label("todo", "To do")).toEqual([]);
    // "Workflow labels": a retired state is name-retired, a former name name-former.
    expect(label("blocked", "x", (c) => retireState(c, "blocked"))).toEqual(["name-retired"]);
    expect(label("in-review", "x", (c) => renameState(c, "in-review", "review"))).toEqual(["name-former"]);
  });

  it("survives a symlinked or oversized file (X45)", () => {
    const files = setKey(tree(), TICKET, "rank", "-1");
    const linked = adapter(files, { types: { [CONFIG]: "symlink" } });
    expect(brief(checkTree(linked, [...files.keys()]))).toEqual(["schema-value T-1/ticket.md", "symlink config.yaml"]);
    expect(linked.log.reads).not.toContain(CONFIG);
    const padded = (bytes: number) => {
      const source = text(tree(), CONFIG);
      return check(tree().set(CONFIG, `${source}#${"x".repeat(bytes - Buffer.byteLength(source) - 2)}\n`));
    };
    expect(padded(131_072)).toEqual([]);
    expect(brief(padded(131_073))).toEqual(["size-limit config.yaml"]);
    files.set(CONFIG, "x".repeat(9 * 1024 * 1024));
    expect(brief(check(files))).toEqual(["schema-value T-1/ticket.md", "size-limit config.yaml"]);
  });
});

describe("people and modules", () => {
  it("rejects an address anywhere (E217)", () => {
    const mail = "jane@example.com";
    const comments = (author: string) => `### 2026-11-05 10:00 · ${author} · c-1\n\nx\n`;
    expect(rules(check(setKey(tree(), TICKET, "reporter", mail)))).toEqual(["person-email"]);
    const assigned = check(one([create(), { op: "assign", assignee: mail }], config()));
    expect(brief(assigned)).toEqual(["person-email T-1/events.jsonl", "person-email T-1/ticket.md"]);
    expect(rules(check(one([create(), { op: "assign", assignee: "", actor: mail }], config())))).toEqual(["person-email"]);
    const commented = check(tree({ tickets: { "T-1": { comments: comments(mail) } } }));
    expect(brief(commented)).toEqual(["person-email T-1/comments.md"]);
    expect(briefly((c) => (c.people[mail] = []))).toEqual(["person-email"]);
  });
  it("resolves people by name, alias or bot, case-sensitively (E218)", () => {
    const cfg = config((c) => (c.people = { "Jane Doe": ["jdoe"], "Jos\u00e9": [] }));
    const run = (author: string) => check(tree({ config: cfg, tickets: { "T-1": { comments: `### 2026-11-05 10:00 · ${author} · c-1\n\nx\n` } } }));
    for (const name of ["pi-agent", "jdoe", "Jane Doe", "Jose\u0301"]) expect(run(name), name).toEqual([]);
    for (const name of ["Unknown Person", "jane doe"]) expect(run(name)).toMatchObject([{ rule: "person-unknown", severity: "warning" }]);
  });
  it("wants every static list sorted and without repeats (Static lists are sets)", () => {
    for (const key of ["components", "labels", "fix_versions"]) {
      const files = setKey(tree(), TICKET, key, "[b, a]");
      const found = check(files).filter((d) => !d.message.includes("`tags`"));
      expect(found).toMatchObject([{ rule: "schema-value", file: TICKET }]);
      expect(found[0].message).toContain(`\`${key}\``);
      expect(text(regenerateAll(files), TICKET)).toContain(`${key}: [a, b]\n`);
      expect(check(files)).toEqual([]);
    }
  });
  it("warns about an unknown module and wants a sorted set (E219)", () => {
    const run = (value: string) => check(setKey(tree(), TICKET, "referenced_modules", value)).filter((d) => !d.message.includes("`tags`"));
    expect(run("[old-repo]")).toMatchObject([{ rule: "module-unknown", severity: "warning" }]);
    for (const value of ["[b, a]", "[a, a]"]) expect(run(value)).toMatchObject([{ rule: "schema-value", severity: "error", file: TICKET }]);
  });
});

describe("renames", () => {
  const review = () => config((c) => renameState(c, "in-review", "review"));

  it("keeps old events valid (E192)", () => {
    const list = [create(), move("todo", "in-review")];
    const files = one(list, review());
    expect(check(files)).toEqual([]);
    expect(check(files, { base: ref(files) })).toEqual([]);
    expect(check(files, { base: ref(one([create()], review())) })).toEqual([]);
    expect(state(list, review())).toMatchObject({ status: "review", status_category: "in-progress" });
    expect(text(files, "tickets/T-1/events.jsonl")).toContain('"to":"in-review"');
  });
  it("maps resolutions, relations and repeated renames (E193, E194, E198)", () => {
    const wont = config((c) => (c.resolutions = ["Fixed", { name: "Won't do", formerly: ["Wont fix"] }]));
    const closed = [create(), move("todo", "not-planned", { resolution: "Wont fix" })];
    expect(check(one(closed, wont))).toEqual([]);
    expect(state(closed, wont)?.resolution).toBe("Won't do");
    const pair = config((c) => (c.relations[0] = { name: "blocks", inverse: "blocked_by", inverse_formerly: ["is_blocked_by"] }));
    const files = tree({ config: pair, tickets: { "T-1": { events: [create(), link("is_blocked_by", "JNG-20")] }, "JNG-20": { events: [create(), link("blocks", "T-1")] } } });
    expect(check(files)).toEqual([]);
    expect(text(files, "tickets/T-1/relations.md")).toContain("blocked_by: [JNG-20]\n");
    expect(text(files, "tickets/T-1/relations.md")).not.toContain("is_blocked_by");
    const twice = config((c) => {
      renameState(c, "in-review", "c", ["a", "b"]);
    });
    expect(state([create(), move("todo", "a")], twice)?.status).toBe("c");
    expect(state([create(), move("todo", "a"), move("a", "b")], twice)?.status).toBe("c");
  });

  it("lists the folders a rename leaves behind (E186)", () => {
    const moved: TicketSpec = { events: [create(), move("todo", "in-review")] };
    const files = tree({ tickets: { "T-1": moved, "T-2": moved, "T-3": moved, "T-4": {} } });
    files.set(CONFIG, text(tree({ config: review(), tickets: {} }), CONFIG));
    expect(brief(check(files))).toEqual(["derived-mismatch T-1/ticket.md", "derived-mismatch T-2/ticket.md", "derived-mismatch T-3/ticket.md"]);
    expect(check(regenerateAll(files))).toEqual([]);
  });
  it("reports a removed state on the event that uses it (E187)", () => {
    const before = one([create(), move("todo", "in-review", { id: "AAAAAA" })], config());
    const removed = config((c) => {
      c.workflow.states.splice(3, 1);
      delete c.workflow.category["in-review"];
      delete c.workflow.labels["in-review"];
    });
    const files = new Map(before).set(CONFIG, text(tree({ config: removed, tickets: {} }), CONFIG));
    const withBase = check(files, { base: ref(before) });
    expect(withBase).toMatchObject([{ rule: "config-name-removed", eventId: "AAAAAA" }]);
    expect(withBase[0].message).toMatch(/in-review.*retired: true.*formerly/);
    expect(check(files)).toMatchObject([{ rule: "name-unknown", eventId: "AAAAAA" }]);
  });

  it("wants every name to keep one meaning (E199, E336)", () => {
    const cases: [string, (c: Json) => void, string[], string?][] = [
      ["former name active again", (c) => (c.workflow.states[4] = { name: "done", formerly: ["in-review"] }), ["name-reused"], "in-review"],
      ["own former name", (c) => (c.types = [{ name: "a", formerly: ["a"] }]), ["name-reused"], "a"],
      ["claimed twice", (c) => (c.resolutions = [{ name: "Won't do", formerly: ["Wont fix"] }, { name: "Rejected", formerly: ["Wont fix"] }]), ["name-former-claimed"], "Wont fix"],
      ["another pair's inverse", (c) => (c.relations[0].formerly = ["is_duplicated_by"]), ["name-reused"], "is_duplicated_by"],
      ["a built-in direction", (c) => (c.relations[0].formerly = ["parent"]), ["name-reused"], "parent"],
      ["the built-in inverse", (c) => (c.relations[0].inverse_formerly = ["child"]), ["name-reused"], "child"],
      ["a retired state", (c) => (retireState(c, "blocked"), (c.workflow.states[3] = { name: "in-review", formerly: ["blocked"] })), ["name-reused"], "blocked"],
      ["its own pair's name", (c) => (c.relations[0].inverse_formerly = ["blocks"]), ["name-reused"], "blocks"],
      ["its own pair's inverse", (c) => (c.relations[0].formerly = ["is_blocked_by"]), ["name-reused"], "is_blocked_by"],
      ["two pairs", (c) => ((c.relations[0].formerly = ["precedes"]), (c.relations[1].inverse_formerly = ["precedes"])), ["name-former-claimed"], "precedes"],
      ["an NFC-equal name", (c) => (c.types = ["caf\u00e9", { name: "x", formerly: ["cafe\u0301"] }]), ["name-reused"]],
      ["other name spaces", (c) => ((c.types = ["Bug", { name: "Story", formerly: ["Done"] }]), (c.priorities = ["Bug", { name: "P1", formerly: ["Done"] }])), []],
      ["another case", (c) => (c.resolutions = ["Duplicate", { name: "Rejected", formerly: ["duplicate"] }]), []],
      ["retired without category", (c) => c.workflow.states.push({ name: "blocked", retired: true }), ["schema-missing-key"], "blocked"],
      ["an entry defined twice", (c) => c.types.push("Bug"), ["name-reused"], "Bug"],
    ];
    for (const [name, edit, expected, word] of cases) {
      const found = judged(edit);
      expect(brief(found), name).toEqual(expected.map((r) => `${r} config.yaml`));
      if (word) expect(found[0].message).toContain(`${word}`);
    }
  });
  it("wants a formerly list to be a non-empty set (E199, E348, X46)", () => {
    for (const value of [[], [""], ["a", "a"], "a", null]) {
      expect(briefly((c) => (c.types[0] = { name: "Epic", formerly: value })), JSON.stringify(value)).toEqual(["schema-value"]);
    }
    expect(briefly((c) => (c.relations[0].inverse_formerly = []))).toEqual(["schema-value"]);
  });
  it("keeps both lists of a self-inverse pair equal (E349)", () => {
    const self = (extra: object) => (c: Json) => (c.relations[2] = { name: "relates_to", inverse: "relates_to", ...extra });
    const good = self({ formerly: ["related"], inverse_formerly: ["related"] });
    expect(briefly(good)).toEqual([]);
    expect(briefly(self({ formerly: ["a", "b"], inverse_formerly: ["b", "a"] }))).toEqual([]);
    for (const bad of [{ formerly: ["related"] }, { inverse_formerly: ["related"] }, { formerly: ["a", "b"], inverse_formerly: ["a"] }]) expect(briefly(self(bad))).toEqual(["schema-value"]);
    const files = tree({ config: config(good), tickets: { "T-1": { events: [create(), link("related", "T-2")] }, "T-2": { events: [create(), link("relates_to", "T-1")] } } });
    expect(check(files)).toEqual([]);
    expect(text(files, "tickets/T-1/relations.md")).toContain("relates_to: [T-2]\n");
  });

  it("names every unknown name of an event (E202)", () => {
    const events: Event[] = [move("zz", "done"), move("todo", "zz"), { op: "create", status: "zz" }, link("zz", "X-1"), unlink("zz", "X-1"), move("todo", "done", { resolution: "Zz" })];
    for (const event of events) {
      const list = event.op === "create" ? [{ ...event, id: "AAAAAA" }] : [create(), { ...event, id: "AAAAAA" }];
      const found = check(one(list, config())).filter((d) => d.file.endsWith("events.jsonl"));
      expect(found).toMatchObject([{ rule: "name-unknown", severity: "error", eventId: "AAAAAA" }]);
      expect(found[0].message).toMatch(/[Zz]z.*retired: true.*formerly/);
    }
  });
  it("compares event names after NFC, exactly otherwise (E344)", () => {
    const cfg = config((c) => {
      renameState(c, "in-progress", "caf\u00e9", ["x"]);
      renameState(c, "in-review", "review", ["y"]);
    });
    const list = [create(), move("todo", "cafe\u0301")];
    expect(check(one(list, cfg))).toEqual([]);
    expect(state(list, cfg)?.status).toBe("caf\u00e9");
    for (const event of [move("todo", "not-planned", { resolution: "Won\u2019t do" }), move("todo", "Review")]) {
      expect(check(one([create(), event], cfg)).filter((d) => d.file.endsWith("jsonl"))).toMatchObject([{ rule: "name-unknown", eventId: "000002" }]);
    }
  });
});

describe("retirement", () => {
  it("reports the folder that ends in a retired state, one diagnostic per rule (E74, E208, E210)", () => {
    const retired = config((c) => retireState(c, "blocked"));
    const into = [create(), move("todo", "in-progress"), move("in-progress", "blocked", { id: "AAAAAA" })];
    expect(brief(check(one(into, retired)))).toEqual(["name-retired T-1/ticket.md"]);
    expect(check(one([...into, move("blocked", "backlog")], retired))).toEqual([]);
    const before = one(into.slice(0, 2), retired);
    const stale = one([...into.slice(0, 2), move("todo", "blocked", { id: "AAAAAA" })], retired);
    expect(brief(check(stale, { base: ref(before) }))).toEqual(["move-from-stale T-1/events.jsonl", "name-retired T-1/ticket.md"]);
    const mapped = config((c) => {
      retireState(c, "qa");
      renameState(c, "in-review", "review");
    });
    expect(check(one([create(), move("todo", "in-review"), move("in-review", "qa"), move("qa", "review")], mapped))).toEqual([]);
    const former = config((c) => {
      c.workflow.states.push({ name: "b", formerly: ["a"], retired: true });
      c.workflow.category.b = "in-progress";
      c.relations[0].retired = true;
    });
    const files = tree({
      config: former,
      tickets: { "T-1": { events: [create(), move("todo", "a")] }, "T-2": { events: [create(), link("blocks", "T-3")] }, "T-3": { events: [create(), link("is_blocked_by", "T-2")] } },
    });
    expect(brief(check(files))).toEqual(["name-retired T-1/ticket.md", "name-retired T-2/relations.md", "name-retired T-3/relations.md"]);
  });
  it("keeps a retired pair resolvable until both sides unlink (E311)", () => {
    for (const [forward, back] of [["blocks", "is_blocked_by"], ["relates_to", "relates_to"]]) {
      const cfg = config((c) => (c.relations.find((r: Json) => r.name === forward).retired = true));
      expect(check(tree({ config: cfg, tickets: {} }))).toEqual([]);
      const build = (undo: boolean) =>
        tree({ config: cfg, tickets: { "T-1": { events: [create(), link(forward, "JNG-20"), ...(undo ? [unlink(forward, "JNG-20")] : [])] }, "JNG-20": { events: [create(), link(back, "T-1"), ...(undo ? [unlink(back, "T-1")] : [])] } } });
      expect(rules(check(build(false)))).toEqual(["name-retired", "name-retired"]);
      expect(check(build(true), { base: ref(build(false)) })).toEqual([]);
    }
  });
  it("reads an entry as a bare name or a map (E341)", () => {
    const entry = (value: unknown) =>
      config((c) => {
        c.workflow.states.push(value);
        c.workflow.category.blocked = "in-progress";
      });
    const list = [create(), move("todo", "blocked")];
    expect(check(one(list, entry({ name: "blocked", retired: false })))).toEqual([]);
    for (const retired of ["yes", "true"]) {
      const files = one([create()], entry("blocked"));
      const source = text(files, CONFIG).replace("    - blocked\n", `    - {name: blocked, retired: ${retired === "yes" ? "yes" : '"true"'}}\n`);
      expect(brief(check(files.set(CONFIG, source)))).toEqual(["schema-value config.yaml"]);
    }
    const mapped = config((c) => (c.types = c.types.map((name: string) => ({ name }))));
    expect(folder("T-1", { events: list.slice(0, 1) }, mapped)).toEqual(folder("T-1", { events: list.slice(0, 1) }, config()));
    expect(check(tree({ config: mapped }))).toEqual([]);
  });
});

describe("current files use active names (E326, E347, E350)", () => {
  const typed = (type: string, edit: (c: Json) => void) => check(tree({ config: config(edit), tickets: { "T-1": { static: { type } } } }));
  it("lists every retired or former value", () => {
    const retired = config((c) => (c.types = ["Bug", { name: "Story", retired: true }]));
    const spec: TicketSpec = { static: { type: "Story" } };
    expect(brief(check(tree({ config: retired, tickets: { "T-1": spec, "T-2": spec, "T-3": {} } })))).toEqual(["name-retired T-1/ticket.md", "name-retired T-2/ticket.md"]);
    const p1 = config((c) => (c.priorities = [{ name: "P1", formerly: ["High"] }]));
    const found = check(tree({ config: p1 }));
    expect(rules(found)).toEqual(["name-former"]);
    expect(found[0].message).toContain("P1");
  });
  it("calls a former name of a retired entry retired", () => {
    const edit = (c: Json) => (c.types = [{ name: "Feature", retired: true, formerly: ["Story"] }, { name: "Epic", formerly: ["Saga"] }]);
    for (const type of ["Story", "Feature"]) expect(rules(typed(type, edit))).toEqual(["name-retired"]);
    const saga = typed("Saga", edit);
    expect(rules(saga)).toEqual(["name-former"]);
    expect(saga[0].message).toContain("Epic");
  });
  it("applies to every map and reference in config.yaml", () => {
    const former = (edit: (c: Json) => void) =>
      judged((c) => {
        renameState(c, "in-review", "review");
        edit(c);
      });
    const cases: ((c: Json) => void)[] = [
      (c) => ((c.workflow.category["in-review"] = "in-progress"), delete c.workflow.category.review),
      (c) => (c.workflow.labels["in-review"] = "In review"),
      (c) => c.search_weights.push({ when: { status: "in-review" }, factor: 0.5 }),
      (c) => (c.workflow.start = "in-review"),
    ];
    for (const edit of cases) {
      const found = former(edit);
      expect(brief(found)).toEqual(["name-former config.yaml"]);
      expect(found[0].message).toContain("`review`");
    }
    expect(judged((c) => retireState(c, "blocked"))).toEqual([]);
    expect(briefly((c) => (retireState(c, "blocked"), c.search_weights.push({ when: { status: "blocked" }, factor: 0.5 })))).toEqual(["name-retired"]);
    expect(briefly((c) => c.search_weights.push({ when: { status: "wip" }, factor: 0.5 }))).toEqual(["name-unknown"]);
    expect(briefly((c) => c.search_weights.push({ when: { status: "Done", type: "bug" }, factor: 0.5 }))).toEqual([]);
  });
});

it("renders the same whatever the order of config.yaml (E185)", () => {
  const tickets = {
    "T-1": { events: [create(), link("blocks", "T-2"), link("relates_to", "T-2"), move("todo", "done", { resolution: "Fixed" })], static: { referenced_modules: "[a, b]" }, comments: "### 2026-11-05 10:00 · Jane Doe · c-1\nthemes: decision, evidence\n\nx\n" },
    "T-2": { events: [create(), link("is_blocked_by", "T-1"), link("relates_to", "T-1")] },
  };
  const plain = tree({ tickets });
  const next = random(9);
  for (let seed = 0; seed < 5; seed++) {
    const cfg = config((c) => {
      for (const key of ["relations", "types", "modules", "bots", "comment_themes"]) c[key] = shuffle(c[key], next);
      c.workflow.states = shuffle(c.workflow.states, next);
      c.people = Object.fromEntries(shuffle(Object.entries(c.people), next));
    });
    const files = tree({ config: cfg, tickets });
    expect(check(files)).toEqual([]);
    for (const [path, content] of plain) if (path.startsWith("tickets/T-")) expect(files.get(path)).toBe(content);
  }
});

it("keeps regenerate and check in step on repo schemas", () => {
  const ticket = schema("ticket");
  ticket.properties.team = { type: "string" };
  const files = tree({ schemas: { ticket }, tickets: { "T-1": { static: { team: "core" } } } });
  expect(errors(regenerate({ "ticket.md": text(files, TICKET), "events.jsonl": text(files, "tickets/T-1/events.jsonl") }, config(), { schemas: { ticket } }).diagnostics)).toEqual([]);
  expect(check(files)).toEqual([]);
});
