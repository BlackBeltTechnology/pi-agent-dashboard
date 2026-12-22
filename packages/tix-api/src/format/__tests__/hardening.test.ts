/** Regressions of the security review: small inputs that once crashed, hung or misled the core. */
import { describe, expect, it } from "vitest";
import { checkTree, compileRepoSchema, derive, matchThemes, parseEvents, readFolderState, regenerate, slug } from "../index.js";
import { adapter, brief, check, config, create, edit, errors, events, type Files, folderSources, type Json, link, pointer, ref, rules, schema, text, tree } from "./helpers/fixture.js";

const EVENTS = "tickets/T-1/events.jsonl";
const OID = "a".repeat(64);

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
    expect(compiled((s) => (s.properties.x = { $ref: "#/properties/x" }))).toEqual(["meta-schema"]);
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
