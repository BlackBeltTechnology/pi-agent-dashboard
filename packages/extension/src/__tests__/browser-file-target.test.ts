/**
 * Missing file:// target guard (test-plan #BE6). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { makeHarness, resetBrowserState, STATE_KEY } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

function harness(existing: string[]) {
  const existsSync = vi.fn((p: string) => existing.includes(p));
  const h = makeHarness(undefined, { fs: { existsSync, readFileSync: vi.fn(), unlinkSync: vi.fn(), mkdtempSync: vi.fn(), writeFileSync: vi.fn(), chmodSync: vi.fn() } as never });
  return { h, existsSync };
}
const cliCalls = (h: ReturnType<typeof makeHarness>) => h.calls.filter((c) => c[0] !== "--version");

describe("file:// guard", () => {
  for (const cmd of ["open file:///tmp/gone/index.html", "goto file:///tmp/gone/index.html", "navigate file:///tmp/gone/index.html", "tab new file:///tmp/gone/index.html", "--session s open file:///tmp/gone/index.html", "open --headed file:///tmp/gone/index.html"]) {
    it(`blocks absent target: ${cmd}`, async () => {
      const { h } = harness([]);
      const r = await h.run(cmd);
      expect(r.isError).toBe(true);
      expect(h.text(r)).toContain("serve_mockup");
      expect(h.calls).toEqual([]);
    });
  }

  it("lets existing targets through (percent-decoded and file://localhost/)", async () => {
    const { h } = harness(["/tmp/a b/index.html", "/tmp/x.html"]);
    expect((await h.run("open file:///tmp/a%20b/index.html")).isError).toBeFalsy();
    expect((await h.run("open file://localhost/tmp/x.html")).isError).toBeFalsy();
    expect(cliCalls(h)).toHaveLength(2);
  });

  it("treats malformed percent-encoding as missing without throwing", async () => {
    const { h } = harness([]);
    for (const cmd of ["open file:///tmp/%zz/index.html", "open file:///tmp/a%2/index.html"]) {
      const r = await h.run(cmd);
      expect(r.isError).toBe(true);
      expect(h.text(r)).toContain("serve_mockup");
    }
    expect(h.calls).toEqual([]);
  });

  it("never checks eval payloads, other verbs or https URLs", async () => {
    const { h, existsSync } = harness([]);
    await h.run(`eval "fetch('file:///x')"`);
    await h.run("tab list");
    await h.run("open https://x/?u=file:///x");
    expect(existsSync).not.toHaveBeenCalled();
    expect(cliCalls(h)).toHaveLength(3);
  });

  it("is skipped for a relay-attached session", async () => {
    const { h, existsSync } = harness([]);
    await h.run("connect ws://h/ws/browser-cdp/g?ticket=t");
    const r = await h.run("open file:///tmp/gone/index.html");
    expect(r.isError).toBeFalsy();
    expect(existsSync).not.toHaveBeenCalled();
    void STATE_KEY;
  });
});
