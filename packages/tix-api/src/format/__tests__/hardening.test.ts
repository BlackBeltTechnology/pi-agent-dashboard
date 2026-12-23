/** Regressions of the security review: small inputs that once crashed, hung or misled the core. */
import { describe, expect, it } from "vitest";
import { checkTree, compileRepoSchema, derive, evaluateCondition, matchThemes, parseEvents, readFolderState, regenerate, searchWeight, slug } from "../index.js";
import { adapter, brief, check, config, create, edit, errors, eventId, events, type Files, folderSources, type Json, link, pointer, ref, rules, schema, text, tree } from "./helpers/fixture.js";

const EVENTS = "tickets/T-1/events.jsonl";
const OID = "a".repeat(64);
const parseEventsOf = (bytes: Uint8Array) =>
  check(tree().set(EVENTS, bytes)).map((d) => d.line);

describe("no input throws", () => {
  it("refuses a nested structure as a YAML key", () => {
    for (const file of ["config.yaml", ".frontmatter.yaml"]) {
      expect(brief(check(tree().set(`tickets/${file}`, `${"? ".repeat(40)}a`)))).toContain(`yaml-profile ${file}`);
    }
    expect(brief(check(tree().set("tickets/config.yaml", '? \n: 1\n"": 2\n')))).toEqual(["frontmatter-parse config.yaml"]);
  });
  it("treats prototype names as ordinary names", () => {
    const cfg = config((c) => c.relations.push({ name: "constructor", inverse: "valueof" }));
    const files = tree({ config: cfg, tickets: { "T-1": { events: [create(), link("constructor", "T-2")] }, "T-2": { events: [create(), link("valueof", "T-1")] } } });
    expect(check(files)).toEqual([]);
    expect(text(files, "tickets/T-1/relations.md")).toContain("constructor: [T-2]\n");
    expect(rules(check(tree({ config: config((c) => (c.search_weights = [{ when: { constructor: "x" }, factor: 0.5 }])), tickets: {} })))).toEqual(["condition-shape"]);
  });
  it("bounds the diagnostics of one file", () => {
    const blank = "\n".repeat(200_000);
    expect(parseEvents(blank).diagnostics).toHaveLength(1000);
    expect(derive({ ...folderSources("T-1", {}), "events.jsonl": blank }, config()).diagnostics).toHaveLength(1000);
    expect(check(tree().set(EVENTS, blank))).toHaveLength(1000);
  });
  it("never lets warnings crowd out an error", () => {
    const list = [create(), ...Array.from({ length: 1200 }, (_, i) => ({ op: "assign", assignee: "", actor: `Ghost ${i}` })), { op: "move", from: "todo", to: "wip" }];
    const found = check(tree().set(EVENTS, events(...list)));
    expect(found.filter((d) => d.severity === "warning")).toHaveLength(1000);
    expect(rules(errors(found))).toEqual(["name-unknown"]);
  });
  it("reports each line of invalid UTF-8 by number", () => {
    const bytes = new Uint8Array([...new TextEncoder().encode(events(create())), 0xff, 10, 0xff, 10]);
    expect(parseEventsOf(bytes)).toEqual([2, 3]);
  });
  it("takes long lists and long texts in regenerate", () => {
    const many = [create(), ...Array.from({ length: 70_000 }, (_, i) => ({ op: "link", pr: `https://x/${i}` }))];
    const compact = many.map((e, i) => JSON.stringify({ id: eventId(i), ts: "2026-11-01T10:00:00Z", actor: "a", ...e })).join("\n");
    const huge = regenerate(folderSources("T-1", { events: `${compact}\n` }), config());
    expect(errors(huge.diagnostics)).toEqual([]);
    expect(huge.files["relations.md"]).toContain("- https://x/69999\n");
    expect(rules(regenerate({ ...folderSources("T-1", {}), "comments.md": "x".repeat(9_000_000) }, config()).diagnostics)).toEqual(["size-limit"]);
  });
  it("weighs with a config nobody checked", () => {
    for (const weights of [[null], 5, undefined, [{ when: null, factor: 0.5 }]]) expect(searchWeight({ status: "todo" }, weights as never)).toBe(1);
  });
  it("compares numbers and texts of a list condition", () => {
    const state = { labels: ["a", "B"], rank: 5 };
    expect(evaluateCondition(state, { labels: { in: ["x", " b "] }, rank: { in: ["4", "5"] } })).toBe(true);
    expect(evaluateCondition(state, { labels: { in: ["x", ""] } })).toBe(false);
  });
  it("survives a path of any depth", () => {
    expect(errors(check(tree().set(`tickets/T-1/${"a/".repeat(10_000)}x`, "x"))).length).toBeGreaterThan(0);
  });
});

it("finds a repeated member behind any whitespace", () => {
  const line = events(create()).trimEnd();
  expect(rules(parseEvents(`${line.replace("}", `,"op"${" ".repeat(60)}:"create"}`)}\n`).diagnostics)).toEqual(["event-parse"]);
});

describe("repo schemas of hostile shape", () => {
  const compiled = (change: (s: Json) => void, kind = "ticket") => {
    const s = schema(kind);
    change(s);
    return compileRepoSchema(kind, s).diagnostics?.map((d) => d.rule) ?? [];
  };
  it("are refused before they are compiled", () => {
    const ref_ = (n: number) => ({ $ref: `#/$defs/d${n}` });
    expect(compiled((s) => (s.$defs = Object.fromEntries(Array.from({ length: 27 }, (_, i) => [`d${i}`, i ? { anyOf: [ref_(i - 1), ref_(i - 1)] } : { type: "string" }]))))).toEqual(["meta-schema"]);
    for (const $ref of ["#/properties/x", "#/%24defs/a", "#/$defs/nope", "#anchor", "#/properties/constructor"]) {
      expect(compiled((s) => Object.assign(s, { $defs: { a: { anyOf: [{ $ref: "#/%24defs/a" }] } } }) && (s.properties.x = { $ref })), $ref).toEqual(["meta-schema"]);
    }
    expect(compiled((s) => (s.properties.x = { anyOf: Array.from({ length: 51 }, () => ({ type: "integer" })) }))).toEqual(["meta-schema"]);
    expect(compiled((s) => (s.properties.x = { type: "string", enum: Array.from({ length: 3000 }, (_, i) => `v${i}`) }))).toEqual(["meta-schema"]);
    expect(compiled((s) => (s.properties.x = { type: "string", format: "url" }))).toEqual(["meta-schema"]);
    const objects = { type: "object", additionalProperties: false, properties: { a: { type: "string" } } };
    expect(compiled((s) => (s.properties.x = { type: "array", uniqueItems: true, items: objects }), "config")).toEqual(["meta-schema"]);
    for (const type of ["string", ["string", "null"]]) expect(compiled((s) => (s.properties.x = { type: "array", uniqueItems: true, items: { type } }))).toEqual([]);
    expect(compiled((s) => (s.properties.x = { type: "string", format: "hostname" }))).toEqual([]);
    expect(compiled((s) => (s.properties.x = { type: "string", format: "regex" }))).toEqual(["meta-schema"]);
    expect(compiled((s) => (s.properties.x = { type: "string", formerly: ["title"] }))).toEqual(["name-reused"]);
  });
  it("are not read above 64 KiB", () => {
    expect(brief(check(tree().set("tickets/.schema/ticket.json", " ".repeat(65_537))))).toEqual(["size-limit .schema/ticket.json"]);
  });
  it("name at most ten allowed values", () => {
    const s = schema("ticket");
    s.properties.team = { type: "string", enum: Array.from({ length: 500 }, (_, i) => `team-${i}`) };
    const files = edit(tree({ schemas: { ticket: s } }), "tickets/T-1/ticket.md", "\n---\n#", "\nteam: x\n---\n#");
    expect(check(files)).toMatchObject([{ rule: "schema-value", message: expect.stringMatching(/^.{0,250}$/) }]);
  });
});

describe("the adapter is asked for nothing outside", () => {
  const asked = (files: Files, tracked: string[], options: Parameters<typeof checkTree>[2] = {}, types = {}) => {
    const a = adapter(files, { types });
    const found = checkTree(a, tracked, options);
    return { found, paths: [...a.log.reads, ...a.log.types] };
  };
  it("not even when a file name holds backslashes", () => {
    const files = tree();
    const evil = ["tickets/T-1/attachments/..\\..\\..\\..\\etc\\passwd", "tickets/../secret", "tickets//x", "tickets/./x"];
    const { found, paths } = asked(files, [...files.keys(), ...evil], { base: ref(files), allowImport: true });
    expect(rules(found)).toEqual(evil.map(() => "layout-unexpected-file"));
    expect(paths.filter((p) => p.includes("..") || p.includes("//") || p.includes("/./"))).toEqual([]);
  });
  it("nor through a symlink, in the tree or in a base", () => {
    const row = ["1", "s.png", "attachments/1-s.png", "10", "image/png", OID, "Jane Doe", "2026-11-06T10:00:00Z"];
    const files = tree({ tickets: { "T-1": { attachments: [row], files: { "1-s.png": pointer(OID, 10) } } } });
    const tracked = [...files.keys()];
    for (const linked of ["tickets/T-1/attachments/1-s.png", "tickets/T-1/attachments", "tickets/T-1/ticket.md", EVENTS, "tickets/.schema", "tickets/.schema/ticket.json", "tickets"]) {
      const types = { [linked]: "symlink" as const };
      for (const options of [{}, { base: ref(files) }, { base: ref(files), allowImport: true }]) {
        const { found, paths } = asked(files, tracked, options, types);
        expect(brief(found), linked).toContain(`symlink ${linked.replace("tickets/", "")}`);
        const inside = paths.filter((p) => p.startsWith(`${linked}/`));
        expect(inside, linked).toEqual([]);
      }
      const base = adapter(files, { types });
      check(files, { base: { adapter: base, trackedFiles: tracked }, allowImport: true });
      expect(base.log.reads.filter((p) => p === linked || p.startsWith(`${linked}/`))).toEqual([]);
    }
  });
  it("nor below a directory it cannot ask about", () => {
    const files = tree();
    const a = adapter(files);
    const type = a.type;
    a.type = (path) => {
      if (path === "tickets/T-1") throw new Error("EACCES");
      return type(path);
    };
    expect(brief(checkTree(a, [...files.keys()]))).toEqual(["read-failed T-1"]);
    expect(a.log.reads.filter((p) => p.startsWith("tickets/T-1/"))).toEqual([]);
  });
  it("and hashes a file once, however many rows name it", () => {
    const bytes = new Uint8Array(100_000);
    const rows = [1, 2, 3].map(() => ["1", "s.png", "attachments/1-s.png", "10", "image/png", OID, "Jane Doe", "2026-11-06T10:00:00Z"]);
    const files = tree({ tickets: { "T-1": {} } });
    const table = folderSources("T-1", { attachments: rows })["attachments.md"] as string;
    files.set("tickets/T-1/attachments.md", table).set("tickets/T-1/attachments/1-s.png", bytes);
    const a = adapter(files);
    checkTree(a, [...files.keys()]);
    expect(a.log.bytes).toBe(100_000);
  });
});

describe("findings of the third security review", () => {
  const compiled = (change: (s: Json) => void) => {
    const s = schema("ticket");
    change(s);
    return compileRepoSchema("ticket", s).diagnostics?.map((d) => d.rule) ?? [];
  };
  it("refuses a reference into data, which the meta-schema never looked at", () => {
    const hidden = { type: "string", pattern: "^(a+)+$" };
    expect(compiled((s) => Object.assign(s.properties, { yy: { type: "string", examples: [hidden] }, zz: { $ref: "#/properties/yy/examples/0" } }))).toEqual(["meta-schema"]);
    expect(compiled((s) => Object.assign(s.properties, { yy: { const: hidden }, zz: { $ref: "#/properties/yy/const" } }))).toEqual(["meta-schema"]);
    expect(compiled((s) => Object.assign(s.properties, { yy: { enum: [hidden] }, zz: { $ref: "#/properties/yy/enum/0" } }))).toEqual(["meta-schema"]);
    expect(compiled((s) => Object.assign(s.properties, { yy: { type: "string" }, zz: { $ref: "#/properties/yy" } }))).toEqual([]);
  });
  it("caps the branches one property can try", () => {
    const branches = (n: number) => ({ anyOf: Array.from({ length: n }, () => ({ type: "integer" })) });
    const nested = (outer: number, inner: number) => ({ type: "array", items: { anyOf: Array.from({ length: outer }, () => branches(inner)) } });
    expect(compiled((s) => (s.properties.x = nested(30, 28)))).toEqual(["meta-schema"]);
    expect(compiled((s) => (s.properties.x = nested(4, 15)))).toEqual([]);
    expect(compiled((s) => (s.properties.x = nested(4, 16)))).toEqual(["meta-schema"]);
    expect(compiled((s) => Object.assign(s, { $defs: { b: branches(40) } }, (s.properties.x = { anyOf: [{ $ref: "#/$defs/b" }, { $ref: "#/$defs/b" }] }) && {}))).toEqual(["meta-schema"]);
    expect(compiled((s) => Object.assign(s.properties, Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`p${i}`, branches(2)]))))).toEqual([]);
  });
  it("slugs marks that only appear in the compatibility form", () => {
    expect(slug(`a${`${"\u0301".repeat(30)}\uFF9E`.repeat(20_000)}b`)).toBe("ab");
    expect(slug("Ünïcode ﬁle Ⅳ")).toBe("unicode-file-iv");
  });
  it.each([
    ["an unknown key", /$^/m, "zzz: 1"],
    ["a missing repo-owned key", /^type: .*\n/m, ""],
    ["a repo-owned key of another type", /^priority: .*\n/m, "priority: [1]"],
  ])("shows a core error behind %s, however large the rest is", (_name, dropped, line) => {
    for (const items of [10, 30_000]) {
      const files = tree();
      edit(files, "tickets/T-1/ticket.md", /^status: .*$/m, "status: [1]");
      edit(files, "tickets/T-1/ticket.md", /^labels: .*\n/m, "");
      const big = text(files, "tickets/T-1/ticket.md").replace(dropped, "").replace("\n---\n#", `\n${line ? `${line}\n` : ""}labels: [${"a,".repeat(items)}a]\n---\n#`);
      const { state, diagnostics } = readFolderState({ "ticket.md": big }, config());
      expect(rules(diagnostics)).toContain("schema-value");
      expect(state).toBeUndefined();
    }
  });
  it("finds the directory of a change by its tracked files", () => {
    const files = tree({ tickets: { "T-1": { events: [create(), { op: "link", change: "x", path: "sub/openspec/changes/x" }, { op: "link", change: "y", path: "openspec/changes/y" }] } } });
    const run = (...tracked: string[]) => rules(checkTree(adapter(files), [...files.keys(), ...tracked]));
    expect(run("sub/openspec/changes/x/a.md", "openspec/changes/y/b/c.md")).toEqual([]);
    expect(run("sub/openspec/changes/x-1/a.md", "openspec/changes/y")).toEqual(["change-path-missing", "change-path-missing"]);
  });
  it("reports an adapter whose size or chunks are of a wrong type", () => {
    const row = ["1", "s.png", "attachments/1-s.png", "10", "image/png", OID, "Jane Doe", "2026-11-06T10:00:00Z"];
    const files = tree({ tickets: { "T-1": { attachments: [row], files: { "1-s.png": "x".repeat(10) } } } });
    const run = (change: Json) => rules(checkTree(Object.assign(adapter(files), change), [...files.keys()]));
    for (const size of [Object.create(null), Symbol("x"), "10", Number.NaN]) expect(run({ size: () => size })).toContain("read-failed");
    for (const chunk of ["text", new Uint16Array(4), null]) expect(run({ chunks: () => [chunk] })).toContain("read-failed");
  });
  it("compares with no oversized file of a base, and says so", () => {
    const files = tree();
    for (const [name, size] of [["T-1/events.jsonl", 8 * 1024 * 1024 + 1], ["T-1/comments.md", 8 * 1024 * 1024 + 1], ["config.yaml", 65_537]] as const) {
      const base = new Map(files).set(`tickets/${name}`, "a".repeat(size));
      const sized = adapter(base);
      const { size: _, ...unsized } = sized;
      for (const a of [sized, unsized]) {
        const found = check(files, { base: { adapter: a, trackedFiles: [...base.keys()] } });
        expect(brief(found), name).toEqual([`size-limit ${name}`]);
      }
      const merged = check(files, { base: ref(files), mergeBase: ref(base) });
      expect(rules(merged).filter((rule) => rule !== "size-limit"), name).toEqual([]);
    }
  });
  it("matches globs of any shape", () => {
    const bound = (glob: string) => {
      const files = tree();
      const parts = text(files, "tickets/.frontmatter.yaml").split('"*/ticket.md"');
      expect(parts).toHaveLength(2);
      return check(files.set("tickets/.frontmatter.yaml", parts.join(JSON.stringify(glob)))).length === 0;
    };
    for (const glob of ["*/ticket.md", "**/ticket.md", "*/t**t.md", "*/*ick*.md", "**/*/**/ticket.md", "T-*/ticket*"]) expect(bound(glob), glob).toBe(true);
    for (const glob of ["*/*/ticket.md", "*/ticket.md*x", "*/*t*t*t*t*.md", "ticket.md"]) expect(bound(glob), glob).toBe(false);
  });
  it("reports an adapter that answers with no entry type", () => {
    for (const answer of ["other", 42, true, {}, "FILE", null]) {
      const files = tree();
      const a = adapter(files);
      a.type = () => answer as never;
      expect(rules(checkTree(a, [...files.keys()])), String(answer)).toContain("read-failed");
    }
  });
  it("survives an adapter that throws something unprintable", () => {
    const trap = Object.defineProperty(new Error("x"), "message", { get: () => { throw new Error("trap"); } });
    for (const thrown of [Object.create(null), trap]) {
      const files = tree();
      const a = adapter(files);
      a.type = () => { throw thrown; };
      expect(rules(checkTree(a, [...files.keys()]))).toContain("read-failed");
      expect(rules(check(files, { base: { adapter: a, trackedFiles: [...files.keys()] } }))).toContain("read-failed");
    }
  });
});

describe("what looks valid must be valid", () => {
  it("wants a real title line", () => {
    for (const title of ["## A ticket", "#<img src=x>", "#A ticket"]) {
      expect(rules(check(edit(tree(), "tickets/T-1/ticket.md", "# A ticket", title)))).toEqual(["derived-mismatch"]);
    }
  });
  it("wants a real LFS pointer", () => {
    const row = ["1", "s.png", "attachments/1-s.png", "10", "image/png", OID, "Jane Doe", "2026-11-06T10:00:00Z"];
    const run = (content: string) => rules(check(tree({ tickets: { "T-1": { attachments: [row], files: { "1-s.png": content } } } })));
    expect(run(pointer(OID, 10))).toEqual([]);
    for (const bad of [pointer(OID, 10).replace("git-lfs.github.com", "evil.example"), `${pointer(OID, 10)}payload`, pointer(OID, 10).replace("\nsize", "\njunk\nsize")]) {
      expect(run(bad)).toEqual(["attachment-pointer-mismatch"]);
    }
  });
  it("writes no relation name that is none", () => {
    const cfg = config((c) => c.relations.push({ name: "a\nstatus", inverse: "b" }));
    const files = folderSources("T-1", { events: [create(), link("a\nstatus", "X-1", { url: "https://x.example" })] });
    expect(regenerate(files, cfg)).toMatchObject({ files: {}, diagnostics: [{ severity: "error" }] });
  });
  it("keeps long mark runs out of normalisation and still compares", () => {
    const marks = "\u0301\u0316".repeat(20_000);
    expect(slug(`a${marks}b`)).toBe("ab");
    expect(matchThemes(`x${marks} decision`, [{ theme: "d", pattern: "decision" }])).toEqual(["d"]);
    expect(readFolderState({ "ticket.md": "x" }, config()).state).toBeUndefined();
  });
});
