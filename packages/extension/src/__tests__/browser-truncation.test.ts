/**
 * Truncation and temp-file contract (test-plan #BP2). See change: add-dashboard-browser-tool.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

let tmp: string;
beforeEach(() => {
  resetBrowserState();
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "bt-trunc-"));
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

const run = (stdout: string) => {
  const h = makeHarness((argv) => (argv.includes("snapshot") ? { stdout } : undefined), { tmpdir: () => tmp });
  return { h, p: h.run("snapshot") };
};
const tempFile = (text: string): string | undefined => text.match(/Full output saved to: ([^\]]+)\]/)?.[1];

describe("truncation", () => {
  it("output exactly at the line limit is untouched and writes no temp file", async () => {
    const { h, p } = run(Array.from({ length: DEFAULT_MAX_LINES }, (_, i) => `l${i}`).join("\n"));
    const r = await p;
    expect(h.text(r)).not.toContain("Output truncated");
    expect(fs.readdirSync(tmp)).toHaveLength(0);
  });

  it("limit+1 lines → truncated, full bytes and ticket redaction in a 0700/0600 temp file", async () => {
    const lines = Array.from({ length: DEFAULT_MAX_LINES + 1 }, (_, i) => `l${i}`);
    lines[3] = "see ticket=abc&x";
    const { h, p } = run(lines.join("\n"));
    const r = await p;
    const text = h.text(r);
    expect(text).toContain("Output truncated");
    const file = tempFile(text) as string;
    expect(file.startsWith(tmp)).toBe(true);
    expect(fs.statSync(path.dirname(file)).mode & 0o777).toBe(0o700);
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    const saved = fs.readFileSync(file, "utf8");
    expect(saved).toContain("ticket=***&x");
    expect(saved).not.toContain("ticket=abc");
    expect(saved.split("\n")).toHaveLength(DEFAULT_MAX_LINES + 1);
    await h.shutdown("quit");
    expect(fs.existsSync(file)).toBe(true);
  });

  it("a single 10 MB line and a 10 MB multibyte stream stay within limits and valid UTF-8", async () => {
    for (const big of ["a".repeat(10 * 1024 * 1024), "€".repeat(Math.ceil((10 * 1024 * 1024) / 3))]) {
      const { h, p } = run(big);
      const r = await p;
      const body = h.text(r).split("\n\n[Output truncated")[0] as string;
      expect(Buffer.byteLength(body)).toBeLessThanOrEqual(DEFAULT_MAX_BYTES);
      expect(body).not.toContain("\uFFFD");
      const file = tempFile(h.text(r)) as string;
      expect(fs.statSync(file).size).toBeGreaterThan(DEFAULT_MAX_BYTES);
    }
  });
});
