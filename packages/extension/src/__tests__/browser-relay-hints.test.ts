/**
 * Relay hints (test-plan #BX4). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const fail = (stderr: string) => (argv: string[]) => (argv[0] === "--version" ? undefined : { code: 1, stderr });

describe("relay hints", () => {
  it("403 on a relay connect → single-use, 60 s, browser_connect", async () => {
    const h = makeHarness(fail("WebSocket error: Unexpected server response: 403"));
    const r = await h.run("connect ws://h/ws/browser-cdp/g?ticket=t");
    const t = h.text(r);
    expect(t).toContain("single-use");
    expect(t).toContain("60");
    expect(t).toContain("browser_connect");
  });

  it("other 403s carry no relay hint", async () => {
    const a = makeHarness(fail("HTTP 403"));
    expect(a.text(await a.run("open https://x"))).not.toContain("single-use");
    const b = makeHarness(fail("HTTP 403"));
    expect(b.text(await b.run("connect ws://h/other"))).not.toContain("single-use");
  });

  for (const method of ["Network.getCookies", "Storage.getCookies", "Network.getAllCookies"]) {
    it(`${method} denial → blocked by design, do not retry with another browser`, async () => {
      const h = makeHarness(fail(`Denied by dashboard relay policy: ${method}`));
      const t = h.text(await h.run("cookies get"));
      expect(t).toContain(method);
      expect(t).toContain("blocked by design");
      expect(t).toMatch(/do not retry with another browser/);
    });
  }

  it("Browser.setDownloadBehavior success has no denial hint", async () => {
    const h = makeHarness((argv) => (argv[0] === "--version" ? undefined : { code: 0, stdout: "ok Browser.setDownloadBehavior" }));
    const t = h.text(await h.run("eval 1"));
    expect(t).not.toContain("blocked by design");
  });
});
