import { describe, expect, it } from "vitest";
import { parseComments } from "../comments.js";
import { demoteHeadings, regenerate } from "../index.js";
import { brief, check, config, edit, type Files, folderSources, regenerateAll, rules, text, tree } from "./helpers/fixture.js";

const PATH = "tickets/T-1/comments.md";
const heading = (minute: string, author: string, id: string) => `### ${minute} · ${author} · ${id}`;
const block = (minute: string, author: string, id: string, body = "Text.") => `${heading(minute, author, id)}\n\n${body}\n\n`;
const cfg = () => config((c) => (c.people = { "Jane Doe": [], Ann: [], Bob: [], "Anna · QA": [], "A · B · C": [], "Bob · c-5": [], X: [], Y: [] }));
/** A folder whose `comments.md` body is exactly `body` (no re-sorting), frontmatter derived from it. */
const withBody = (body: string): Files => {
  const files = tree({ config: cfg(), tickets: { "T-1": { comments: body } } });
  const [, fm] = text(files, PATH).split("---\n");
  return files.set(PATH, `---\n${fm}---\n# Comments on T-1\n\n${body}`);
};
const found = (body: string) => check(withBody(body));

it.each(["c-1", "c-999999999999999", "n-7K2M9P"])("accepts the comment id %s (E31)", (id) => {
  expect(found(block("2026-11-05 10:00", "Ann", id))).toEqual([]);
});
it.each(["c-1000000000000000", "c-007", "c-0", "n-7k2m9p", "n-7K2M9", "n-7K2M9PQ", "n-ABCDEI", "n-ABCDEL", "n-ABCDEO", "n-ABCDEU"])("rejects the comment id %s (E31)", (id) => {
  const files = withBody(block("2026-11-05 10:00", "Ann", "c-1"));
  expect(rules(check(edit(files, PATH, "· c-1", `· ${id}`)))).toContain("comment-heading-invalid");
});

describe("comments", () => {
  it.each(["c-5", "n-7K2M9P"])("reports the second use of %s (E230)", (id) => {
    const list = found(block("2026-01-01 10:00", "Ann", id) + block("2026-01-02 09:00", "Bob", id));
    expect(list).toMatchObject([{ rule: "id-duplicate", severity: "error", file: PATH, line: 18 }]);
    expect(list[0].message).toContain(id);
  });
  it("scopes ids to a file (E231)", () => {
    const comments = block("2026-01-01 10:00", "Ann", "c-5");
    expect(check(tree({ config: cfg(), tickets: { "JNG-10": { comments }, "JNG-11": { comments } } }))).toEqual([]);
  });
  it("splits author and id at the last separator (E232)", () => {
    const parse = (author: string, id: string) => parseComments(`# Comments on T-1\n\n${block("2026-01-01 10:00", author, id)}`).comments.map((c) => [c.author, c.id]);
    expect(parse("Anna · QA", "c-1")).toEqual([["Anna · QA", "c-1"]]);
    expect(parse("A · B · C", "n-7K2M9P")).toEqual([["A · B · C", "n-7K2M9P"]]);
    expect(parse("Bob · c-5", "c-6")).toEqual([["Bob · c-5", "c-6"]]);
    expect(found(block("2026-01-01 10:00", "Anna · QA", "c-1"))).toEqual([]);
  });
  it.each([
    "### 2026-01-01 10:00 • Ann • c-1", "### 2026-01-01 10:00 . Ann . c-1", "### 2026-01-01 10:00 · Ann · c-0", "### 2026-01-01 10:00 · Ann · c-01",
    "### 2026-1-1 10:00 · Ann · c-1", "### 2026-01-01 10:00 · Ann · c-1 ", "### 2026-01-01 10:00 · Ann · n-7k2m9p", "# Title", "## Section", " ### x", "###",
    "### 2026-02-29 10:00 · Ann · c-1", "### 2026-01-01 24:00 · Ann · c-1", "### 2026-01-01 23:60 · Ann · c-1",
  ])("rejects the heading %j (E233, E236)", (line) => {
    const list = found(`${block("2026-01-01 09:00", "Ann", "c-9")}${line}\n\nx\n`);
    expect(list).toMatchObject([{ rule: "comment-heading-invalid", severity: "error", line: 18 }]);
  });
  it("reads level 4 as body text and accepts a leap day (E233, E236)", () => {
    expect(found(block("2026-01-01 09:00", "Ann", "c-9", "#### 2026-01-01 10:00 · Ann · c-1"))).toEqual([]);
    expect(found(block("2028-02-29 23:59", "Ann", "c-1"))).toEqual([]);
  });
  it("orders equal minutes by numeric id (E234)", () => {
    const at = (id: string) => block("2026-01-01 10:00", "Ann", id);
    expect(found(at("c-9") + at("c-10") + at("n-0000AB"))).toEqual([]);
    expect(rules(found(at("c-10") + at("c-9")))).toEqual(["comment-order"]);
  });
  it("wants its own title (E235)", () => {
    for (const title of ["# Comments on JNG-11", "# Comments on t-1", ""]) {
      const files = edit(withBody(block("2026-01-01 10:00", "Ann", "c-1")), PATH, "# Comments on T-1", title);
      expect(brief(check(files))).toEqual(["derived-mismatch T-1/comments.md"]);
    }
  });
  it("rejects text no comment owns", () => {
    const files = withBody(block("2026-01-01 10:00", "Ann", "c-1"));
    expect(rules(check(edit(files, PATH, "\n\n### ", "\n\nIntro.\n\n### ")))).toEqual(["derived-mismatch"]);
  });
});

describe("code fences", () => {
  const inner = heading("2026-01-01 10:00", "X", "c-1");
  it.each([["```", "```"], ["~~~", "~~~"], ["````", "```\n````"]])("keeps a heading inside %s as text (E244)", (open, close) => {
    const body = `${open}\n${inner}\n${close}`;
    const files = withBody(block("2026-01-01 10:00", "Ann", "c-1", body));
    expect(check(files)).toEqual([]);
    expect(text(regenerateAll(files), PATH)).toContain(`${body}\n`);
    expect(parseComments(text(files, PATH).split("---\n")[2]).comments).toHaveLength(1);
    expect(demoteHeadings(body)).toBe(body);
  });
  it("sees a fence whatever its info string holds", () => {
    for (const info of ["\u2028", "\u2029x", "\r"]) expect(demoteHeadings(`\`\`\`${info}\n# x\n\`\`\``)).toContain("\n# x\n");
  });
  it("reads a CRLF body as the file will hold it", () => {
    expect(demoteHeadings("```sh\r\n# in\r\n```\r\n## out\r\n")).toBe("```sh\n# in\n```\n#### out\n");
  });
  it("reads every theme of a line, whatever separator it holds", () => {
    expect(parseComments(`# t\n\n${heading("2026-01-01 10:00", "Ann", "c-1")}\nthemes: a\u2028b, c\n`).comments[0].themes).toEqual(["a\u2028b", "c"]);
  });
  it("demotes headings of level 1–3 outside fences only (E245)", () => {
    expect(demoteHeadings("# H1\n## H2\n### H3\n#### H4\n```\n## H2\n```\n#tag\n   ## x")).toBe("#### H1\n#### H2\n#### H3\n#### H4\n```\n## H2\n```\n#tag\n   #### x");
  });
  it("runs an unclosed fence to the end (E246)", () => {
    const files = withBody(`${block("2026-01-01 10:00", "Ann", "c-1", "```\nopen")}${heading("2026-01-02 10:00", "Y", "c-2")}\n`);
    expect(check(files)).toEqual([]);
    expect(text(files, PATH)).toContain("count: 1\n");
  });
});

it("ends a block at its last non-blank line (Comment block extent)", () => {
  const sources = folderSources("T-1", { comments: `${heading("2026-01-01 10:00", "Ann", "c-1")}\n\na\n\nb  \n\n\n\n${block("2026-01-02 10:00", "Bob", "c-2")}` });
  const out = regenerate(sources, cfg()).files["comments.md"] as string;
  expect(out).toContain(`c-1\n\na\n\nb  \n\n${heading("2026-01-02 10:00", "Bob", "c-2")}\n\nText.\n`);
  expect(out.endsWith("Text.\n")).toBe(true);
});
