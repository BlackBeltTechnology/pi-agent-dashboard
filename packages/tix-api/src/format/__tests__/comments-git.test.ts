import { expect, it } from "vitest";
import { checkTree } from "../index.js";
import { adapter, brief, check, config, type Files, ref, rules, text, tree } from "./helpers/fixture.js";
import { checkLanding, mergeBranches } from "./helpers/git.js";

const PATH = "tickets/JNG-10/comments.md";
const cfg = () => config((c) => (c.people = { "Jane Doe": [], Ann: [], Anna: [] }));
const block = (minute: string, id: string, body = "ok", author = "Ann") => `### ${minute} · ${author} · ${id}\n\n${body}\n\n`;
const withComments = (...blocks: string[]): Files => tree({ config: cfg(), tickets: { "JNG-10": { comments: blocks.join("") } } });
const [C1, C2] = [block("2026-01-01 10:00", "c-1"), block("2026-01-02 10:00", "c-2")];

it("reports an edited comment (E237)", () => {
  const found = checkLanding(withComments(C1), withComments(C1.replace("ok", "ok!")));
  expect(brief(found)).toEqual(["comment-changed JNG-10/comments.md"]);
  expect(found[0].message).toContain("c-1");
});

it("tells removed, appended, changed and reordered comments apart (E238)", () => {
  const base = withComments(C1, C2);
  const against = (head: Files) => checkLanding(base, head).map((d) => `${d.rule} ${/c-\d/.exec(d.message)?.[0]}`);
  expect(against(withComments(C1))).toEqual(["comment-changed c-2"]);
  expect(against(withComments(C1, C2, block("2026-01-03 10:00", "c-3")))).toEqual([]);
  expect(against(withComments(C1.replace("Ann", "Anna"), C2))).toEqual(["comment-changed c-1"]);
  expect(against(withComments(C1.replace("c-1\n", "c-1\nthemes: decision\n"), C2))).toEqual(["comment-changed c-1"]);
  const swapped = new Map(base);
  const [, fm] = text(base, PATH).split("---\n");
  swapped.set(PATH, `---\n${fm}---\n# Comments on JNG-10\n\n${C2}${C1.trimEnd()}\n`);
  expect(against(swapped)).toEqual(["comment-order c-1"]);
  const gone = new Map(base);
  gone.delete(PATH);
  expect(rules(checkLanding(base, gone)).filter((r) => r === "comment-changed")).toHaveLength(2);
});

it("ignores CRLF and nothing else (E239)", () => {
  const base = withComments(block("2026-01-01 10:00", "c-1", "é ok"));
  const head = (change: (s: string) => string) => new Map(base).set(PATH, change(text(base, PATH)));
  expect(checkLanding(base, head((s) => s.replaceAll("\n", "\r\n")))).toEqual([]);
  expect(rules(checkLanding(base, head((s) => s.replace("ok\n", "ok \n"))))).toEqual(["comment-changed"]);
  expect(rules(checkLanding(base, head((s) => s.replace("é", "e\u0301"))))).toEqual(["comment-changed"]);
});

it("accepts comments merged from two branches, in the right order (E240)", () => {
  const late = block("2026-01-03 10:00", "c-2");
  const early = block("2026-01-02 10:00", "n-7K2M9P");
  const { conflicts, tip } = mergeBranches(withComments(C1), withComments(C1, late), withComments(C1, early));
  expect(conflicts).toContain(PATH);
  const producer = withComments(C1, late, early);
  const [, fm] = text(producer, PATH).split("---\n");
  producer.set(PATH, `---\n${fm}---\n# Comments on JNG-10\n\n${C1}${late}${early.trimEnd()}\n`);
  const found = checkTree(adapter(producer), [...producer.keys()], { base: tip });
  expect(found).toMatchObject([{ rule: "comment-order" }]);
  expect(found[0].message).toContain("n-7K2M9P");
  expect(check(withComments(C1, late, early), { base: ref(withComments(C1)) })).toEqual([]);
});
