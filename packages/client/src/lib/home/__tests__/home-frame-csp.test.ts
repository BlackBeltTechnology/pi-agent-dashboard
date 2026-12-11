/**
 * The meta CSP prepended to a home page's `srcdoc` (the frame has an opaque origin but inherits the
 * dashboard CSP only, whose `connect-src` allows `wss:` hosts): no network, blob:/data: media only.
 * See change: add-welcome-tutorial (home-frame-bridge spec, audit item 1a).
 */
import { describe, expect, it } from "vitest";
import { HOME_FRAME_CSP, withHomeFrameCsp } from "../home-frame-csp.js";

const META = `<meta http-equiv="Content-Security-Policy" content="${HOME_FRAME_CSP}">`;

describe("HOME_FRAME_CSP", () => {
  it("denies the network and everything not listed", () => {
    expect(HOME_FRAME_CSP).toContain("default-src 'none'");
    expect(HOME_FRAME_CSP).toContain("connect-src 'none'");
    expect(HOME_FRAME_CSP).toContain("form-action 'none'");
    expect(HOME_FRAME_CSP).toContain("script-src 'unsafe-inline' blob:");
    expect(HOME_FRAME_CSP).toContain("img-src data: blob:");
    expect(HOME_FRAME_CSP).not.toMatch(/https?:|wss?:|\*/);
  });
});

describe("withHomeFrameCsp", () => {
  it("puts the meta before everything in a full document, keeping the page's own head and doctype", () => {
    const page = "<!doctype html><html lang=en><head><title>t</title></head><body>x</body></html>";
    const out = withHomeFrameCsp(page);
    expect(out.startsWith(`<!doctype html>${META}`)).toBe(true);
    expect(out.endsWith(page)).toBe(true);
  });

  it("works for a fragment with no head, html or doctype", () => {
    const out = withHomeFrameCsp("<h1>hi</h1>");
    expect(out.indexOf(META)).toBe(out.indexOf("<meta"));
    expect(out.indexOf(META)).toBeLessThan(out.indexOf("<h1>"));
  });

  it("is not defeated by a fake <head> inside an earlier comment / script", () => {
    const page = "<!-- <head> --><script>/* <head> */</script><body></body>";
    const out = withHomeFrameCsp(page);
    expect(out.indexOf(META)).toBeLessThan(out.indexOf("<!--"));
  });

  it("does not touch the page text otherwise", () => {
    const page = "<!doctype html><script>const a = '<head>';</script>";
    expect(withHomeFrameCsp(page).slice(`<!doctype html>${META}`.length)).toBe(page);
  });
});
