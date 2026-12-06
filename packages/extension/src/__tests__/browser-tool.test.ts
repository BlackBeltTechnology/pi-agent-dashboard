/**
 * Tool core: argv shape, quoting, render parity. See change: add-dashboard-browser-tool
 * (tasks 2.1, 2.2, 5.1).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { makeHarness, OWN, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);
const theme = { fg: (_c: string, t: string) => t, bold: (t: string) => t };
const textOf = (node: unknown): string => (node as { text?: string }).text ?? "";

describe("argv shape", () => {
  it("--session first, no shell, one argument per quoted word", async () => {
    const h = makeHarness((argv) => (argv.includes("eval") ? { stdout: "Page Title" } : undefined));
    const r = await h.run('eval "document.title"');
    expect(h.calls.at(-1)).toEqual(["--session", OWN, "eval", "document.title"]);
    // task 5.1: the quoted expression runs, the source is not echoed
    expect(h.text(r)).toContain("Page Title");
    await h.run('find text "Two words" click');
    expect(h.calls.at(-1)).toEqual(["--session", OWN, "find", "text", "Two words", "click"]);
    await h.run('click "text=Bejelentkezés"');
    expect(h.calls.at(-1)?.at(-1)).toBe("text=Bejelentkezés");
  });

  it("unterminated quote → error with offset, 0 exec", async () => {
    const h = makeHarness();
    const r = await h.run('eval "x');
    expect(r.isError).toBe(true);
    expect(h.text(r)).toContain("offset 5");
    expect(h.calls).toEqual([]);
  });

  it("a failing command returns isError with stderr text", async () => {
    const h = makeHarness((argv) => (argv.includes("click") ? { code: 1, stderr: "Element not found" } : undefined));
    const r = await h.run("click @e9");
    expect(r.isError).toBe(true);
    expect(h.text(r)).toContain("Element not found");
  });
});

describe("render parity", () => {
  it("renderCall shows the command; renderResult collapses to the first line, counts snapshot refs", async () => {
    const h = makeHarness();
    const tool = h.tool as NonNullable<typeof h.tool>;
    expect(textOf(tool.renderCall({ command: "open https://x" }, theme))).toContain("open https://x");
    const multi = { content: [{ type: "text", text: "line1\nline2" }], details: { action: "get" } };
    expect(textOf(tool.renderResult(multi, { expanded: false, isPartial: false }, theme))).toBe("line1…");
    const snap = { content: [{ type: "text", text: "- a [@e1]\n- b [@e2]" }], details: { action: "snapshot" } };
    expect(textOf(tool.renderResult(snap, { expanded: false, isPartial: false }, theme))).toContain("2 interactive elements");
    expect(textOf(tool.renderResult({}, { expanded: false, isPartial: true }, theme))).toContain("Running");
  });
});
