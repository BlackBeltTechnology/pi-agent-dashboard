import { describe, expect, it, vi } from "vitest";
import { type Derived, derive, type FolderFiles, parseEvents, readFolderState, regenerate } from "../index.js";
import { brief, check, config, create, type Event, edit, errors, events, type Files, folder, folderSources, type Json, link, move, pointer, random, regenerateAll, rules, setKey, shuffle, type TicketSpec, text, tree, unlink } from "./helpers/fixture.js";

const OID = "a".repeat(64);
const comment = (minute: string, author: string, id: string, themes?: string, body = "Text.") =>
  `### ${minute} · ${author} · ${id}\n${themes === undefined ? "" : `themes: ${themes}\n`}\n${body}\n\n`;
const row = (id: string, created: string, size = "10", type = "image/png") => [id, `${id}.png`, `attachments/${id}-${id}.png`, size, type, OID, "Jane Doe", created];
const remote = (id: string, location: string, type = "text/plain") => [id, "a", location, "", type, "", "Jane Doe", "2026-11-06T10:00:00Z"];

const derived = (spec: TicketSpec, cfg: Json = config(), key = "JNG-10"): Derived => {
  const result = derive(folderSources(key, spec), cfg);
  expect(errors(result.diagnostics)).toEqual([]);
  return result.derived as Derived;
};
const relations = (list: Event[], cfg?: Json) => derived({ events: [create(), ...list] }, cfg).relations;
const change = (path: string, name = path.split("/").at(-1) as string, op = "link"): Event => ({ op, change: name, path });
const PR = (n: number, op = "link"): Event => ({ op, pr: `https://github.com/o/r/pull/${n}` });

/** One ticket with every derived part populated, plus its neighbour. */
const rich = (): Files =>
  tree({
    tickets: {
      "JNG-10": {
        events: [create(), link("blocks", "JNG-20"), link("parent", "JNG-1"), change("openspec/changes/x"), PR(7), { op: "assign", assignee: "Jane Doe" }, move("todo", "done", { resolution: "Fixed" })],
        static: { components: "[ESM]" },
        comments: comment("2026-11-05 10:00", "Jane Doe", "c-1", "decision"),
        attachments: [row("58123", "2026-11-06T10:00:00Z")],
        files: { "58123-58123.png": pointer(OID, 10) },
      },
      "JNG-20": { events: [create(), link("is_blocked_by", "JNG-10")], static: { title: "Zebra outage" } },
      "JNG-1": { events: [create(), link("child", "JNG-10")] },
    },
    extra: { "openspec/changes/x/proposal.md": "x" },
  });
const T10 = "tickets/JNG-10/";

describe("folder input", () => {
  it("folds events and ignores committed derived keys (E13)", () => {
    const files = folder("JNG-10", { events: [create()] }, config()) as FolderFiles;
    const stale = (files["ticket.md"] as string)
      .replace("status: todo\nstatus_category: todo\nresolution:\n", "status: done\nstatus_category: done\nresolution: Fixed\n")
      .replace("resolved:\n", "resolved: 2026-11-01\n");
    expect(stale).toContain("status: done");
    const { files: out } = regenerate({ ...files, "ticket.md": stale }, config());
    expect(out["ticket.md"]).toBe(files["ticket.md"]);
    expect(out["ticket.md"]).toContain("status: todo\nstatus_category: todo\nresolution:\nassignee:\n");
    expect(readFolderState({ "ticket.md": stale }, config()).state).toMatchObject({ status: "done", resolution: "Fixed", assignee: "" });
  });

  it("parses any text without throwing (E15)", () => {
    const good = events(create());
    const { events: list, diagnostics } = parseEvents(`${good}\n{"id":\n[]\n"str"\nnull\n\uFEFF${good}${good.trimEnd()}`);
    expect(list).toHaveLength(1);
    expect(diagnostics.map((d) => d.line)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it("folds same-instant events by id after the create (E270)", () => {
    const at = (id: string, ts: string) => ({ id, ts: `2026-01-01T${ts}:00Z` });
    const list = [
      create("todo", at("ZZZZZZ", "10:00")),
      link("blocks", "X-1", { url: "https://x.example/b", ...at("00000B", "11:00") }),
      link("blocks", "X-1", { url: "https://x.example/a", ...at("00000A", "11:00") }),
    ];
    expect(relations(list.slice(1))?.body).toContain("[X-1](https://x.example/b)");
    expect(relations([list[2], list[1]])?.body).toContain("[X-1](https://x.example/b)");
  });

  it.each([
    "Updated the login flow so that sessions survive.",
    "Created 2024-01-01 by the old importer.",
    "Parent: [the design](../../docs/design.md)",
    "Updated 2026-11-23T14:22:18Z and later.",
  ])("keeps a description that starts with %j", (line) => {
    const sources = folderSources("JNG-10", {});
    const ticket = (sources["ticket.md"] as string).replace("Created 2026-11-01\n\nText.", `${line}\n\nMore.`);
    expect(ticket).toContain(line);
    const out = regenerate({ ...sources, "ticket.md": ticket }, config()).files["ticket.md"] as string;
    expect(out).toMatch(/\n# A ticket\n\nCreated 2026-11-01T10:00:00Z · Updated [^\n]+\n\n/);
    expect(out.endsWith(`\n\n${line}\n\nMore.\n`)).toBe(true);
    expect(regenerate({ ...sources, "ticket.md": out }, config()).files["ticket.md"]).toBe(out);
  });

  it("replaces a facts line with trailing spaces", () => {
    const sources = folderSources("JNG-10", {});
    const ticket = (sources["ticket.md"] as string).replace("\nCreated 2026-11-01\n", "\nCreated 2026-11-01  \nParent: [JNG-1](../JNG-1/ticket.md)\n");
    expect(regenerate({ ...sources, "ticket.md": ticket }, config())).toEqual(regenerate(sources, config()));
  });

  it("does not derive from a `created` that is no date", () => {
    for (const created of ["2024-01-01T10:00:00+02:00", "yesterday", "2024-02-30", "5"]) {
      const sources = folderSources("JNG-10", { events: "", static: { created, imported_from: "https://x.example" } });
      expect(regenerate(sources, config())).toMatchObject({ files: {}, diagnostics: [{ rule: "schema-value" }] });
    }
  });

  it("writes the title once when a blank line precedes it", () => {
    const sources = folderSources("JNG-10", {});
    const ticket = (sources["ticket.md"] as string).replace("---\n# A ticket", "---\n\n# A ticket");
    expect(regenerate({ ...sources, "ticket.md": ticket }, config())).toEqual(regenerate(sources, config()));
  });

  it("recovers, sorts and keeps comment blocks (E14)", () => {
    const late = comment("2026-11-24 08:00", "Jane Doe", "n-7K2M9P", undefined, "```\n### heading\n```");
    const early = comment("2021-03-02 10:11", "Jane Doe", "c-120901");
    const sources = folderSources("JNG-10", { comments: late + early });
    sources["comments.md"] = sources["comments.md"]?.replace("key: JNG-10\n", "key: JNG-10\ncount: 99\n");
    const out = regenerate(sources, config()).files["comments.md"] as string;
    expect(out).toMatch(/count: 2\n[\s\S]*first: 2021-03-02\nlast: 2026-11-24\n/);
    expect(out.split("---\n")[2]).toBe(`# Comments on JNG-10\n\n${early}${late}`.trimEnd().concat("\n"));
  });

  it("returns diagnostics and no files for an unreadable static block (X3)", () => {
    const sources = folderSources("JNG-10", {});
    const ticket = sources["ticket.md"] as string;
    const conflicted = ticket.replace("title: A ticket\n", "<<<<<<< HEAD\ntitle: a\n=======\ntitle: b\n>>>>>>> develop\n");
    for (const [source, rule] of [[conflicted, "conflict-marker"], [ticket.replace("title:", "title: x\ntitle:"), "frontmatter-parse"]]) {
      const files = { ...sources, "ticket.md": source };
      expect(regenerate(files, config())).toMatchObject({ files: {}, diagnostics: [{ rule, severity: "error" }] });
      const result = derive(files, config());
      expect(result.derived).toBeUndefined();
      expect(rules(result.diagnostics)).toEqual([rule]);
    }
    expect(derive({}, config()).diagnostics).toHaveLength(1);
  });

  it("refuses to rewrite a static value it cannot read, and replaces a derived one", () => {
    const files = folder("JNG-10", {}, config());
    const with_ = (from: string, to: string) => regenerate({ ...files, "ticket.md": files["ticket.md"].replace(from, to) }, config());
    expect(with_("components: []", "components: [a, 'b, c']")).toMatchObject({ files: {}, diagnostics: [{ rule: "yaml-profile" }] });
    expect(with_("assignee:\n", "assignee: 'x'\n")).toMatchObject({ files: { "ticket.md": files["ticket.md"] }, diagnostics: [] });
  });

  it("skips a folder whose committed state cannot be read (X4)", () => {
    const files = folder("JNG-10", {}, config());
    const bad = files["ticket.md"].replace("status: todo", "status: [a, b]").replace(/updated: .*/, "updated: tomorrow").replace("components: []", "components: &a [x]").replace("labels: []", "labels: *a");
    const { state, diagnostics } = readFolderState({ ...files, "ticket.md": bad }, config());
    expect(state).toBeUndefined();
    expect(rules(diagnostics).sort()).toEqual(["schema-value", "schema-value", "yaml-profile", "yaml-profile"]);
  });
});

describe("agreement", () => {
  it("starts valid", () => expect(check(rich())).toEqual([]));

  it("names a stale key with both values (E75)", () => {
    const files = tree({ tickets: { "JNG-10": { events: [create(), move("todo", "in-progress"), move("in-progress", "in-review")] } } });
    const found = check(setKey(files, `${T10}ticket.md`, "status", "in-progress"));
    expect(found).toMatchObject([{ severity: "error", rule: "derived-mismatch", file: `${T10}ticket.md` }]);
    expect(found[0].message).toMatch(/`status`.*in-progress.*in-review/);
  });

  it.each<[string, string, (f: Files) => Files]>([
    ["assignee", "ticket.md", (f) => setKey(f, `${T10}ticket.md`, "assignee", "")],
    ["parent", "ticket.md", (f) => setKey(f, `${T10}ticket.md`, "parent", "JNG-2")],
    ["updated", "ticket.md", (f) => setKey(f, `${T10}ticket.md`, "updated", "2026-11-05")],
    ["resolved", "ticket.md", (f) => setKey(f, `${T10}ticket.md`, "resolved", "")],
    ["resolution", "ticket.md", (f) => setKey(f, `${T10}ticket.md`, "resolution", "Done")],
    ["status_category", "ticket.md", (f) => setKey(f, `${T10}ticket.md`, "status_category", "todo")],
    ["facts", "ticket.md", (f) => edit(f, `${T10}ticket.md`, "Created 2026-11-01T", "Created 2026-11-02T")],
    ["Parent", "ticket.md", (f) => edit(f, `${T10}ticket.md`, "Parent: [JNG-1]", "Parent: [JNG-2]")],
    ["body", "relations.md", (f) => edit(f, `${T10}relations.md`, "| blocks | [JNG-20]", "| blocks | [JNG-21]")],
    ["count", "comments.md", (f) => setKey(f, `${T10}comments.md`, "count", "2")],
    ["total_bytes", "attachments.md", (f) => setKey(f, `${T10}attachments.md`, "total_bytes", "11")],
  ])("reports a changed %s once, on %s (E76, X24)", (part, name, mutate) => {
    const found = check(mutate(rich()));
    expect(brief(found)).toEqual([`derived-mismatch JNG-10/${name}`]);
    expect(found[0].message).toContain(part);
  });

  it("never depends on a neighbour (E77, E78)", () => {
    const files = rich();
    const before = new Map(files);
    files.set("tickets/JNG-20/events.jsonl", text(files, "tickets/JNG-20/events.jsonl") + events(move("todo", "done", { id: "AAAAAA", ts: "2026-11-09T10:00:00Z", resolution: "Done" })));
    regenerateAll(files);
    for (const [path, content] of before) if (path.startsWith(T10)) expect(files.get(path)).toBe(content);
    expect(check(files)).toEqual([]);
    expect(text(files, `${T10}relations.md`)).toContain("JNG-20");
    expect(text(files, `${T10}relations.md`)).not.toMatch(/Zebra|done/);
  });

  it("accepts an equivalent spelling of a list (E81)", () => {
    expect(check(setKey(rich(), `${T10}relations.md`, "blocks", "\n  - JNG-20"))).toEqual([]);
  });
  it("normalises line ends and the final newline of a body only (E82, E83)", () => {
    const path = `${T10}relations.md`;
    const body = (change: (s: string) => string) => {
      const files = rich();
      const [, fm, rest] = text(files, path).split("---\n");
      return check(files.set(path, `---\n${fm}---\n${change(rest)}`));
    };
    expect(body((s) => s.replaceAll("\n", "\r\n"))).toEqual([]);
    expect(body((s) => s.trimEnd())).toEqual([]);
    for (const change of [
      (s: string) => s.replace("ticket.md) |\n", "ticket.md) | \n"),
      (s: string) => s.replace("| blocks |", "|  blocks |"),
      (s: string) => s.replace("## Links", "## links"),
      (s: string) => s.replace("\n\n## Links", "\n## Links"),
    ]) {
      expect(rules(body(change))).toEqual(["derived-mismatch"]);
    }
  });
  it("reports key order apart from values (E84)", () => {
    const files = setKey(rich(), `${T10}ticket.md`, "parent", null);
    expect(rules(check(edit(files, `${T10}ticket.md`, "status: done\n", "status: done\nparent: JNG-1\n")))).toEqual(["key-order"]);
  });
  it("wants the facts line right after the title and one blank line (E89)", () => {
    const path = `${T10}ticket.md`;
    expect(rules(check(edit(rich(), path, "\n\nCreated", "\n\n\nCreated")))).toEqual(["derived-mismatch"]);
    const files = rich();
    const [, facts] = /(Created .*)\n/.exec(text(files, path)) as RegExpExecArray;
    expect(rules(check(edit(files, path, `# A ticket\n\n${facts}`, `${facts}\n\n# A ticket`)))).toContain("derived-mismatch");
  });
  it("detects a wrong tags mirror (E175)", () => {
    const path = "tickets/T-1/ticket.md";
    const files = () => tree({ tickets: { "T-1": { static: { components: "[esm]", referenced_modules: "[judo-tatami]" } } } });
    expect(check(files())).toEqual([]);
    for (const tags of ['["component:esm"]', '["module:judo-tatami", "component:esm"]', '["component:esm", "module:judo-tatami", "label:x"]']) {
      const found = check(setKey(files(), path, "tags", tags));
      expect(rules(found)).toEqual(["derived-mismatch"]);
      expect(found[0].message).toContain("`tags`");
    }
    expect(rules(check(setKey(files(), path, "tags", "[component:esm, module:judo-tatami]")))).toEqual(["yaml-profile"]);
  });
  it("rejects a backslash in a body link (E177)", () => {
    expect(brief(check(edit(rich(), `${T10}relations.md`, "[JNG-20](../JNG-20/ticket.md)", "[JNG-20](..\\JNG-20\\ticket.md)")))).toEqual(["derived-mismatch JNG-10/relations.md"]);
  });
});

describe("determinism", () => {
  const busy = (): Event[] => [
    create(),
    link("blocks", "JNG-20", { id: "BBBBBB", ts: "2026-11-02T10:00:00Z" }),
    link("blocks", "JNG-3", { id: "AAAAAA", ts: "2026-11-02T10:00:00Z" }),
    link("relates_to", "JNG-4"),
    link("parent", "JNG-1"),
    link("child", "JNG-5"),
    move("todo", "in-progress"),
    move("in-progress", "in-review"),
    move("in-review", "done", { resolution: "Fixed" }),
    PR(1),
    change("openspec/changes/x"),
    { op: "assign", assignee: "Jane Doe" },
  ];
  const spec = (): TicketSpec => ({
    comments: comment("2026-11-05 10:00", "A", "c-1", "b") + comment("2026-11-05 10:00", "B", "c-2", "a") + comment("2026-11-06 10:00", "A", "c-3"),
    attachments: [row("1", "2026-11-06T10:00:00Z"), row("2", "2026-11-07T10:00:00Z")],
  });

  it.each([[12, 20], [200, 1000]])("derives %i events byte-identically over %i shuffles (E79, P7)", { timeout: 60_000 }, (size, runs) => {
    const list = busy();
    for (let i = list.length; i < size; i++) list.push(i % 3 ? link("blocks", `JNG-${100 + (i % 30)}`) : { op: "assign", assignee: `P${i}` });
    const lines = events(...list).trimEnd().split("\n");
    const run = (source: string[]) => JSON.stringify(regenerate(folderSources("JNG-10", { ...spec(), events: `${source.join("\n")}\n` }), config()).files);
    const expected = run(lines);
    const next = random(3);
    for (let i = 0; i < runs; i++) if (run(shuffle(lines, next)) !== expected) expect.fail(`shuffle ${i} differs`);
  });

  it("ignores the order of config.yaml (E80)", () => {
    const flipped = config((c) => {
      c.relations.reverse();
      c.workflow.states.reverse();
    });
    const source = { events: busy(), ...spec() };
    expect(folder("JNG-10", source, flipped)).toEqual(folder("JNG-10", source, config()));
  });

  it("changes no byte of a valid tree (E267)", () => {
    const files = rich();
    expect(regenerateAll(new Map(files))).toEqual(files);
  });

  it("does not depend on time zone, locale or clock (E268)", () => {
    const expected = JSON.stringify(folder("JNG-10", { events: busy(), ...spec() }, config()));
    const { TZ, LANG } = process.env;
    vi.useFakeTimers({ now: Date.parse("2030-05-06T07:08:09Z") });
    try {
      for (const [zone, lang] of [["UTC", "C"], ["Asia/Kolkata", "C"], ["America/St_Johns", "tr_TR.UTF-8"]]) {
        Object.assign(process.env, { TZ: zone, LANG: lang });
        expect(JSON.stringify(folder("JNG-10", { events: busy(), ...spec() }, config()))).toBe(expected);
      }
    } finally {
      vi.useRealTimers();
      if (TZ === undefined) delete process.env.TZ;
      else process.env.TZ = TZ;
      if (LANG === undefined) delete process.env.LANG;
      else process.env.LANG = LANG;
    }
    expect(expected).not.toMatch(/2030|0\.12\.|generated/i);
  });

  it("sorts set-valued lists by code unit (E271)", () => {
    const out = folder("JNG-10", { static: { labels: "[b, B, ä, a]", components: "[b, B, ä, a]" } }, config())["ticket.md"];
    expect(out).toContain("components: [B, a, b, ä]\n");
    expect(out).toContain("labels: [B, a, b, ä]\n");
    expect(out).toContain('tags: ["component:a", "component:b", "label:a", "label:b"]\n');
  });

  it("renders the golden bytes (E85, E93)", () => {
    const files = folder("JNG-10", {
      events: [
        create("todo", { ts: "2026-11-16T09:47:28.250Z" }),
        link("parent", "JNG-1"), link("child", "JNG-31"), link("child", "JNG-4"),
        link("blocks", "OTHER-5", { url: "https://jira.x/OTHER-5" }),
        change("modules/judo-tatami/openspec/changes/feature-x"), PR(7),
        { op: "link", commit: "judo-tatami@3f2a9c1", url: "https://github.com/o/r/commit/3f2a9c1" },
        { op: "assign", assignee: 'Jane "JB" Brown' },
        move("todo", "done", { ts: "2026-11-20T10:00:00Z", resolution: "Fixed" }),
      ],
      static: { title: '"Zeta: issues"', components: "\n  - Model, Editor\n  - ESM", rank: "3000", created: "2026-11-16" },
      comments: comment("2026-11-23 14:30", "Jane Doe", "c-1", "decision, test"),
      attachments: [row("58123", "2026-11-17T10:00:00Z", "100")],
    }, config());
    expect(files["ticket.md"]).toBe(`---
schema: ticket
key: JNG-10
title: "Zeta: issues"
type: Bug
priority: High
components:
  - ESM
  - Model, Editor
referenced_modules: []
labels: []
tags: ["component:esm", "component:model-editor"]
fix_versions: []
rank: 3000
reporter: Jane Doe
created: 2026-11-16
parent: JNG-1
status: done
status_category: done
resolution: Fixed
assignee: Jane 'JB' Brown
updated: 2026-11-23
resolved: 2026-11-20
---
# Zeta: issues

Created 2026-11-16T09:47:28Z · Updated 2026-11-23T14:30:00Z · Resolved 2026-11-20T10:00:00Z
Parent: [JNG-1](../JNG-1/ticket.md)

Text.
`);
    expect(files["relations.md"]).toBe(`---
schema: relations
key: JNG-10
parent: JNG-1
children: [JNG-4, JNG-31]
changes: [modules/judo-tatami/openspec/changes/feature-x]
prs: [https://github.com/o/r/pull/7]
commits: [judo-tatami@3f2a9c1]
blocks: [OTHER-5]
---
# Relations of JNG-10

## Parent
[JNG-1](../JNG-1/ticket.md)

## Children
- [JNG-4](../JNG-4/ticket.md)
- [JNG-31](../JNG-31/ticket.md)

## Links
| relation | key |
|---|---|
| blocks | [OTHER-5](https://jira.x/OTHER-5) |

## Changes
| change | proposal |
|---|---|
| feature-x | [modules/judo-tatami/openspec/changes/feature-x/proposal.md](../../modules/judo-tatami/openspec/changes/feature-x/proposal.md) |

## Pull requests
- https://github.com/o/r/pull/7

## Commits
- [judo-tatami@3f2a9c1](https://github.com/o/r/commit/3f2a9c1)
`);
    expect(files["comments.md"]).toBe(`---
schema: comments
key: JNG-10
title: Comments on JNG-10
count: 1
authors: [Jane Doe]
themes: [decision, test]
tags: ["theme:decision", "theme:test"]
first: 2026-11-23
last: 2026-11-23
---
# Comments on JNG-10

### 2026-11-23 14:30 · Jane Doe · c-1
themes: decision, test

Text.
`);
    expect(files["attachments.md"]).toContain("---\nschema: attachments\nkey: JNG-10\ncount: 1\nmimes: [image/png]\ntotal_bytes: 100\n---\n");
  });
});

describe("facts line", () => {
  const at = (ts: string) => ({ ts });
  it("falls back to the date-only created (E86)", () => {
    const { facts } = derived({ events: [{ op: "assign", assignee: "", ts: "2026-11-23T14:22:18Z" }], static: { created: "2026-11-16", imported_from: "https://x.example" } }).ticket;
    expect(facts).toBe("Created 2026-11-16 · Updated 2026-11-23T14:22:18Z");
  });
  it("shows only what is known (E87)", () => {
    const first = create("todo", at("2026-11-16T09:00:00.250Z"));
    expect(derived({ events: [first] }).ticket).toMatchObject({ facts: "Created 2026-11-16T09:00:00Z · Updated 2026-11-16T09:00:00Z" });
    expect(derived({ events: [first] }).ticket.parentLine).toBeUndefined();
    const done = derived({ events: [first, link("parent", "JNG-1", at("2026-11-17T10:00:00Z")), move("todo", "done", at("2026-11-20T10:00:00Z"))] }).ticket;
    expect(done.facts).toBe("Created 2026-11-16T09:00:00Z · Updated 2026-11-20T10:00:00Z · Resolved 2026-11-20T10:00:00Z");
    expect(done.parentLine).toBe("Parent: [JNG-1](../JNG-1/ticket.md)");
  });
  it("keeps the first entry into done (E88)", () => {
    const resolvedOf = (...list: Event[]) => derived({ events: [create(), ...list] }).ticket.facts.split(" · ").find((f) => f.startsWith("Resolved"));
    const list = [move("todo", "done", at("2026-11-20T10:00:00Z")), move("done", "not-planned", at("2026-11-21T10:00:00Z")), move("not-planned", "todo", at("2026-11-22T10:00:00Z")), move("todo", "done", at("2026-11-23T10:00:00Z"))];
    expect(resolvedOf(...list.slice(0, 2))).toBe("Resolved 2026-11-20T10:00:00Z");
    expect(resolvedOf(...list.slice(0, 3))).toBeUndefined();
    expect(resolvedOf(...list)).toBe("Resolved 2026-11-23T10:00:00Z");
  });
  it("drops the Parent line with the parent (E178)", () => {
    const files = folder("JNG-10", { events: [create(), link("parent", "JNG-1"), unlink("parent", "JNG-1")] }, config());
    expect(files["ticket.md"]).toContain("parent:\n");
    expect(files["ticket.md"]).not.toContain("Parent:");
    expect(files["relations.md"]).toBeUndefined();
  });
});

describe("relations.md", () => {
  it("omits empty sections and vanishes with the last link (E92, E94)", () => {
    expect(relations([link("blocks", "JNG-20")])?.body).toBe("# Relations of JNG-10\n\n## Links\n| relation | key |\n|---|---|\n| blocks | [JNG-20](../JNG-20/ticket.md) |\n");
    const pair = (undo: boolean): Files =>
      tree({ tickets: { "JNG-10": { events: [create(), link("blocks", "JNG-20"), ...(undo ? [unlink("blocks", "JNG-20")] : [])] }, "JNG-20": { events: [create(), link("is_blocked_by", "JNG-10"), ...(undo ? [unlink("is_blocked_by", "JNG-10")] : [])] } } });
    const gone = pair(true);
    expect(gone.has(`${T10}relations.md`)).toBe(false);
    expect(check(gone)).toEqual([]);
    gone.set(`${T10}relations.md`, text(pair(false), `${T10}relations.md`));
    expect(brief(check(gone))).toEqual(["derived-mismatch JNG-10/relations.md"]);
  });
  it("orders rows by direction, then key (E95, E96, E269)", () => {
    const rows = (list: Event[], cfg?: Json) => [...(relations(list, cfg)?.body.matchAll(/^\| (\S+) \| \[(\S+)\]/gm) ?? [])].map((m) => `${m[1]} ${m[2]}`);
    expect(rows([link("relates_to", "JNG-3"), link("blocks", "JNG-10"), link("blocks", "JNG-9")])).toEqual(["blocks JNG-9", "blocks JNG-10", "relates_to JNG-3"]);
    const cfg = config((c) => c.relations.push({ name: "b_x", inverse: "b_y" }));
    const url = { url: "https://x.example" };
    const list = [link("is_blocked_by", "JNG-1"), link("b_x", "JNG-1"), ...["JNG-100", "ABC-2", "JNG-20", "OTHER-5"].map((k) => link("blocks", k, url))];
    expect(rows(list, cfg)).toEqual(["b_x JNG-1", "blocks ABC-2", "blocks JNG-20", "blocks JNG-100", "blocks OTHER-5", "is_blocked_by JNG-1"]);
    expect(Object.keys(relations(list, cfg)?.frontmatter ?? {}).slice(-4)).toEqual(["commits", "b_x", "blocks", "is_blocked_by"]);
  });
  it("lists changes by path with their latest name (E97, E109–E111, E113)", () => {
    const [a, b] = ["openspec/changes/feature-x", "modules/judo-tatami/openspec/changes/feature-x"];
    const archived = "openspec/changes/archive/2026-12-01-feature-x";
    const cells = (list: Event[]) => [...(relations(list)?.body.matchAll(/^\| (\S+) \| \[(\S+)\]\((\S+)\) \|$/gm) ?? [])].map((m) => m.slice(1));
    const cellOf = (path: string, name = "feature-x") => [name, `${path}/proposal.md`, `../../${path}/proposal.md`];
    expect(cells([change(a), change(b)])).toEqual([cellOf(b), cellOf(a)]);
    const moved = [change(a), change(b), change(a, "feature-x", "unlink"), change(archived, "feature-x")];
    expect(cells(moved)).toEqual([cellOf(b), cellOf(archived)]);
    expect(relations(moved)?.frontmatter.changes).toEqual([b, archived]);
    expect(cells([change(a, "a"), change(a, "b")])).toEqual([cellOf(a, "b")]);
    const files = tree({ tickets: { "T-1": { events: [create(), change(a), change(archived)] } }, extra: { [`${archived}/proposal.md`]: "x" } });
    expect(check(files)).toMatchObject([{ rule: "change-path-missing", severity: "warning" }]);
  });
  it("links local targets, external URLs and the parent (E176, E177)", () => {
    const out = relations([link("blocks", "JNG-20"), link("blocks", "EXT-1", { url: "https://x.atlassian.net/browse/EXT-1" }), link("parent", "JNG-1")]);
    expect(out?.frontmatter.blocks).toEqual(["EXT-1", "JNG-20"]);
    expect(out?.body).toContain("[JNG-20](../JNG-20/ticket.md)");
    expect(out?.body).toContain("[EXT-1](https://x.atlassian.net/browse/EXT-1)");
    expect(out?.body).toContain("## Parent\n[JNG-1](../JNG-1/ticket.md)\n");
  });
  it("lets no URL break the table (X34)", () => {
    const result = derive(folderSources("JNG-10", { events: [create(), link("blocks", "OTHER-5", { url: "https://x.example/a|b)c](javascript:1)" })] }), config());
    expect(rules(result.diagnostics)).toEqual(["url-invalid"]);
    expect(result.derived).toBeUndefined();
    const named = relations([change("openspec/changes/x", "a|b\nc")]);
    expect(named?.body).toContain("| a\\|b c | [openspec");
    const html = relations([change("openspec/changes/x", "[ok](javascript:alert(1)) <img src=x>")]);
    expect(html?.body).toContain("| \\[ok\\]\\(javascript\\:alert\\(1\\)\\) \\<img src\\=x\\> | [openspec");
  });
});

describe("comments.md and attachments.md", () => {
  it("unions themes and mirrors them (E98, E100, E174)", () => {
    const themes = (...lists: string[]) => derived({ comments: lists.map((t, i) => comment("2026-11-05 10:00", "A", `c-${i + 1}`, t)).join("") }).comments?.frontmatter;
    expect(themes("decision", "decision, test")).toMatchObject({ themes: ["decision", "test"], tags: ["theme:decision", "theme:test"] });
    expect(themes("Decision, risk", "decision")).toMatchObject({ themes: ["Decision", "decision", "risk"], tags: ["theme:decision", "theme:risk"] });
  });
  it("counts comments and authors (E99, E100)", () => {
    const list = comment("2026-11-16 10:00", "Anna", "c-2", "b") + comment("2026-11-20 09:00", "Anna", "c-3") + comment("2026-11-20 09:00", "Bob", "c-10", "a");
    expect(derived({ comments: list }).comments?.frontmatter).toEqual({
      schema: "comments", key: "JNG-10", title: "Comments on JNG-10", count: 3, authors: ["Anna", "Bob"], themes: ["a", "b"], tags: ["theme:a", "theme:b"], first: "2026-11-16", last: "2026-11-20",
    });
    const names = comment("2026-11-16 10:00", "R\u00f3bert", "c-1") + comment("2026-11-16 10:00", "Ro\u0301bert", "c-2");
    expect(derived({ comments: names }).comments?.frontmatter.authors).toEqual(["R\u00f3bert"]);
  });
  it("sums attachments (E101, X39)", () => {
    const dated = (id: string, size: string, type: string) => row(id, "2026-11-06T10:00:00Z", size, type);
    expect(derived({ attachments: [dated("1", "100", "image/png"), dated("2", "50", "image/png"), dated("3", "7", "text/plain")] }).attachments?.frontmatter).toMatchObject({ count: 3, mimes: ["image/png", "text/plain"], total_bytes: 157 });
    const unsized = [dated("1", "100", "image/png"), remote("2", "https://x.example/a"), remote("3", "repo:a@3f2a9c1")];
    expect(derived({ attachments: unsized }).attachments?.frontmatter).toMatchObject({ count: 3, total_bytes: 100 });
  });
  it("refuses a sum above 2^53 - 1 (E102)", () => {
    const pair = (n: string) => [row("1", "2026-11-06T10:00:00Z", "9007199254740990"), row("2", "2026-11-06T10:00:00Z", n)];
    expect(derived({ attachments: pair("1") }).attachments?.frontmatter.total_bytes).toBe(9007199254740991);
    const { diagnostics } = derive(folderSources("JNG-10", { attachments: pair("2") }), config());
    expect(rules(diagnostics)).toEqual(["schema-value"]);
    expect(diagnostics[0].message).toContain("9007199254740992");
    const files = tree({ tickets: { "T-1": { attachments: pair("1"), files: { "1-1.png": pointer(OID, 1), "2-2.png": pointer(OID, 1) } } } });
    edit(files, "tickets/T-1/attachments.md", "| 1 | image/png", "| 2 | image/png");
    expect(check(files).filter((d) => d.rule === "schema-value")).toHaveLength(1);
  });
});

it("mirrors grouping keys as slugs (E171–E173)", () => {
  const tags = (fields: Record<string, string>) => /^tags: (.*)$/m.exec(folder("JNG-10", { static: fields }, config())["ticket.md"])?.[1];
  expect(tags({ components: "[Model Editor, ESM]", referenced_modules: "[judo-tatami]" })).toBe('["component:esm", "component:model-editor", "module:judo-tatami"]');
  expect(tags({ labels: "[🚀, ok]" })).toBe('["label:ok"]');
  expect(tags({ labels: '["--"]' })).toBe("[]");
  expect(tags({ components: "[ESM, esm, Model Editor, model-editor]", labels: "[Café Crème, zeta, Alpha]", referenced_modules: "[b, a]" })).toBe(
    '["component:esm", "component:model-editor", "module:a", "module:b", "label:alpha", "label:cafe-creme", "label:zeta"]',
  );
});
