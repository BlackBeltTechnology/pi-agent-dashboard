import { describe, expect, it, vi } from "vitest";
import * as core from "../index.js";
import { bundledSchema, KINDS, repoSchemaProblem } from "../schemas.js";
import { adapter, brief, check, config, create, edit, errors, events, type Files, type Json, link, move, regenerateAll, rules, schema, setKey, text, tree } from "./helpers/fixture.js";

const { checkTree, compileRepoSchema, fold, getSchema, RULES } = core;
const TICKET = "tickets/T-1/ticket.md";
const TICKET_SCHEMA = "tickets/.schema/ticket.json";

/** A tree whose repo schema of one kind is edited. */
const withSchema = (kind: string, change: (s: Json) => void, spec: Parameters<typeof tree>[0] = {}): Files => {
  const s = schema(kind);
  change(s);
  return tree({ ...spec, schemas: { ...spec.schemas, [kind]: s } });
};
const problems = (kind: string, change: (s: Json) => void) => brief(check(withSchema(kind, change)));
/** Rebuild `properties` with a key inserted, renamed or moved. */
const reorder = (s: Json, order: (keys: string[]) => string[]) => {
  s.properties = Object.fromEntries(order(Object.keys(s.properties)).map((k) => [k, s.properties[k]]));
};
const rename = (s: Json, from: string, to: string, formerly = [from]) => {
  s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === from ? [to, { ...(v as object), formerly }] : [k, v])));
  s.required = s.required.map((k: string) => (k === from ? to : k));
};
const addKey = (key: string, sub: unknown) => (s: Json) => {
  s.properties[key] = sub;
};

describe("exports", () => {
  it("exports the documented functions and no migrate (E6)", () => {
    for (const name of [
      "parseFrontmatter", "emitFrontmatter", "parseEvents", "fold", "derive", "regenerate", "readFolderState", "evaluateCondition", "searchWeight",
      "compareKeys", "compareIds", "compareStrings", "slug", "sanitizeFileName", "matchThemes", "stateRank", "getSchema", "compileRepoSchema", "keyRoles",
      "demoteHeadings", "checkTree",
    ]) {
      expect(typeof (core as Record<string, unknown>)[name], name).toBe("function");
    }
    expect("migrate" in core).toBe(false);
  });
  it("looks schemas up by kind only (E7, E343)", () => {
    for (const kind of KINDS) expect(getSchema(kind)?.$id).toBe(`urn:ticket-common:${kind}`);
    expect(getSchema("meta")?.$id).toBe("urn:ticket-common:meta");
    for (const kind of ["ticket@1", "Ticket", "../ticket", "nope", 1, "__proto__", "constructor", "toString", "hasOwnProperty", "", "ticket.json", " ticket", "TICKET", "META", "rules", null, undefined]) {
      expect(getSchema(kind as string)).toBeUndefined();
    }
    expect(RULES).toContain("meta-schema");
  });
  it("hands out copies (X11)", () => {
    (getSchema("ticket") as Json).required = [];
    expect(rules(check(setKey(tree(), TICKET, "rank", null)))).toEqual(["schema-missing-key"]);
  });
});

describe("repo schemas", () => {
  it("accepts a key the repo adds, which the template rejects (E21)", () => {
    const files = withSchema("ticket", addKey("team", { type: "string" }));
    setKey(files, TICKET, "team", "core");
    expect(check(files)).toEqual([]);
    files.set(TICKET_SCHEMA, JSON.stringify(schema("ticket")));
    const found = check(files);
    expect(brief(found)).toEqual(["schema-unknown-key T-1/ticket.md"]);
    expect(found[0].message).toContain("team");
  });
  it("wants exactly one file per kind and does not compare it with the template (E22)", () => {
    const files = withSchema("relations", (s) => {
      s.title = "Our relations";
    });
    expect(check(files)).toEqual([]);
    files.delete("tickets/.schema/event.json");
    for (const name of ["ticket@1.json", "Ticket.json", "sub/ticket.json"]) files.set(`tickets/.schema/${name}`, "{}");
    expect(brief(check(files)).sort()).toEqual([
      "layout-unexpected-file .schema/Ticket.json",
      "layout-unexpected-file .schema/sub/ticket.json",
      "layout-unexpected-file .schema/ticket@1.json",
      "schema-file-missing .schema/event.json",
    ]);
  });
  it("checks core invariants only when the schema file is missing (E345)", () => {
    const files = tree({ tickets: { "T-1": {}, "T-2": {}, "T-3": {} } });
    files.delete(TICKET_SCHEMA);
    files.delete("tickets/.schema/event.json");
    setKey(files, TICKET, "zz_extra", "1");
    setKey(files, "tickets/T-2/ticket.md", "status", null);
    setKey(files, "tickets/T-3/ticket.md", "title", '"a\tb"');
    files.set("tickets/T-3/events.jsonl", text(files, "tickets/T-3/events.jsonl") + events({ op: "close", id: "AAAAAA" }));
    const found = check(files);
    expect(brief(found).sort()).toEqual([
      "event-schema T-3/events.jsonl",
      "schema-file-missing .schema/event.json",
      "schema-file-missing .schema/ticket.json",
      "schema-missing-key T-2/ticket.md",
      "yaml-profile T-3/ticket.md",
    ]);
  });
  it.each(["{", "", "[]", JSON.stringify({ ...schema("ticket"), $schema: "http://json-schema.org/draft-04/schema#" })])("rejects a malformed schema file %# (X5)", (content) => {
    const files = tree().set(TICKET_SCHEMA, content);
    expect(brief(check(files))).toEqual(["meta-schema .schema/ticket.json"]);
    expect(brief(check(setKey(files, TICKET, "status", null)))).toEqual(["meta-schema .schema/ticket.json", "schema-missing-key T-1/ticket.md"]);
  });
});

describe("events", () => {
  const line = (e: Json) => {
    const files = tree();
    const at = "tickets/T-1/events.jsonl";
    return files.set(at, `${text(files, at)}${typeof e === "string" ? e : events({ id: "AAAAAA", ...e })}`);
  };
  it("rejects a version key and an unknown op, and reads on (E59)", () => {
    for (const v of [1, 2, "1", null]) {
      expect(check(line({ op: "assign", assignee: "", v }))).toMatchObject([{ rule: "event-schema", line: 2, eventId: "AAAAAA" }]);
    }
    const files = line({ op: "close" });
    files.set("tickets/T-1/events.jsonl", text(files, "tickets/T-1/events.jsonl") + events({ op: "assign", id: "BBBBBB" }));
    expect(check(files)).toMatchObject([{ rule: "event-schema", line: 2 }, { rule: "event-schema", line: 3 }]);
  });
  it("closes every op (E60)", () => {
    const bad = [
      move("todo", "done", { assignee: "x" }),
      create("todo", { from: "todo" }),
      { op: "delete" },
      { op: undefined },
      { op: "edit", fields: ["title"], title: "x" },
    ];
    for (const event of bad) expect(check(line(event))).toMatchObject([{ rule: "event-schema", line: 2 }]);
    const branches = (getSchema("event") as Json).oneOf;
    for (const branch of branches) {
      expect(branch.additionalProperties).toBe(false);
      expect(Object.keys(branch.properties)).toEqual(expect.arrayContaining(["id", "ts", "actor", "op", "src"]));
    }
    expect(JSON.stringify(getSchema("event"))).not.toContain("unevaluatedProperties");
  });
  it("treats prototype names as foreign fields (X14)", () => {
    const base = '{"id":"AAAAAA","ts":"2026-11-01T12:00:00Z","actor":"Jane Doe","op":"assign","assignee":""';
    for (const extra of [',"__proto__":{"polluted":1}}\n', ',"constructor":{"prototype":{"polluted":1}}}\n']) {
      expect(check(line(base + extra))).toMatchObject([{ rule: "event-schema", line: 2 }]);
      expect(fold(core.parseEvents(base + extra).events, config()).assignee).toBe("");
    }
    expect(check(line({ op: "toString" }))).toMatchObject([{ rule: "event-schema" }]);
    expect(({} as Json).polluted).toBeUndefined();
  });
});

describe("closed files", () => {
  const COMMENT = "### 2026-11-05 10:00 · Jane Doe · c-1\n\nHello\n";
  const all = () =>
    tree({
      tickets: {
        "T-1": {
          events: [create(), link("blocks", "T-2")],
          comments: COMMENT,
          attachments: [["1", "a", "https://x.example/a", "", "text/plain", "", "Jane Doe", "2026-11-06T10:00:00Z"]],
        },
        "T-2": { events: [create(), link("is_blocked_by", "T-1")] },
      },
    });
  it("reports exactly the added key in every file kind (E150, E151)", () => {
    expect(check(all())).toEqual([]);
    for (const path of ["AGENTS.md", "T-1/ticket.md", "T-1/relations.md", "T-1/comments.md", "T-1/attachments.md"]) {
      const found = check(setKey(all(), `tickets/${path}`, "zz_extra", "1"));
      expect(found, path).toHaveLength(1);
      expect(found[0]).toMatchObject({ severity: "error", file: `tickets/${path}` });
      expect(found[0].message).toContain("zz_extra");
    }
    for (const path of ["config.yaml", ".frontmatter.yaml"]) {
      const files = all();
      const found = check(files.set(`tickets/${path}`, `${text(files, `tickets/${path}`)}zz_extra: 1\n`));
      expect(brief(found)).toEqual([`schema-unknown-key ${path}`]);
      expect(found[0].message).toContain("zz_extra");
    }
    const found = check(edit(all(), "tickets/T-1/events.jsonl", '"status":"todo"', '"status":"todo","zz":1'));
    expect(found).toMatchObject([{ rule: "event-schema", line: 1, eventId: "000001" }]);
    expect(found[0].message).toContain("zz");
    expect(brief(check(setKey(all(), TICKET, "summary", "x")))).toEqual(["schema-unknown-key T-1/ticket.md"]);
  });
  it("names a misspelt relation key (E154)", () => {
    const found = check(setKey(all(), "tickets/T-1/relations.md", "blcoks", "[T-2]"));
    expect(brief(found)).toEqual(["key-order T-1/relations.md", "name-unknown T-1/relations.md"]);
    expect(found[1].message).toContain("blcoks");
  });
  it.each([
    ["an alias bomb", "schema: config\npeople: {a: &a [x, x], b: &b [*a, *a], c: [*b, *b]}\n"],
    ["a list", "- a\n"],
    ["nothing", ""],
    ["no YAML", "a: [\n"],
    ["a repeated key", "schema: config\nschema: config\n"],
    ["a repeated nested key", "people: {a: [], a: []}\n"],
  ])("survives a config.yaml holding %s (X41)", (_name, content) => {
    const files = setKey(all(), "tickets/T-2/ticket.md", "rank", "-1").set("tickets/config.yaml", content);
    const found = check(files);
    expect(errors(found).filter((d) => d.file === "tickets/config.yaml")).toHaveLength(1);
    expect(brief(found)).toContain("schema-value T-2/ticket.md");
  });
});

describe("binding", () => {
  const BINDING = "tickets/.frontmatter.yaml";
  const bind = (from: string, to: string) => edit(tree(), BINDING, from, to);
  it("rejects unbound and misnamed files (E164, E165)", () => {
    for (const name of ["notes.md", "Ticket.md", "ticket.MD", "sub/ticket.md"]) {
      expect(brief(check(tree().set(`tickets/T-1/${name}`, "x")))).toEqual([`layout-unexpected-file T-1/${name}`]);
    }
    expect(brief(check(bind('  - {glob: "*/ticket.md", schema: .schema/ticket.json}\n', "")))).toEqual(["layout-unexpected-file T-1/ticket.md"]);
  });
  it("wants schema: to name the kind (E166)", () => {
    const files = () => tree({ tickets: { "T-1": { events: [create(), link("blocks", "X-1", { url: "https://x.example" })] } } });
    const at = "tickets/T-1/relations.md";
    expect(rules(check(setKey(files(), at, "schema", "ticket")))).toEqual(["schema-unbound"]);
    expect(rules(check(setKey(files(), at, "schema", "ticket/relations@1")))).toEqual(["schema-unbound"]);
    expect(rules(check(setKey(files(), at, "schema", null)))).toEqual(["schema-missing-key"]);
  });
  it("is itself closed and typed (E167)", () => {
    const added = tree().set(BINDING, `${text(tree(), BINDING)}checks: {}\n`);
    expect(brief(check(added))).toEqual(["schema-unknown-key .frontmatter.yaml"]);
    expect(check(added)[0].message).toContain("checks");
    expect(brief(check(bind("closed: true", 'closed: "true"')))).toEqual(["schema-value .frontmatter.yaml"]);
    const listed = brief(check(bind("schema: .schema/ticket.json", "schema: [.schema/ticket.json, .schema/guide.json]")));
    expect(listed).toContain("schema-value .frontmatter.yaml");
  });
  it.each(["../../etc/passwd", "/abs/ticket.json", ".schema\\\\ticket.json", ".schema/guide.json", "./.schema/ticket.json", ".schema//ticket.json", "tickets/.schema/ticket.json", ".schema/Ticket.json"])(
    "rejects the schema path %s and still checks tickets as tickets (E168, E169, E351)",
    (path) => {
      const files = setKey(bind("schema: .schema/ticket.json", `schema: "${path}"`), TICKET, "summary", "x");
      const a = adapter(files);
      expect(brief(checkTree(a, [...files.keys()]))).toEqual(["schema-unbound .frontmatter.yaml", "schema-unknown-key T-1/ticket.md"]);
      expect([...a.log.reads, ...a.log.types].filter((p) => !p.startsWith("tickets"))).toEqual([]);
    },
  );
  it("never uses a schema of an unknown kind (X6)", () => {
    const files = bind("schema: .schema/ticket.json", "schema: .schema/ticket7.json").set("tickets/.schema/ticket7.json", "{}");
    expect(brief(check(files))).toEqual(["schema-unbound .frontmatter.yaml", "layout-unexpected-file .schema/ticket7.json"]);
  });
  it("lets the path decide the kind (E170)", () => {
    const files = all4();
    const swap = (to: string, from: string) => new Map(files).set(`tickets/${to}`, text(files, `tickets/${from}`));
    for (const [to, from] of [["AGENTS.md", "T-1/ticket.md"], ["T-1/ticket.md", "AGENTS.md"], ["T-1/comments.md", "T-1/attachments.md"], ["T-1/attachments.md", "T-1/comments.md"], ["config.yaml", ".frontmatter.yaml"]]) {
      expect(errors(check(swap(to, from))).some((d) => d.file === `tickets/${to}`), to).toBe(true);
    }
  });
  const all4 = () =>
    tree({ tickets: { "T-1": { comments: "### 2026-11-05 10:00 · Jane Doe · c-1\n\nx\n", attachments: [["1", "a", "https://x.example/a", "", "text/plain", "", "Jane Doe", "2026-11-06T10:00:00Z"]] } } });
  it("survives a missing, broken or huge binding (X42)", () => {
    const missing = setKey(tree(), TICKET, "rank", "-1");
    missing.delete(BINDING);
    expect(brief(check(missing))).toEqual(["layout-missing-entry .frontmatter.yaml", "schema-value T-1/ticket.md"]);
    expect(brief(check(tree().set(BINDING, "a: [")))).toEqual(["frontmatter-parse .frontmatter.yaml"]);
    const rule = '  - {glob: "**/**/**/**/*.md", schema: .schema/ticket.json}\n';
    const huge = tree().set(BINDING, `root: tickets\nclosed: true\nrules:\n${rule.repeat(100)}`);
    expect(errors(check(huge)).every((d) => d.file === BINDING)).toBe(true);
  });
});

describe("meta-schema", () => {
  const META_TICKET = ["meta-schema .schema/ticket.json"];
  it.each<[string, (s: Json) => void]>([
    ["an open top level", (s) => (s.additionalProperties = true)],
    ["no additionalProperties", (s) => delete s.additionalProperties],
    ["an object property", addKey("x", { type: "object", additionalProperties: false, properties: {} })],
    ["an array of objects", addKey("x", { type: "array", items: { type: "object", additionalProperties: false, properties: {} } })],
    ["patternProperties", (s) => (s.patternProperties = { "^x_": { type: "string" } })],
    ["unevaluatedProperties", (s) => (s.unevaluatedProperties = false)],
    ["dependentSchemas", (s) => (s.dependentSchemas = {})],
    ["the relations exception", (s) => (s.additionalProperties = { type: "array", items: { type: "string" } })],
    ["string values for any key", (s) => (s.additionalProperties = { type: "string" })],
    ["an array of arrays", addKey("x", { type: "array", items: { type: "array", items: { type: "string" } } })],
    ["anyOf with an object", addKey("x", { anyOf: [{ type: "string" }, { type: "object", additionalProperties: false }] })],
    ["a type list with object", addKey("x", { type: ["string", "object"] })],
    ["a type list with array", addKey("x", { type: ["array", "null"] })],
    ["a remote $ref", addKey("x", { $ref: "https://example.com/s.json" })],
    ["a $dynamicRef", addKey("x", { $dynamicRef: "#x" })],
    ["a relative $ref", addKey("x", { $ref: "ticket.json" })],
    ["a $ref by urn", addKey("x", { $ref: "urn:ticket-common:guide" })],
    ["a file $ref", addKey("x", { $ref: "file:///etc/passwd" })],
    ["a remote $ref behind a local one", (s) => Object.assign(s, { $defs: { x: { $ref: "https://example.com/s.json" } } }) && addKey("x", { $ref: "#/$defs/x" })(s)],
    ["no $id", (s) => delete s.$id],
    ["the $id of another kind", (s) => (s.$id = "urn:ticket-common:guide")],
    ["an $id in another case", (s) => (s.$id = "urn:ticket-common:Ticket")],
    ["a misspelt keyword", addKey("x", { type: "string", maxLenght: 3 })],
    ["an unknown format", addKey("x", { type: "string", format: "colour" })],
    ["a pattern", addKey("x", { type: "string", pattern: "^[a-z]+$" })],
    ["a pattern in $defs", (s) => (s.$defs = { x: { type: "string", pattern: "a" } })],
    ["a pattern in items", addKey("x", { type: "array", items: { type: "string", pattern: "a" } })],
    ["a tightened core key", (s) => (s.properties.title = { ...s.properties.title, maxLength: 80 })],
    ["a widened core key", (s) => (s.properties.status = { type: ["string", "null"] })],
    ["a retyped core key", (s) => (s.properties.created = { type: "integer" })],
    ["a core key of two types", (s) => (s.properties.created = { anyOf: [{ type: "string" }, { type: "integer" }] })],
    ["a dropped optional core key", (s) => delete s.properties.imported_from],
    ["moved core keys", (s) => reorder(s, (keys) => ["schema", "status", ...keys.filter((k) => k !== "schema" && k !== "status")])],
    ["an optional core key", (s) => (s.required = s.required.filter((k: string) => k !== "title"))],
    ["an if/then", (s) => Object.assign(s, { if: { properties: { type: { const: "Bug" } } }, then: { required: ["resolved"] } })],
    ["an allOf", (s) => (s.allOf = [{ required: ["resolved"] }])],
    ["a malformed formerly", addKey("x", { type: "string", formerly: [] })],
    ["a scalar formerly", addKey("x", { type: "string", formerly: "x" })],
    ["a repeated formerly", addKey("x", { type: "string", formerly: ["x", "x"] })],
  ])("rejects %s (E320–E324, E329, E330, E333, E346, E348, E360, E369)", (_name, change) => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const files = withSchema("ticket", change);
    const a = adapter(files);
    expect(brief(checkTree(a, [...files.keys()]))).toEqual(META_TICKET);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(a.log.reads.filter((p) => !p.startsWith("tickets/"))).toEqual([]);
    // The core invariants still hold.
    expect(brief(check(setKey(files, TICKET, "status", null)))).toEqual([...META_TICKET, "schema-missing-key T-1/ticket.md"]);
  });

  it.each<[string, string, (s: Json) => void]>([
    ["a local $ref", "ticket", (s) => Object.assign(s, { $defs: { x: { type: "string" } } }) && addKey("x", { $ref: "#/$defs/x" })(s)],
    ["a nullable by anyOf", "ticket", addKey("x", { anyOf: [{ type: "string" }, { type: "null" }] })],
    ["a nullable by type list", "ticket", addKey("x", { type: ["string", "null"] })],
    ["a described core key", "ticket", (s) => (s.properties.title.description = "Short.")],
    ["pattern as a value", "ticket", addKey("x", { type: "string", enum: ["pattern"], description: "pattern", examples: [{ pattern: "x" }] })],
    ["a dropped template key", "ticket", (s) => delete s.properties.aliases],
    ["nested closed objects", "config", addKey("teams", { type: "array", items: { type: "object", additionalProperties: false, properties: { name: { type: "string" } } } })],
    ["a map named pattern", "config", addKey("pattern", { type: "object", additionalProperties: { type: "string" } })],
    ["key names bounded in length", "config", (s) => (s.properties.people.propertyNames = { maxLength: 40 }) && delete s.properties.people.propertyNames],
    ["an added key", "config", addKey("team_lead", { type: "string" })],
    ["an addition to workflow", "config", (s) => (s.properties.workflow.properties.tones = { type: "object", additionalProperties: { type: "string" } })],
    ["the template", "event", () => {}],
    ["the template", "relations", () => {}],
  ])("accepts %s in %s.json (E320, E321, E329–E331, E346, E353, E369)", (_name, kind, change) => {
    const files = withSchema(kind, change);
    if (_name === "a dropped template key") expect(text(files, TICKET)).not.toContain("aliases");
    expect(check(files)).toEqual([]);
  });

  it("keeps propertyNames without a pattern on a repo-added map (E331)", () => {
    const names = { type: "object", additionalProperties: { type: "string" }, propertyNames: { maxLength: 40 } };
    expect(problems("config", addKey("teams", names))).toEqual([]);
    expect(problems("config", addKey("teams", { ...names, propertyNames: { pattern: "^a" } }))).toEqual(["meta-schema .schema/config.json"]);
  });

  it.each<[string, (s: Json) => void]>([
    ["a dropped op", (s) => s.oneOf.splice(1, 1)],
    ["an added op", (s) => s.oneOf.push({ ...s.oneOf[0], properties: { ...s.oneOf[0].properties, op: { type: "string", const: "close" } } })],
    ["a renamed field", (s) => (s.oneOf[2].properties = { ...s.oneOf[2].properties, owner: { type: "string" } }) && delete s.oneOf[2].properties.assignee],
    ["a retyped field", (s) => (s.oneOf[0].properties.ts = { type: "integer" })],
    ["an added field", (s) => (s.oneOf[1].properties.note = { type: "string" })],
    ["an optional core field", (s) => (s.oneOf[1].required = s.oneOf[1].required.filter((k: string) => k !== "actor"))],
    ["an open branch", (s) => delete s.oneOf[1].additionalProperties],
    ["a pattern in a branch", (s) => (s.oneOf[0].properties.id.pattern = "a")],
  ])("fixes event.json: %s (E320, E322, E346)", (_name, change) => {
    expect(problems("event", change)).toEqual(["meta-schema .schema/event.json"]);
  });

  it.each<[string, string, (s: Json) => void]>([
    ["config", "a dropped core key", (s) => delete s.properties.search_weights],
    ["config", "a retyped nested core key", (s) => (s.properties.workflow.properties.states = { type: "string" })],
    ["config", "an open map", (s) => (s.properties.workflow.properties.category.additionalProperties = true)],
    ["config", "an open nested object", (s) => delete s.properties.workflow.additionalProperties],
    ["config", "a transition graph", (s) => (s.properties.workflow.properties.transitions = { type: "array", items: { type: "string" } })],
    ["config", "retired transitions", (s) => (s.properties.workflow.properties.retired_transitions = { type: "array", items: { type: "string" } })],
    ["config", "a pattern on map keys", (s) => (s.properties.people.propertyNames = { pattern: "^[a-z]+$" })],
    ["binding", "a dropped closed", (s) => delete s.properties.closed],
    ["binding", "a dropped root", (s) => delete s.properties.root],
    ["relations", "a dropped parent", (s) => delete s.properties.parent],
  ])("fixes %s.json: %s (E322, E333, E346, E353, E369, E373)", (kind, name, change) => {
    const found = check(withSchema(kind, change)).filter((d) => d.rule === "meta-schema");
    expect(found.map((d) => d.file)).toEqual([`tickets/.schema/${kind}.json`]);
    if (name.includes("transition")) expect(found[0].message).toContain("workflow is free");
  });

  it("turns repo-owned checks off while the schema fails (E332)", () => {
    const files = withSchema("ticket", (s) => (s.additionalProperties = true), { tickets: { "T-1": {}, "T-2": {}, "T-3": {}, "T-4": {} } });
    setKey(files, TICKET, "zz_extra", "1");
    setKey(files, "tickets/T-2/ticket.md", "fix_versions", "5");
    setKey(files, "tickets/T-3/ticket.md", "status", null);
    setKey(files, "tickets/T-4/ticket.md", "title", '"a\tb"');
    expect(brief(check(files))).toEqual(["meta-schema .schema/ticket.json", "schema-missing-key T-3/ticket.md", "yaml-profile T-4/ticket.md"]);
  });

  it("detects a tool and a repo schema out of step (E354)", () => {
    const extended = structuredClone(bundledSchema("event")) as Json;
    extended.oneOf.push({ ...extended.oneOf[0], properties: { ...extended.oneOf[0].properties, op: { type: "string", const: "close" } } });
    expect(repoSchemaProblem("event", bundledSchema("event"), extended)).toContain("another tool version");
    const files = tree({ schemas: { event: extended } });
    files.set("tickets/T-1/events.jsonl", text(files, "tickets/T-1/events.jsonl") + events({ op: "close", status: "todo", id: "AAAAAA" }));
    expect(brief(check(files))).toEqual(["meta-schema .schema/event.json", "event-schema T-1/events.jsonl"]);
  });

  it("compiles through one path that never throws and never builds a repo regex (E362)", () => {
    const bad = schema("config");
    bad.properties.prefix.pattern = "(tix-marker+)+$";
    const { validate, diagnostics } = compileRepoSchema("config", bad);
    expect(validate).toBeUndefined();
    expect(diagnostics).toMatchObject([{ rule: "meta-schema" }]);
    expect(typeof compileRepoSchema("config", schema("config")).validate).toBe("function");
    for (const junk of [null, 1, "x", [], undefined]) expect(compileRepoSchema("ticket", junk).diagnostics).toHaveLength(1);
    expect(compileRepoSchema("nope", {}).diagnostics).toHaveLength(1);
    const built: string[] = [];
    const Original = RegExp;
    vi.stubGlobal("RegExp", new Proxy(Original, {
      construct(target, args) {
        built.push(String(args[0]));
        return new target(args[0], args[1]);
      },
    }));
    try {
      expect(rules(check(tree({ schemas: { config: bad } })))).toEqual(["meta-schema"]);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(built.filter((p) => p.includes("tix-marker"))).toEqual([]);
  });
});

describe("repo-owned keys", () => {
  it("applies the repo's own types and positions (E324, E333)", () => {
    const dropped = withSchema("ticket", (s) => {
      delete s.properties.fix_versions;
      s.required = s.required.filter((k: string) => k !== "fix_versions");
    }, { tickets: { "T-1": { static: { fix_versions: null } } } });
    expect(check(dropped)).toEqual([]);
    const retyped = withSchema("ticket", (s) => (s.properties.labels = { type: "string" }));
    expect(brief(check(retyped))).toEqual(["schema-value T-1/ticket.md"]);
    const inserted = withSchema("ticket", (s) => {
      s.properties.team = { type: "string" };
      reorder(s, (keys) => ["schema", "key", "team", ...keys.filter((k) => !["schema", "key", "team"].includes(k))]);
    });
    edit(inserted, TICKET, "title:", "team: core\ntitle:");
    expect(check(inserted)).toEqual([]);
    const renamed = withSchema("ticket", (s) => rename(s, "status", "state"));
    expect(brief(check(renamed))).toEqual(["meta-schema .schema/ticket.json"]);
  });

  it("lists every file a schema change leaves behind, in one run (E325, E358)", () => {
    const tickets = { "T-1": {}, "T-2": {}, "T-3": {} };
    const added = withSchema("ticket", (s) => {
      s.properties.team = { type: "string" };
      s.required.push("team");
    }, { tickets });
    expect(rules(check(added))).toEqual(["schema-missing-key", "schema-missing-key", "schema-missing-key"]);
    const renamed = withSchema("ticket", (s) => rename(s, "fix_versions", "releases"), { tickets: { "T-1": {}, "T-2": {} }, config: config((c) => (c.key_roles = { fix_versions: "releases" })) });
    const found = check(renamed);
    for (const key of ["T-1", "T-2"]) {
      expect(rules(found.filter((d) => d.file === `tickets/${key}/ticket.md`)).sort()).toEqual(["name-former", "schema-missing-key", "schema-unknown-key"]);
    }
    expect(found.find((d) => d.rule === "name-former")?.message).toContain("`releases`");
    const retyped = withSchema("ticket", (s) => (s.properties.rank = { type: "string" }), { tickets: { "T-1": { static: { rank: "5" } } } });
    expect(brief(check(retyped))).toEqual(["schema-value T-1/ticket.md"]);
  });

  it("never reuses a former property name (E327, E334, E371)", () => {
    const reused = withSchema("ticket", (s) => {
      s.properties.releases = { type: "array", items: { type: "string" }, formerly: ["fix_versions"] };
      s.properties.team = { type: "string" };
      s.required.push("team");
    });
    const found = check(setKey(reused, TICKET, "status", null));
    expect(brief(found)).toEqual(["name-reused .schema/ticket.json", "schema-missing-key T-1/ticket.md"]);
    expect(found[1].message).toContain("status");
    expect(problems("ticket", addKey("releases", { type: "string", formerly: ["releases"] }))).toEqual(["name-reused .schema/ticket.json"]);
    expect(problems("ticket", (s) => {
      s.properties.a = { type: "string", formerly: ["old"] };
      s.properties.b = { type: "string", formerly: ["old"] };
    })).toEqual(["name-former-claimed .schema/ticket.json"]);
  });

  it("keeps one name space per schema and resolves a twice renamed key (E334)", () => {
    const cfg = (to: string) => config((c) => (c.key_roles = { fix_versions: to }));
    const ticket = schema("ticket");
    rename(ticket, "fix_versions", "releases");
    const guide = schema("guide");
    guide.properties.fix_versions = { type: "string" };
    const files = tree({ config: cfg("releases"), schemas: { ticket, guide }, tickets: { "T-1": { static: { fix_versions: null, releases: "[]" } } } });
    expect(check(files)).toEqual([]);
    const twice = withSchema("ticket", (s) => rename(s, "fix_versions", "versions", ["fix_versions", "releases"]), {
      config: cfg("versions"),
      tickets: { "T-1": {}, "T-2": { static: { fix_versions: null, releases: "[]" } } },
    });
    const former = check(twice).filter((d) => d.rule === "name-former");
    expect(former.map((d) => d.file)).toEqual(["tickets/T-1/ticket.md", "tickets/T-2/ticket.md"]);
    expect(former.every((d) => d.message.includes("`versions`"))).toBe(true);
  });

  it("reports a key beside its former name once (E352)", () => {
    const files = withSchema("ticket", (s) => (s.properties.fix_versions.formerly = ["releases"]), {
      tickets: { "T-1": { static: { fix_versions: '["1.3"]' } }, "T-2": { static: { fix_versions: '["1.3"]' } }, "T-3": {} },
    });
    setKey(files, TICKET, "releases", '["1.2"]');
    setKey(files, "tickets/T-2/ticket.md", "releases", '["1.3"]');
    setKey(files, "tickets/T-3/ticket.md", "fix_versions", null);
    setKey(files, "tickets/T-3/ticket.md", "releases", '["1.2"]');
    const found = check(files);
    expect(rules(found.filter((d) => d.file === TICKET))).toEqual(["name-former-duplicate"]);
    expect(rules(found.filter((d) => d.file === "tickets/T-2/ticket.md"))).toEqual(["name-former-duplicate"]);
    expect(found.find((d) => d.file === TICKET)?.message).toMatch(/`fix_versions`.*`releases`.*tix edit T-1 --unset releases/);
    expect(rules(found.filter((d) => d.file === "tickets/T-3/ticket.md"))).toContain("name-former");
  });

  it("derives in the repo's key order (E325)", () => {
    const s = schema("ticket");
    s.properties.team = { type: "string" };
    const files = tree({ schemas: { ticket: s }, tickets: { "T-1": { static: { team: "core" } } } });
    expect(check(files)).toEqual([]);
    expect(check(regenerateAll(files, undefined, { ticket: s }))).toEqual([]);
  });
});
