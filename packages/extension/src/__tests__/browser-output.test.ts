/**
 * Inline-image output contract (test-plan #BE10). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const BYTES = Buffer.from("fake-image-bytes");
function harness(stdout: string, files: Record<string, Buffer> = {}) {
  const readFileSync = vi.fn((p: string) => {
    if (!(p in files)) throw new Error(`ENOENT: ${p}`);
    return files[p];
  });
  return makeHarness((argv) => (argv.includes("screenshot") ? { stdout } : undefined), {
    fs: { existsSync: vi.fn(), readFileSync, unlinkSync: vi.fn(), mkdtempSync: vi.fn(), writeFileSync: vi.fn(), chmodSync: vi.fn() } as never,
  });
}

describe("screenshot", () => {
  for (const [file, mime] of [["/x/y.png", "image/png"], ["/x/y.jpg", "image/jpeg"], ["/x/y.jpeg", "image/jpeg"], ["/x/y.webp", "image/webp"], ["/x/y.PNG", "image/png"], ["/dir with space/y.png", "image/png"]] as const) {
    it(`${file} → ${mime}`, async () => {
      const h = harness(`✓ Screenshot saved to ${file}`, { [file]: BYTES });
      const r = await h.run("screenshot");
      const img = r.content.find((c) => c.type === "image");
      expect(img?.mimeType).toBe(mime);
      expect(Buffer.from(img?.data as string, "base64").equals(BYTES)).toBe(true);
      expect(h.text(r)).toContain(`saved to ${file}`);
      expect(r.details.screenshotPath).toBe(file);
    });
  }

  it("no `saved to` line or a missing file → text only, no throw, not an error", async () => {
    for (const [out, files] of [["done", {}], ["✓ Screenshot saved to /gone.png", {}]] as const) {
      const h = harness(out, files as Record<string, Buffer>);
      const r = await h.run("screenshot");
      expect(r.isError).toBeFalsy();
      expect(r.content.every((c) => c.type === "text")).toBe(true);
    }
  });

  it("does not override the screenshot dir", async () => {
    const h = harness("✓ Screenshot saved to /x/y.png", { "/x/y.png": BYTES });
    await h.run("screenshot");
    expect(h.calls.flat().some((a) => /screenshot-dir|--dir|--output/.test(a))).toBe(false);
  });
});
