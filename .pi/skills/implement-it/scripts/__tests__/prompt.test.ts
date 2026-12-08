import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readPrompt } from "../prompt.ts";

const tmp = (content: string): string => {
  const f = join(mkdtempSync(join(tmpdir(), "implement-it-prompt-")), "p.txt");
  writeFileSync(f, content);
  return f;
};

describe("readPrompt — verbatim", () => {
  it.each([
    ["no trailing newline", "/ship-it\nHints: keep it small"],
    ["a line equal to a heredoc delimiter", "line1\nPROMPT\nEOF\nlast"],
    ["trailing newlines and quotes", `say "hi" $HOME \`x\`\n\n`],
  ])("returns exactly the input with %s", (_label, content) => {
    expect(readPrompt(tmp(content))).toBe(content);
  });
  it("deletes the file after reading when asked", () => {
    const f = tmp("x");
    expect(readPrompt(f, { delete: true })).toBe("x");
    expect(existsSync(f)).toBe(false);
  });
});
