import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { parseFrontmatter as kbParse } from "../../../../kb/src/frontmatter.js";
import { emitFrontmatter, type Frontmatter, parseFrontmatter } from "../index.js";
import { brief, check, config, type Files, rules, text, tree } from "./helpers/fixture.js";

const TICKET = "tickets/T-1/ticket.md";
/** A valid ticket with one frontmatter key (and, for the title, its heading) written as given. */
function written(key: string, raw: string, base: Files = tree()): Files {
  const files = new Map(base);
  const lines = text(files, TICKET).replace(new RegExp(`^${key}:.*\\n`, "m"), () => `${key}:${raw}\n`);
  return files.set(TICKET, key === "title" ? lines.replace("\n# A ticket\n", "\n#\n") : lines);
}
/** Diagnostics apart from the `tags` mirror, which follows any label. */
const found = (key: string, raw: string) => check(written(key, raw)).filter((d) => !d.message.includes("`tags`"));
const accepted = (key: string, raw: string) => expect(found(key, raw), `${key}:${raw}`).toEqual([]);
const rejected = (key: string, raw: string) => {
  const list = found(key, raw);
  expect(list.length, `${key}:${raw}`).toBeGreaterThan(0);
  expect(list.every((d) => d.severity === "error" && d.file === TICKET)).toBe(true);
};
/** Emit, then read back with this parser, a YAML 1.2 parser and kb's subset parser. */
const readers = (data: Frontmatter) => {
  const block = emitFrontmatter(data);
  return [parseFrontmatter(block).data, parse(block.split("---\n")[1], { version: "1.2" }), kbParse(block).fm];
};

describe("values", () => {
  it("reads an empty value, never null (E116)", () => {
    rejected("parent", " null");
    rejected("parent", " ~");
    accepted("parent", "");
  });
  it("is flat (E117)", () => {
    rejected("title", "\n  en: foo");
    rejected("labels", " [{a: 1}]");
    rejected("labels", "\n  - a: 1");
  });
  it("reads YAML 1.1 booleans as strings (E119, E121)", () => {
    for (const raw of [" [NO]", "\n  - NO"]) {
      expect(parseFrontmatter(`---\nlabels:${raw}\n---\n`).data?.labels).toEqual(["NO"]);
      accepted("labels", raw);
    }
    accepted("labels", " [yes]");
    const off = config((c) => c.resolutions.push("Off"));
    const files = tree({ config: off, tickets: { "T-1": { events: [{ op: "create", status: "todo" }, { op: "move", from: "todo", to: "done", resolution: "Off" }] } } });
    expect(text(files, TICKET)).toContain('resolution: "Off"\n');
    expect(check(written("resolution", " Off", files))).toEqual([]);
  });
  it("quotes YAML 1.1 booleans (E120)", () => {
    expect(emitFrontmatter({ labels: ["yes", "Y", "n", "On", "OFF"], resolution: "Off" })).toBe('---\nlabels: ["yes", "Y", "n", "On", "OFF"]\nresolution: "Off"\n---\n');
  });
  it("wants strings to be strings (E122)", () => {
    rejected("title", " 1234");
    rejected("labels", " [True]");
    rejected("title", " 1.5");
    rejected("reporter", " true");
    expect(emitFrontmatter({ title: "1234", labels: ["True"], reporter: "1.5" })).toBe('---\ntitle: "1234"\nlabels: ["True"]\nreporter: "1.5"\n---\n');
  });
  it("wants bare dates (E123)", () => {
    rejected("created", ' "2026-11-01"');
    rejected("updated", ' "2026-11-01"');
    expect(parseFrontmatter("---\ncreated: 2026-11-16\n---\n").data?.created).toBe("2026-11-16");
  });
  it("compares after NFC (E124)", () => {
    const files = tree({ config: config((c) => (c.people = { "R\u00f3bert": [], "Jane Doe": [] })), tickets: { "T-1": { events: [{ op: "create", status: "todo" }, { op: "assign", assignee: "R\u00f3bert" }] } } });
    expect(check(written("assignee", " Ro\u0301bert", files))).toEqual([]);
  });
  it.each(["NULL", "Null", "True", "TRUE", "+5", "0x1f", "0o17", "1e3", ".inf", "-.Inf", ".nan", "0.", ".5"])("rejects the plain scalar %s (E125)", (value) => {
    rejected("resolution", ` ${value}`);
    expect(parseFrontmatter(`---\nresolution: "${value}"\n---\n`)).toMatchObject({ data: { resolution: value }, diagnostics: [] });
  });
  it("reads integers alike (E126)", () => {
    accepted("rank", " 5");
    accepted("rank", " 05");
    expect(parse("05", { version: "1.2" })).toBe(5);
    expect(rules(found("rank", " -0"))).toEqual(["schema-value"]);
    expect(rules(found("rank", " 1.5"))).toEqual(["schema-value"]);
  });
  it("round-trips look-alike strings through three parsers (E127)", () => {
    const labels = ["NULL", "+5", "1e3", ".nan", "0x1f", "12", "yes", "true", "~", "null", "-1", "a: b", "a:", "#x", "- x"];
    expect(emitFrontmatter({ labels })).toContain('"NULL"');
    for (const data of readers({ labels })) expect(data).toEqual({ labels });
  });
});

describe("profile", () => {
  it("knows no escapes and no single quotes (E128, E131)", () => {
    for (const raw of [' "Say \\"hi\\""', ' "a\\\\b"', ' "\\u0041"', " 'x'", " a #b", " >\n  a\n  b", " |\n  a"]) rejected("title", raw);
    accepted("title", " a#b");
  });
  it("writes a block list when an item holds a flow character (E129)", () => {
    expect(emitFrontmatter({ components: ["Model, Editor"] })).toBe("---\ncomponents:\n  - Model, Editor\n---\n");
    for (const c of ["#", "[", "]", "{", "}"]) {
      const data = { components: [`a${c}b`, "c"] };
      expect(emitFrontmatter(data)).toBe(`---\ncomponents:\n  - a${c}b\n  - c\n---\n`);
      for (const read of readers(data)) expect(read).toEqual(data);
      rejected("components", ` [a${c}b]`);
    }
    // Written inline, the comma splits the item, which no parser can see; quoting it is what fails.
    rejected("components", ' ["Model, Editor"]');
  });
  it("keeps any title on one line (E130)", () => {
    for (const size of [150, 20_000]) {
      const title = "word ".repeat(size / 5).trim();
      const block = emitFrontmatter({ title });
      expect(block).toBe(`---\ntitle: ${title}\n---\n`);
      for (const read of readers({ title })) expect(read).toEqual({ title });
    }
  });
  it("allows no tab (E132)", () => {
    for (const raw of [' "a\tb"', " foo\t# c", "\tfoo"]) rejected("title", raw);
    rejected("labels", "\n  -\ta");
  });
  it("has two line shapes (E133, E134)", () => {
    rejected("labels", "\n  - a\n  # note\n  - b");
    for (const line of ["  title: foo", "Title: foo", "", "# c", "- a", "    - a"]) rejected("reporter", ` Jane Doe\n${line}`);
    rejected("labels", " [a]\n  - b");
    rejected("title", "foo");
  });
  it("has no empty and no quote-edged items (E135, E136)", () => {
    for (const raw of [" [a, , b]", " [a, b, ]", "\n  - ", "\n  - 'x", "\n  - x'", '\n  - "x', " [x']"]) rejected("labels", raw);
  });
  it("quotes what a plain scalar cannot hold (E137, E138)", () => {
    const title = "Zeta migration (JNG-6349): upstream issues";
    expect(emitFrontmatter({ title })).toBe(`---\ntitle: "${title}"\n---\n`);
    expect(emitFrontmatter({ title: "Note:", labels: ["note: x"] })).toBe('---\ntitle: "Note:"\nlabels: ["note: x"]\n---\n');
    rejected("title", ` ${title}`);
    for (const c of ["#", "-", "?", ":", ",", "[", "]", "{", "}", "&", "*", "!", "|", ">", "'", "%", "@", "`"]) {
      const value = `${c}42 crash`;
      expect(emitFrontmatter({ title: value })).toBe(`---\ntitle: "${value}"\n---\n`);
      for (const read of readers({ title: value })) expect(read).toEqual({ title: value });
      rejected("title", ` ${value}`);
    }
  });
  it("lets scalars be empty, schema and lists not (E139)", () => {
    accepted("title", "");
    accepted("rank", "");
    expect(rules(found("schema", ""))).toEqual(["schema-value"]);
    expect(rules(found("labels", ""))).toEqual(["schema-value"]);
  });
  it("trims like JavaScript (E140, E141)", () => {
    for (const raw of [" abc\u00A0", " \uFEFFabc", " abc\u3000", " abc\u2003", ' "abc "', " abc "]) rejected("title", raw);
    for (const raw of [" abc\u200B", " abc\u180E"]) accepted("title", raw);
  });
});

describe("files", () => {
  it("orders keys per kind (E118)", () => {
    const files = tree({ tickets: { "T-1": { comments: "### 2026-11-05 10:00 · Jane Doe · c-1\n\nx\n" } } });
    const swap = (path: string, from: string, to: string) => new Map(files).set(path, text(files, path).replace(from, to));
    expect(brief(check(swap(TICKET, "key: T-1\ntitle: A ticket\n", "title: A ticket\nkey: T-1\n")))).toEqual(["key-order T-1/ticket.md"]);
    expect(brief(check(swap("tickets/T-1/comments.md", "title: Comments on T-1\ncount: 1\n", "count: 1\ntitle: Comments on T-1\n")))).toEqual(["key-order T-1/comments.md"]);
  });
  it("accepts CRLF and no lone CR (E309)", () => {
    const files = new Map([...tree()].map(([p, c]) => [p, p.endsWith(".md") ? String(c).replaceAll("\n", "\r\n") : c] as const));
    expect(check(files)).toEqual([]);
    rejected("reporter", " Jane\rDoe");
  });
  it("never expands an alias (X35)", () => {
    const files = tree();
    const at = text(files, TICKET).replace("components: []", "components: *a").replace("labels: []", "labels: &a [x]");
    expect(rules(check(files.set(TICKET, at)))).toEqual(["yaml-profile", "yaml-profile"]);
  });
  it("reports a missing and an unclosed block and goes on (X36)", () => {
    const files = tree({ tickets: { "T-1": { events: [{ op: "create", status: "todo" }, { op: "link", pr: "https://github.com/o/r/pull/7" }] }, "T-2": {}, "T-3": {} } });
    files.set("tickets/T-1/relations.md", "# Relations of T-1\n");
    files.set("tickets/T-2/ticket.md", "---\nschema: ticket\n");
    files.set("tickets/T-3/ticket.md", text(files, "tickets/T-3/ticket.md").replace("rank:", "rank: -1"));
    expect(brief(check(files))).toEqual(["frontmatter-missing T-1/relations.md", "frontmatter-parse T-2/ticket.md", "schema-value T-3/ticket.md"]);
  });
  it("leaves Markdown attachments alone (X37)", () => {
    const row = ["a-7K2M9P", "notes.md", "attachments/a-7K2M9P-notes.md", "5", "text/markdown", "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", "Jane Doe", "2026-11-06T10:00:00Z"];
    expect(check(tree({ tickets: { "T-1": { attachments: [row], files: { "a-7K2M9P-notes.md": "hello" } } } }))).toEqual([]);
  });
});
