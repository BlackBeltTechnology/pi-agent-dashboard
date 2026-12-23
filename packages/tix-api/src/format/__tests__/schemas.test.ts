import { describe, expect, it } from "vitest";
import { type Diagnostic, getSchema, parseFrontmatter } from "../index.js";
import { bundledValidator, KINDS, type Kind } from "../schemas.js";
import { checkFrontmatter } from "../validate.js";
import { brief, check, config, create, edit, events, link, rules, schema, setKey, text, tree } from "./helpers/fixture.js";

const validate = (kind: Kind, source: string): Diagnostic[] => {
  const parsed = parseFrontmatter(source, `${kind}.md`);
  return [...parsed.diagnostics, ...checkFrontmatter(kind, parsed, `${kind}.md`, { schema: getSchema(kind) })];
};

/** docs/ticket-common.md, `JNG-6440/ticket.md`, with `parent` in its template place. */
const JNG_6440 = `---
schema: ticket
key: JNG-6440
title: "Zeta migration (JNG-6349): upstream issues found while moving rackinspect to the 2026-11-09 judo-versions develop"
type: Bug
priority: Moderate
components: [ESM, Runtime]
referenced_modules: [judo-meta-psm, judo-tatami, judo-tatami-client]
labels: []
tags: ["component:esm", "component:runtime", "module:judo-meta-psm", "module:judo-tatami", "module:judo-tatami-client"]
fix_versions: []
rank: 3000
reporter: Gábor Flórián
created: 2026-11-16
parent: JNG-6349
status: todo
status_category: todo
resolution:
assignee: Róbert Csákány
updated: 2026-11-23
resolved:
imported_from: https://blackbelt.atlassian.net/browse/JNG-6440
---
`;
const JNG_6450 = `---
schema: relations
key: JNG-6450
parent: JNG-6440
children: []
changes: []
prs: []
commits: []
contains: [JNG-6451]
---
`;
const JNG_3459 = `---
schema: comments
key: JNG-3459
title: "Comments on JNG-3459"
count: 10
authors: [Róbert Csákány, Gábor Flórián, pi-agent]
themes: [decision, resolution, test]
tags: ["theme:decision", "theme:resolution", "theme:test"]
first: 2021-03-02
last: 2026-11-24
---
`;
const ATTACHMENTS = "---\nschema: attachments\nkey: JNG-1\ncount: 1\nmimes: [image/png]\ntotal_bytes: 10\n---\n";

const set = (source: string, key: string, value: string | null) =>
  source.replace(new RegExp(`^${key}:.*\\n`, "m"), () => (value === null ? "" : `${`${key}: ${value}`.trimEnd()}\n`));

describe("ticket", () => {
  it("accepts the source example and names each broken key (E38)", () => {
    expect(validate("ticket", JNG_6440)).toEqual([]);
    const add = (line: string) => JNG_6440.replace(/---\n$/, `${line}\n---\n`);
    expect(rules(validate("ticket", add("aliases: []")))).toEqual(["schema-value"]);
    expect(rules(validate("ticket", set(JNG_6440, "imported_from", "")))).toEqual(["schema-value"]);
    expect(rules(validate("ticket", set(JNG_6440, "rank", null)))).toEqual(["schema-missing-key"]);
    expect(rules(validate("ticket", add("foo: bar")))).toEqual(["schema-unknown-key"]);
  });

  it("reports the original position of parent as key order only (E38)", () => {
    const moved = set(JNG_6440, "parent", null).replace("status: todo\n", "status: todo\nparent: JNG-6349\n");
    expect(bundledValidator("ticket")(parseFrontmatter(moved).data)).toBe(true);
    expect(rules(validate("ticket", moved))).toEqual(["key-order"]);
  });

  it.each([
    ["updated", "2026-11"],
    ["updated", "2026-02-30"],
    ["updated", "2026-1-05"],
    ["updated", "2026-11-05T10:00:00Z"],
    ["updated", '"2026-11-05"'],
    ["labels", "backend"],
    ["labels", "[1]"],
    ["labels", "[True]"],
    ["title", "1234"],
    ["rank", "-1"],
    ["rank", "1.5"],
    ["rank", '"5"'],
    ["imported_from", "http://x"],
    ["imported_from", "javascript:alert(1)"],
  ])("rejects %s: %s (E39)", (key, value) => {
    const found = validate("ticket", set(JNG_6440, key, value));
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ severity: "error" });
    expect(found[0].message).toContain(key);
  });

  it("accepts an empty rank and a plain date, rejects an empty alias (E39)", () => {
    expect(validate("ticket", set(JNG_6440, "rank", ""))).toEqual([]);
    expect(validate("ticket", set(JNG_6440, "updated", "2026-11-05"))).toEqual([]);
    expect(rules(validate("ticket", JNG_6440.replace(/---\n$/, 'aliases: [""]\n---\n')))).toEqual(["yaml-profile"]);
  });
});

describe("integers", () => {
  it.each(["9007199254740992", "9007199254740993", "99999999999999999999", "9007199254740991.0", "1e3", "-0"])("rejects %s (E40)", (value) => {
    expect(rules(validate("ticket", set(JNG_6440, "rank", value)))).toEqual(["schema-value"]);
  });
  it("accepts 2^53 - 1 and applies the maximum to every integer key (E40)", () => {
    expect(validate("ticket", set(JNG_6440, "rank", "9007199254740991"))).toEqual([]);
    expect(rules(validate("comments", set(JNG_3459, "count", "9007199254740992")))).toEqual(["schema-value"]);
    expect(rules(validate("attachments", set(ATTACHMENTS, "total_bytes", "9007199254740992")))).toEqual(["schema-value"]);
  });
});

describe("other kinds", () => {
  it("accepts the source examples (E41)", () => {
    expect(validate("relations", JNG_6450)).toEqual([]);
    expect(validate("comments", JNG_3459)).toEqual([]);
    expect(validate("attachments", ATTACHMENTS)).toEqual([]);
  });
  it("rejects missing and extra keys (E41, E307)", () => {
    const guide = "---\nschema: guide\ntitle: Tickets\n---\n";
    expect(validate("guide", guide)).toEqual([]);
    expect(rules(validate("guide", set(guide, "title", null)))).toEqual(["schema-missing-key"]);
    expect(rules(validate("guide", set(guide, "schema", null)))).toEqual(["schema-missing-key"]);
    expect(rules(validate("guide", guide.replace("title", "key: T-1\ntitle")))).toEqual(["schema-unknown-key"]);
    expect(rules(validate("relations", set(JNG_6450, "commits", null)))).toEqual(["schema-missing-key"]);
    expect(rules(validate("attachments", set(ATTACHMENTS, "total_bytes", null)))).toEqual(["schema-missing-key"]);
    expect(rules(validate("attachments", ATTACHMENTS.replace("count", "title: x\ncount")))).toEqual(["schema-unknown-key"]);
  });
  it("orders relation directions by code unit (E41)", () => {
    const directions = (list: string) => JNG_6450.replace("contains: [JNG-6451]\n", list);
    expect(rules(validate("relations", directions("relates_to: [T-1]\nblocks: [T-1]\n")))).toEqual(["key-order"]);
    expect(validate("relations", directions("blocks: [T-1]\nrelates_to: [T-1]\n"))).toEqual([]);
  });
  it("validates parent as a string, not as a relation list (E157)", () => {
    const ajv = bundledValidator("relations");
    expect(ajv(parseFrontmatter(set(JNG_6450, "parent", "JNG-1")).data)).toBe(true);
    expect(ajv(parseFrontmatter(set(JNG_6450, "parent", "[JNG-1]")).data)).toBe(false);
    expect(ajv.errors?.every((e) => e.instancePath === "/parent")).toBe(true);
  });
});

it("enumerates no configured value in any schema (E153)", () => {
  const values = config().workflow.states.concat("Bug", "blocks", "Fixed", "High");
  const fixed = (node: unknown): unknown[] =>
    typeof node !== "object" || node === null
      ? []
      : Object.entries(node).flatMap(([k, v]) => (k === "enum" ? (v as unknown[]) : k === "const" ? [v] : fixed(v)));
  for (const kind of KINDS.filter((k) => k !== "config")) expect(fixed(getSchema(kind)).filter((v) => values.includes(v))).toEqual([]);
  // `todo | in-progress | done` in config.json are the fixed categories, not states.
  expect(fixed(getSchema("config")).filter((v) => values.includes(v))).toEqual(["todo", "in-progress", "done"]);
  expect(bundledValidator("ticket")(parseFrontmatter(set(JNG_6440, "status", "wip")).data)).toBe(true);
});

describe("relation key names", () => {
  const pair = () => tree({ tickets: { "JNG-10": { events: [create(), link("blocks", "T-1")] }, "T-1": { events: [create(), link("is_blocked_by", "JNG-10")] } } });
  const file = "tickets/JNG-10/relations.md";
  const withKey = (key: string, value = "[T-1]") => {
    const files = pair();
    return files.set(file, text(files, file).replace("\n---\n#", () => `\n${key}: ${value}\n---\n#`));
  };

  it.each(["Blocks", "1blocks", "_blocks", "blocks-by", "blöcks"])("rejects %s in code (E158, E42)", (key) => {
    const found = check(withKey(key)).filter((d) => d.file === file && d.message.includes(`\`${key}\``));
    expect(found).toHaveLength(1);
    expect(found[0].severity).toBe("error");
  });
  it("passes well-named keys on to the config check (E158, E42)", () => {
    for (const key of ["b", "b_9"]) expect(rules(check(withKey(key)))).toContain("name-unknown");
    expect(rules(check(withKey("precedes", "T-1")))).toContain("schema-value");
  });
  it("keeps the check when the repo schema admits any key (E159)", () => {
    const relations = schema("relations");
    relations.additionalProperties = { type: "array", items: { type: "string" } };
    const files = pair().set("tickets/.schema/relations.json", JSON.stringify(relations));
    expect(check(files)).toEqual([]);
    edit(files, file, "blocks: [T-1]\n", "Blocks: [T-1]\nblocks: [T-1]\nblocks-by: [T-1]\n");
    const messages = check(files).map((d) => d.message);
    expect(messages).toHaveLength(2);
    expect(messages.join()).toContain("`Blocks`");
    expect(messages.join()).toContain("`blocks-by`");
  });
});

it("judges status only against config.yaml (E153)", () => {
  expect(brief(check(setKey(tree(), "tickets/T-1/ticket.md", "status", "wip")))).toEqual(["derived-mismatch T-1/ticket.md"]);
  expect(events(create())).toContain('"op":"create"');
});
