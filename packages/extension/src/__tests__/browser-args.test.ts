/**
 * Quote-aware splitter table (test-plan #BE4). See change: add-dashboard-browser-tool.
 */
import { describe, expect, it } from "vitest";
import { splitCommand, UnterminatedQuoteError } from "../browser-args.js";

const rows: Array<[string, string, string[]]> = [
  ["plain words", "open https://example.com", ["open", "https://example.com"]],
  ["double-quoted eval", 'eval "document.title"', ["eval", "document.title"]],
  ["two-word text", 'find text "Two words" click', ["find", "text", "Two words", "click"]],
  ["quoted locator", 'click "text=Bejelentkezés"', ["click", "text=Bejelentkezés"]],
  ["single quotes literal", "eval 'a \"b\" c'", ["eval", 'a "b" c']],
  ["escaped quote in dq", 'eval "say \\"hi\\""', ["eval", 'say "hi"']],
  ["escaped backslash in dq", 'fill @e1 "a\\\\b"', ["fill", "@e1", "a\\b"]],
  ["bare backslash literal", "screenshot C:\\tmp\\a.png", ["screenshot", "C:\\tmp\\a.png"]],
  ["regex backslash in dq literal", 'eval "/\\d+/.test(x)"', ["eval", "/\\d+/.test(x)"]],
  ["adjacent quoted segments join", 'a"b c"d', ["ab cd"]],
  ["empty argument", 'fill @e1 ""', ["fill", "@e1", ""]],
  ["semicolon stays literal", "; rm -rf x", [";", "rm", "-rf", "x"]],
  ["command substitution literal", "$(touch /tmp/pwn)", ["$(touch", "/tmp/pwn)"]],
  ["pipe/glob literal", "eval a|b *", ["eval", "a|b", "*"]],
  ["unicode untouched", "fill @e1 héllo→世界", ["fill", "@e1", "héllo→世界"]],
  ["extra whitespace", "  open   x  ", ["open", "x"]],
  ["empty input", "", []],
];

describe("splitCommand", () => {
  for (const [name, input, expected] of rows) {
    it(name, () => {
      expect(splitCommand(input)).toEqual(expected);
    });
  }

  it("unterminated double quote throws with the offset", () => {
    try {
      splitCommand('eval "x');
      throw new Error("should have thrown");
    } catch (e) {
      expect(e).toBeInstanceOf(UnterminatedQuoteError);
      expect((e as UnterminatedQuoteError).offset).toBe(5);
    }
  });

  it("unterminated single quote throws", () => {
    expect(() => splitCommand("eval 'x")).toThrow(UnterminatedQuoteError);
  });
});
