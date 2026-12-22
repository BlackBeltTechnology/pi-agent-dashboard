import { describe, expect, it } from "vitest";
import { matchThemes } from "../index.js";
import { brief, check, config, tree } from "./helpers/fixture.js";

const matches = (pattern: string, text: string) => matchThemes(text, [{ theme: "t", pattern }]).length === 1;
const themed = (themes: string, defined: string[]) =>
  check(tree({ config: config((c) => (c.comment_themes = defined.map((theme) => ({ theme, pattern: "x" })))), tickets: { "T-1": { comments: `### 2026-11-05 10:00 · Jane Doe · c-1\nthemes: ${themes}\n\nx\n` } } }));

describe("matching", () => {
  it.each([["Decision: keep JNG", true], ["undecided", false], ["decided_x", false], ["decided2", false], ["(decided)", true], ["DECIDED.", true], ["decided", true], ["it was decided", true], ["décision", false], ["undecided, then decided", true], ["😀decided😀", true]])(
    "matches whole words in %j: %s (E212)",
    (text, expected) => expect(matches("decided|decision", text)).toBe(expected),
  );
  it("folds NFC and lower case only (E213)", () => {
    expect(matches("caf\u00e9", "CAFE\u0301 menu")).toBe(true);
    expect(matches("straße", "STRASSE")).toBe(false);
  });
  it("never reads a pattern as a regular expression (E214)", () => {
    expect(matches("(a+)+$", "x (a+)+$ y")).toBe(true);
    expect(matches("(a+)+$", "aaaa")).toBe(false);
    expect(matches(".*", "abc")).toBe(false);
  });
  it("reads the first 65 536 code units (E216)", () => {
    const at = (start: number, after = " ") => `${" ".repeat(start)}decision${after}`;
    expect(matches("decision", at(65_536 - 8))).toBe(true);
    expect(matches("decision", at(65_536 - 8, "s"))).toBe(false);
    expect(matches("decision", at(65_533))).toBe(false);
    expect(matches("decision", at(70_000))).toBe(false);
  });
  it("returns the names of all matching themes and tolerates a broken config", () => {
    const themes = [{ theme: "a", pattern: "one | two" }, { theme: "b", pattern: "two" }, { theme: "c", pattern: "||" }];
    expect(matchThemes("two", themes)).toEqual(["a", "b"]);
    for (const junk of [undefined, null, "x", [null, { theme: 1 }]]) expect(matchThemes("two", junk)).toEqual([]);
  });
});

it("bounds a pattern (E215)", () => {
  const run = (pattern: string) => brief(check(tree({ config: config((c) => (c.comment_themes = [{ theme: "t", pattern }])), tickets: {} })));
  const phrases = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`).join("|");
  for (const good of [phrases(32), "a".repeat(200), "é".repeat(200), "😀".repeat(200), "a | b"]) expect(run(good)).toEqual([]);
  for (const bad of [phrases(33), "a".repeat(201), "é".repeat(201), "a||b", "a|", "|a", ""]) expect(run(bad), bad.slice(0, 9)).toEqual(["theme-pattern config.yaml"]);
});

it("warns about an unconfigured theme, compared after NFC and lower case (E241, E242)", () => {
  const found = themed("decision, legacy", ["decision"]);
  expect(found).toMatchObject([{ rule: "theme-unconfigured", severity: "warning" }]);
  expect(found[0].message).toContain("legacy");
  for (const theme of ["D\u00c9CISION", "De\u0301cision"]) expect(themed(theme, ["d\u00e9cision"])).toEqual([]);
  const wide = themed("\uFF24ecision", ["d\u00e9cision"]);
  expect(wide).toMatchObject([{ severity: "warning" }]);
  expect(wide[0].message).toContain("\uFF24ecision");
});
