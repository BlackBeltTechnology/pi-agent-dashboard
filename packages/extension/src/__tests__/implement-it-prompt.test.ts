import { existsSync, mkdtempSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { newPromptFile, readPrompt } from "../../.pi/skills/pi-dashboard/scripts/implement-it/prompt.js";

const tmp = (content: string): string => {
  const f = join(mkdtempSync(join(tmpdir(), "implement-it-prompt-")), "p.txt");
  writeFileSync(f, content);
  return f;
};

describe("readPrompt — verbatim (test-plan E6)", () => {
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

describe("newPromptFile — one private file per dispatch (test-plan E8)", () => {
  it("gives concurrent dispatches of the same change distinct, owner-only files", () => {
    const dir = mkdtempSync(join(tmpdir(), "implement-it-pdir-"));
    const a = newPromptFile(dir, "c");
    const b = newPromptFile(dir, "c");
    expect(a).not.toBe(b);
    expect(statSync(a).mode & 0o777).toBe(0o600);
    expect(statSync(b).mode & 0o777).toBe(0o600);
    writeFileSync(a, "prompt A");
    writeFileSync(b, "prompt B");
    expect(readPrompt(a, { delete: true })).toBe("prompt A");
    expect(readPrompt(b, { delete: true })).toBe("prompt B");
  });
});
