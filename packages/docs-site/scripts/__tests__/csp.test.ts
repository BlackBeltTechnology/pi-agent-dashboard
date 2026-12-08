import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
// @ts-expect-error — plain ESM script without type declarations
import { checkLocalRefs, injectCsp, processDist, scriptHash, verifyCss, verifyPage } from "../csp.mjs";

const KNOWN = "console.log('known');";
const allowlist = { [scriptHash(KNOWN)]: "test fixture" };
const page = (head: string, body = ""): string =>
  `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}</body></html>`;
const run = (html: string) => {
  const { html: out, errors } = injectCsp(html, allowlist, "p.html");
  return [...errors, ...verifyPage(out, "p.html")];
};

describe("docs CSP (E13)", () => {
  it("(a) a new inline script not in the allowlist fails naming page + hash", () => {
    const body = "alert(1)";
    const errs = run(page(`<script>${KNOWN}</script><script>${body}</script>`));
    expect(errs.join("\n")).toContain(`p.html: inline script ${scriptHash(body)} not in csp-inline-allowlist.json`);
  });

  it("an inline script closed by a whitespace/attribute end tag is still hashed and checked", () => {
    for (const end of ["</script >", "</script\n>", "</SCRIPT foo>"]) {
      const errs = run(page(`<script>alert(1)${end}`));
      expect(errs.join("\n"), end).toContain(`not in csp-inline-allowlist.json`);
    }
  });

  it("(b) a third-party image fails naming the URL", () => {
    const errs = run(page("", '<img src="https://evil.example/x.png" alt="">'));
    expect(errs.join("\n")).toMatch(/p\.html <img>: third-party resource https:\/\/evil\.example\/x\.png/);
  });

  it("(c) a third-party url() in a built CSS file fails naming file + URL", () => {
    const errs = verifyCss("@font-face{src:url(https://evil.example/f.woff)}", "_astro/common.css");
    expect(errs.join("\n")).toMatch(/_astro\/common\.css css: third-party resource https:\/\/evil\.example\/f\.woff/);
  });

  it("(d) a third-party anchor and (e) a Google Fonts stylesheet pass", () => {
    const html = page(
      `<script>${KNOWN}</script><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=X"><link rel="canonical" href="https://pi-dashboard.dev/docs/">`,
      '<a href="https://github.com/blackbelt-technology/pi-agent-dashboard">repo</a>',
    );
    expect(run(html)).toEqual([]);
  });

  it("injects the meta as the first child of <head> with exactly the page's hashes", () => {
    const { html } = injectCsp(page(`<script>${KNOWN}</script>`), allowlist, "p.html");
    expect(html).toMatch(/<head><meta http-equiv="Content-Security-Policy" content="[^"]*'sha256-/);
    expect(html).toContain(`'${scriptHash(KNOWN)}'`);
  });
});

describe("docs local references (E15)", () => {
  it("fails naming page + ref when a /docs/ reference does not resolve", () => {
    const dist = mkdtempSync(join(tmpdir(), "docs-dist-"));
    mkdirSync(join(dist, "tools"), { recursive: true });
    writeFileSync(join(dist, "tools", "index.html"), "x");
    const html = page("", '<img src="/docs/missing.png" alt=""><a href="/docs/tools/">ok</a><a href="/app/">apex</a>');
    const errs = checkLocalRefs(html, "index.html", dist);
    expect(errs).toEqual(["index.html: local reference /docs/missing.png does not resolve in dist/"]);
  });

  it("decodes before the containment check: an encoded traversal never 'resolves' outside dist/", () => {
    const root = mkdtempSync(join(tmpdir(), "docs-root-"));
    const dist = join(root, "dist");
    mkdirSync(dist, { recursive: true });
    writeFileSync(join(root, "secret.txt"), "outside");
    const html = page("", '<img src="/docs/%2e%2e/secret.txt" alt=""><img src="/docs/..%2fsecret.txt" alt="">');
    const errs = checkLocalRefs(html, "index.html", dist);
    expect(errs).toEqual([
      "index.html: local reference /docs/%2e%2e/secret.txt escapes dist/",
      "index.html: local reference /docs/..%2fsecret.txt escapes dist/",
    ]);
  });
});

describe("docs csp vs frames (E32)", () => {
  const FRAME_NO_HEAD = '<html><body inert>no head here</body></html>';
  const FONT_CSS = "@font-face{font-family:K;src:url(data:font/woff2;base64,AAAA)}";
  const distWith = (iframeSrc: string): string => {
    const dist = mkdtempSync(join(tmpdir(), "docs-dist-frames-"));
    mkdirSync(join(dist, "frames", "css"), { recursive: true });
    writeFileSync(join(dist, "frames", "x.html"), FRAME_NO_HEAD);
    writeFileSync(join(dist, "frames", "css", "k.css"), FONT_CSS);
    writeFileSync(join(dist, "index.html"), page("", `<iframe src="${iframeSrc}" sandbox="allow-same-origin" tabindex="-1" title="t"></iframe>`));
    return dist;
  };

  it("passes with a head-less frame html and a data: font frame css, and leaves them unparsed", () => {
    const dist = distWith("/docs/frames/x.html");
    const { errors } = processDist(dist, allowlist);
    expect(errors).toEqual([]);
    expect(readFileSync(join(dist, "frames", "x.html"), "utf8")).toBe(FRAME_NO_HEAD); // no CSP meta injected
  });

  it("an iframe ref to a missing frame fails naming it", () => {
    const { errors } = processDist(distWith("/docs/frames/y.html"), allowlist);
    expect(errors).toEqual(["index.html: local reference /docs/frames/y.html does not resolve in dist/"]);
  });

  it("does not parse frames-directory pointer text either", () => {
    const dist = distWith("/docs/frames/x.html");
    writeFileSync(join(dist, "frames", "z.html"), "version https://git-lfs.github.com/spec/v1\noid sha256:00\nsize 1\n");
    expect(processDist(dist, allowlist).errors).toEqual([]);
  });
});
