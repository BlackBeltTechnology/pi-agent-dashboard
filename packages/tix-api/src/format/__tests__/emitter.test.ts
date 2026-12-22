import { expect, it } from "vitest";
import { normalizeItem, normalizeString } from "../frontmatter.js";
import { emitFrontmatter, parseFrontmatter } from "../index.js";
import { check, config, create, folder, random, text, tree } from "./helpers/fixture.js";

it("replaces quotes and backslashes (E142)", () => {
  const label = 'C:\\temp "x"';
  // A list item may not end with a quote, a scalar may.
  expect(emitFrontmatter({ labels: [label] })).toBe("---\nlabels:\n  - C:/temp 'x\n---\n");
  expect(emitFrontmatter({ title: label })).toBe("---\ntitle: C:/temp 'x'\n---\n");
  const source = "\n  - C:/temp 'x";
  const files = tree({ tickets: { "T-1": { static: { labels: source } } } });
  expect(text(files, "tickets/T-1/ticket.md")).toContain(`labels:${source}\ntags: ["label:c-temp-x"]\n`);
  expect(check(files)).toEqual([]);
});

it("drops an item reduced to nothing (E143)", () => {
  expect(emitFrontmatter({ labels: ["ok", '"', "'''", "\" 'x' \"", "\t"] })).toBe("---\nlabels: [ok, x]\n---\n");
});

it("agrees on a normalised assignee (E144)", () => {
  const name = 'Jane "JB" Brown';
  const files = tree({ config: config((c) => (c.people = { "Jane Doe": [], [name]: [] })), tickets: { "T-1": { events: [create(), { op: "assign", assignee: name }] } } });
  expect(text(files, "tickets/T-1/ticket.md")).toContain("assignee: Jane 'JB' Brown\n");
  expect(check(files)).toEqual([]);
});

it("normalises the frontmatter title and keeps the heading (E145)", () => {
  expect(emitFrontmatter({ title: '"hi" there\u2028x\u0000y\u007Fz' })).toBe("---\ntitle: \"'hi' there x y z\"\n---\n");
  const files = tree();
  const original = 'Say "hi"';
  files.set("tickets/T-1/ticket.md", text(files, "tickets/T-1/ticket.md").replace("title: A ticket", "title: Say 'hi'").replace("# A ticket", `# ${original}`));
  expect(check(files)).toEqual([]);
  files.set("tickets/T-1/ticket.md", text(files, "tickets/T-1/ticket.md").replace(`title: Say 'hi'`, "title: a b").replace(`# ${original}`, "# a\u2028b"));
  expect(check(files)).toEqual([]);
  expect(folder("T-1", { static: { title: "x" } }, config())["ticket.md"]).toContain("\n# x\n");
});

it("is idempotent for any string (E146)", () => {
  const next = random(23);
  const alphabet = ["\"", "\\", "'", "\t", " ", "\u00A0", "\u2029", "#", ":", ",", "[", "]", "a", "B", "1", "é"];
  for (let i = 0; i < 200; i++) {
    const s = Array.from({ length: Math.floor(next() * 12) }, () => alphabet[Math.floor(next() * alphabet.length)]).join("");
    expect(normalizeString(normalizeString(s))).toBe(normalizeString(s));
    expect(normalizeItem(normalizeItem(s))).toBe(normalizeItem(s));
    const block = emitFrontmatter({ title: s, labels: [s, "z"], tags: [s] });
    const parsed = parseFrontmatter(block);
    expect(parsed.diagnostics, JSON.stringify([s, block])).toEqual([]);
    expect(emitFrontmatter(parsed.data ?? {})).toBe(block);
  }
});

it("writes canonical bytes (E147, E148)", () => {
  expect(emitFrontmatter({ labels: ["a", "b"] })).toBe("---\nlabels: [a, b]\n---\n");
  const block = emitFrontmatter({ schema: "ticket", components: ["Model, Editor", "ESM"], labels: ["yes", "b"], tags: ["component:esm"], fix_versions: [], rank: 5, parent: "", resolved: null });
  expect(block).toBe('---\nschema: ticket\ncomponents:\n  - Model, Editor\n  - ESM\nlabels: ["yes", b]\ntags: ["component:esm"]\nfix_versions: []\nrank: 5\nparent:\nresolved:\n---\n');
});
