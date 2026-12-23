import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { compareIds, compareKeys, compareStrings, sanitizeFileName, slug, stateRank } from "../index.js";
import { config, type Json, random, template } from "./helpers/fixture.js";

describe("comparison", () => {
  it("orders keys (E272)", () => {
    expect(["JNG-10", "JNG-9", "ABC-100"].sort(compareKeys)).toEqual(["ABC-100", "JNG-9", "JNG-10"]);
    expect(["ABC-1", "AB-1"].sort(compareKeys)).toEqual(["AB-1", "ABC-1"]);
    expect(compareKeys("JNG-99999999999999", "JNG-999999999999999")).toBeLessThan(0);
  });
  it("orders ids (E273)", () => {
    expect(["n-0000AB", "c-100000", "c-999999999999999", "c-99999"].sort(compareIds)).toEqual(["c-99999", "c-100000", "c-999999999999999", "n-0000AB"]);
    expect(["58123", "a-7K2M9P", "9"].sort(compareIds)).toEqual(["9", "58123", "a-7K2M9P"]);
  });
  it("orders strings by code unit, NFC first (E274)", () => {
    expect(["b", "B", "ä", "a"].sort(compareStrings)).toEqual(["B", "a", "b", "ä"]);
    expect(compareStrings("😀", "\uFF61")).toBeLessThan(0);
    expect(compareStrings("e\u0301", "é")).toBe(0);
  });
  it("is a total order for all three (E275)", () => {
    const next = random(11);
    const alphabet = ["a", "B", "0", "9", "10", "-", "c-", "JNG-", "é", "e\u0301", "\u0301", "\ud83d", "😀", "\uFF61", "007"];
    const any = () => Array.from({ length: Math.floor(next() * 4) }, () => alphabet[Math.floor(next() * alphabet.length)]).join("");
    for (const compare of [compareStrings, compareKeys, compareIds]) {
      for (let i = 0; i < 10_000; i++) {
        const [a, b, c] = [any(), any(), any()].sort(compare);
        if (Math.sign(compare(a, b)) !== -Math.sign(compare(b, a)) + 0 || compare(a, a) !== 0) expect.fail(JSON.stringify([a, b]));
        if (compare(a, b) > 0 || compare(b, c) > 0 || compare(a, c) > 0) expect.fail(JSON.stringify([a, b, c]));
      }
    }
  });
});

describe("names", () => {
  it.each([["Model Editor", "model-editor"], ["Café Crème", "cafe-creme"], ["--ESM--", "esm"], ["🚀", ""], ["ﬁle", "file"], ["ＥＳＭ", "esm"], ["Ærø", "r"], ["straße", "stra-e"], ["ISTANBUL", "istanbul"], ["a  --  b", "a-b"]])(
    "slugs %s (E276, E277)",
    (from, to) => expect(slug(from)).toBe(to),
  );

  const name = (stem: number, extension: string) => `${"x".repeat(stem)}${extension}`;
  it.each<[string, string]>([
    ["my file (1).png", "my_file__1_.png"],
    [name(146, ".png"), name(96, ".png")],
    [".gitignore", ".gitignore"], ["..", "_"], [".", "_"], ["", "_"], ["...", "..."], ["a.", "a."],
    [name(116, ".png"), name(96, ".png")],
    [name(96, ".png"), name(96, ".png")],
    [name(97, ".png"), name(96, ".png")],
    [name(90, `.${"y".repeat(30)}`), `${name(90, ".")}${"y".repeat(9)}`],
    [name(93, `.${"y".repeat(16)}`), name(83, `.${"y".repeat(16)}`)],
    [name(92, `.${"y".repeat(17)}`), `${name(92, ".")}${"y".repeat(7)}`],
    ["é.png", "_.png"], ["😀.png", "_.png"], ["e\u0301.png", "_.png"],
    ["CON.txt", "CON.txt"], ["aux", "aux"], ["name.", "name."], ["name ", "name_"],
  ])("sanitizes %j (E278–E282)", (from, to) => {
    expect(sanitizeFileName(from)).toBe(to);
    expect(sanitizeFileName(from).length).toBeLessThanOrEqual(100);
  });
});

describe("state order", () => {
  const tpl = parse(template("config.yaml"));
  const backward = (cfg: Json, from: string, to: string) => (stateRank(cfg, to) as number) < (stateRank(cfg, from) as number);
  it("ranks the template states (E318)", () => {
    const before = structuredClone(tpl);
    for (let i = 0; i < 2; i++) expect(tpl.workflow.states.map((s: string) => stateRank(tpl, s))).toEqual([0, 1, 2, 3, 4, 4, 4]);
    expect(tpl).toEqual(before);
    for (const [from, to] of [["in-review", "in-progress"], ["done", "todo"], ["todo", "backlog"], ["not-planned", "in-progress"]]) expect(backward(tpl, from, to)).toBe(true);
    for (const [from, to] of [["done", "not-planned"], ["not-planned", "duplicate"], ["duplicate", "done"], ["backlog", "duplicate"]]) expect(backward(tpl, from, to)).toBe(false);
    const mixed = { workflow: { states: ["a", "d1", "b", "d2"], category: { a: "todo", d1: "done", b: "todo", d2: "done" } } };
    expect(["a", "d1", "b", "d2"].map((s) => stateRank(mixed, s))).toEqual([0, 1, 2, 1]);
    expect(backward(mixed, "b", "d2")).toBe(true);
  });
  it("maps former names and counts retired states (E355)", () => {
    const cfg = config((c) => {
      c.workflow.states = ["backlog", "todo", { name: "blocked", retired: true }, "in-progress", { name: "in-review", formerly: ["review"] }, "done"];
      c.workflow.category.blocked = "in-progress";
    });
    expect([stateRank(cfg, "review"), stateRank(cfg, "in-review"), stateRank(cfg, "in-progress"), stateRank(cfg, "nope")]).toEqual([4, 4, 3, undefined]);
  });
});

it("knows every character that NFKD turns into nothing but marks", () => {
  const found: string[] = [];
  for (let code = 0; code < 0x110000; code++) {
    const char = String.fromCodePoint(code);
    if (!/^\p{M}/u.test(char) && /^\p{M}+$/u.test(char.normalize("NFKD"))) found.push(code.toString(16));
  }
  expect(found).toEqual(["ff9e", "ff9f"]);
});
