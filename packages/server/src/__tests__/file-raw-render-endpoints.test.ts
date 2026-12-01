/**
 * Tests for `/api/file/raw` (binary-safe streaming) and `/api/file/render`
 * (server-side AsciiDoc rendering). See change: render-file-previews.
 */


import { execFile } from "node:child_process";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import Fastify, { type FastifyInstance } from "fastify";
import iconv from "iconv-lite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "../../vendor/xlsx/xlsx.mjs";
import { buildCsp, buildStrictCsp, type CspMode, registerCsp } from "../auth/csp.js";
import { clearEmlCache, sanitizeBody } from "../lib/eml.js";
import { extToContentType } from "../lib/mime-types.js";
import type { DocxPdfEngine, OfficeCaps } from "../lib/office-preview.js";
import * as officePreviewModule from "../lib/office-preview.js";
import { OFFICE_CAPS } from "../lib/office-preview.js";
import { isScriptableMediaType, registerFileRoutes } from "../routes/file-routes.js";

/** `app.inject` reaches the page as `Host: localhost:80`: the dashboard CSP frames `http://*.localhost` there (D6). */
const PREVIEW_FRAMES = ["http://*.localhost"];

// Fault injection for the shared DOMPurify loader (change:
// sanitize-untrusted-rendered-content). Defaults to the REAL loader.
const purifyFault = vi.hoisted(() => ({
  mode: null as null | "throw" | "unsupported" | "sanitize-throws",
}));
vi.mock("../lib/purify.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/purify.js")>();
  return {
    ...actual,
    loadPurify: async () => {
      if (purifyFault.mode === "throw") throw new Error("purify boom");
      const real = await actual.loadPurify();
      if (purifyFault.mode === "unsupported") return { ...real, isSupported: false, sanitize: (x: string) => x } as typeof real;
      if (purifyFault.mode === "sanitize-throws") {
        return {
          ...real,
          addHook: real.addHook.bind(real),
          removeHook: real.removeHook.bind(real),
          sanitize: () => {
            throw new Error("sanitize boom");
          },
        } as unknown as typeof real;
      }
      return real;
    },
  };
});

/**
 * Task 3.0 / design D7: containment denials gained ADDITIVE remedy fields
 * (`reason`, `hint`, `subject`, `denialId`, `ancestors`). The pre-existing
 * fields are still pinned exactly — `error` is byte-identical and `success` is
 * still `false` — while the additive ones are asserted by SHAPE, because
 * `denialId` is an opaque per-denial UUID. This is strictly more assertion than
 * the previous `toEqual({ success, error })`, never less: no status code and no
 * error string is relaxed.
 */
function expectContainmentDenial(body: any, error: string): void {
  expect(body).toMatchObject({ success: false, error });
  expect(typeof body.reason).toBe("string");
  expect(typeof body.hint).toBe("string");
  expect(typeof body.subject).toBe("string");
  expect(typeof body.denialId).toBe("string");
  expect(body.denialId.length).toBeGreaterThan(0);
  expect(Array.isArray(body.ancestors)).toBe(true);
}


const execFileAsync = promisify(execFile);
async function git(cwd: string, ...args: string[]): Promise<void> {
  await execFileAsync("git", ["-C", cwd, ...args]);
}

describe("extToContentType (mime-types.ts)", () => {
  it("maps known extensions to their Content-Type", () => {
    expect(extToContentType(".pdf")).toBe("application/pdf");
    expect(extToContentType(".png")).toBe("image/png");
    expect(extToContentType(".jpg")).toBe("image/jpeg");
    expect(extToContentType(".jpeg")).toBe("image/jpeg");
    expect(extToContentType(".gif")).toBe("image/gif");
    expect(extToContentType(".svg")).toBe("image/svg+xml");
    expect(extToContentType(".webp")).toBe("image/webp");
    expect(extToContentType(".mp4")).toBe("video/mp4");
    expect(extToContentType(".webm")).toBe("video/webm");
    expect(extToContentType(".mov")).toBe("video/quicktime");
    expect(extToContentType(".html")).toBe("text/html; charset=utf-8");
    expect(extToContentType(".htm")).toBe("text/html; charset=utf-8");
    expect(extToContentType(".txt")).toBe("text/plain; charset=utf-8");
    expect(extToContentType(".md")).toBe("text/markdown; charset=utf-8");
    expect(extToContentType(".adoc")).toBe("text/asciidoc; charset=utf-8");
    expect(extToContentType(".asciidoc")).toBe("text/asciidoc; charset=utf-8");
  });

  it("is case-insensitive", () => {
    expect(extToContentType(".PDF")).toBe("application/pdf");
    expect(extToContentType(".JPG")).toBe("image/jpeg");
  });

  it("defaults to application/octet-stream for unknowns", () => {
    expect(extToContentType(".dat")).toBe("application/octet-stream");
    expect(extToContentType("")).toBe("application/octet-stream");
  });
});

function makeApp(
  cwds: string[],
  office?: {
    docxPdfEngine?: DocxPdfEngine;
    officeCaps?: Partial<OfficeCaps>;
    docxRenderMode?: "pdf" | "html" | "auto";
  },
  cspMode?: CspMode,
): FastifyInstance {
  const app = Fastify({ logger: false });
  if (cspMode) registerCsp(app, cspMode);
  registerFileRoutes(app, {
    sessionManager: {
      listAll: () => cwds.map((cwd) => ({ cwd })),
    } as any,
    preferencesStore: { getPinnedDirectories: () => [] } as any,
    networkGuard: async () => undefined,
    docxPdfEngine: office?.docxPdfEngine,
    officeCaps: office?.officeCaps ? { ...OFFICE_CAPS, ...office.officeCaps } : undefined,
    docxRenderMode: office?.docxRenderMode,
  });
  return app;
}

// ── docx fixtures (jszip; a mammoth dependency) ───────────────────────────────
const DOCX_CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
const DOCX_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
function docXml(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}</w:body></w:document>`;
}
async function buildDocx(body: string): Promise<Buffer> {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  zip.file("[Content_Types].xml", DOCX_CONTENT_TYPES);
  zip.file("_rels/.rels", DOCX_RELS);
  zip.file("word/document.xml", docXml(body));
  return zip.generateAsync({ type: "nodebuffer" });
}
const DOCX_HEADING_TABLE =
  "<w:p><w:r><w:t>Hello heading</w:t></w:r></w:p>" +
  "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>cellA</w:t></w:r></w:p></w:tc>" +
  "<w:tc><w:p><w:r><w:t>cellB</w:t></w:r></w:p></w:tc></w:tr></w:tbl>";
// A hyperlink with NO r:id and NO w:anchor → mammoth href=null/anchor=null →
// crashes without the guard (design D2).
const DOCX_NULL_HYPERLINK =
  "<w:p><w:hyperlink><w:r><w:t>dangling link</w:t></w:r></w:hyperlink></w:p>";

function stubEngine(
  available: boolean,
  opts?: { throwOnAvailable?: boolean; throwOnPdf?: boolean },
): DocxPdfEngine {
  return {
    async available() {
      if (opts?.throwOnAvailable) throw Object.assign(new Error("DOCKER_UNAVAILABLE"), { code: "DOCKER_UNAVAILABLE" });
      return available;
    },
    async toPdf(_docx: string, out: string) {
      if (opts?.throwOnPdf) throw new Error("render failed");
      await fsp.writeFile(out, Buffer.from("%PDF-1.4\n%stub\n"));
    },
  };
}

function xlsxBuf(sheets: Record<string, unknown[][]>): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("GET /api/file/raw", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "file-raw-"));
    app = makeApp([tmp]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  it("403s when cwd is not a known session", async () => {
    const res = await app.inject({ method: "GET", url: "/api/file/raw?cwd=/nope&path=foo.pdf" });
    expect(res.statusCode).toBe(403);
    // `code: "cwd_unknown"` is the additive admission wire code (core-file-cwd-admission D4).
    expect(res.json()).toEqual({ success: false, error: "unknown session path", code: "cwd_unknown" });
  });

  it("403s on path traversal", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent("../etc/passwd")}`,
    });
    expect(res.statusCode).toBe(403);
    expectContainmentDenial(res.json(), "path outside working directory");
  });

  it("400s when cwd or path is missing", async () => {
    const res = await app.inject({ method: "GET", url: "/api/file/raw?cwd=" + encodeURIComponent(tmp) });
    expect(res.statusCode).toBe(400);
  });

  it("404s when the file does not exist", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=missing.pdf`,
    });
    expect(res.statusCode).toBe(404);
  });

  it("serves a PDF with application/pdf and inline disposition", async () => {
    const pdfBytes = Buffer.from("%PDF-1.4\n%fake\n", "utf8");
    await fsp.writeFile(path.join(tmp, "foo.pdf"), pdfBytes);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=foo.pdf`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toBe("inline");
    expect(res.headers["accept-ranges"]).toBe("bytes");
    expect(res.headers["content-length"]).toBe(String(pdfBytes.length));
    expect(res.rawPayload.equals(pdfBytes)).toBe(true);
  });

  it("serves PNG with image/png", async () => {
    await fsp.writeFile(path.join(tmp, "img.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=img.png`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("image/png");
  });

  it("returns 206 + Content-Range for a byte range request", async () => {
    const body = Buffer.from("0123456789abcdef", "utf8"); // 16 bytes
    await fsp.writeFile(path.join(tmp, "clip.mp4"), body);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=clip.mp4`,
      headers: { range: "bytes=4-9" },
    });
    expect(res.statusCode).toBe(206);
    expect(res.headers["content-range"]).toBe("bytes 4-9/16");
    expect(res.headers["content-length"]).toBe("6");
    expect(res.rawPayload.toString("utf8")).toBe("456789");
  });

  it("returns 416 on unsatisfiable range", async () => {
    await fsp.writeFile(path.join(tmp, "x.bin"), Buffer.alloc(8));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=x.bin`,
      headers: { range: "bytes=100-200" },
    });
    expect(res.statusCode).toBe(416);
    expect(res.headers["content-range"]).toBe("bytes */8");
  });
});

// See change: harden-raw-svg-responses (E1–E5, E8, X1).
const SANDBOX =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'self'";

describe("GET /api/file/raw — scriptable media types are sandboxed", () => {
  let app: FastifyInstance;
  let tmp: string;
  const rawUrl = (name: string) => `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent(name)}`;

  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "file-raw-sbx-"));
    app = makeApp([tmp]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  it("E1 sandboxes a script-bearing SVG and HTML, body byte-identical", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>');
    const html = Buffer.from("<html><script>alert(1)</script></html>");
    await fsp.writeFile(path.join(tmp, "evil.svg"), svg);
    await fsp.writeFile(path.join(tmp, "page.html"), html);
    const a = await app.inject({ method: "GET", url: rawUrl("evil.svg") });
    expect(a.statusCode).toBe(200);
    expect(a.headers["content-security-policy"]).toBe(SANDBOX);
    expect(a.headers["x-content-type-options"]).toBe("nosniff");
    expect(a.headers["content-type"]).toBe("image/svg+xml");
    expect(a.rawPayload.equals(svg)).toBe(true);
    const b = await app.inject({ method: "GET", url: rawUrl("page.html") });
    expect(b.headers["content-security-policy"]).toBe(SANDBOX);
    expect(b.headers["x-content-type-options"]).toBe("nosniff");
    expect(b.headers["content-type"]).toBe("text/html; charset=utf-8");
    expect(b.rawPayload.equals(html)).toBe(true);
  });

  it("E2 sandboxes upper-case extensions", async () => {
    await fsp.writeFile(path.join(tmp, "page.HTM"), "<p>x</p>");
    await fsp.writeFile(path.join(tmp, "LOGO.SVG"), "<svg/>");
    for (const n of ["page.HTM", "LOGO.SVG"]) {
      const res = await app.inject({ method: "GET", url: rawUrl(n) });
      expect(res.headers["content-security-policy"]).toBe(SANDBOX);
      expect(res.headers["x-content-type-options"]).toBe("nosniff");
    }
  });

  it("E3 leaves non-active types untouched", async () => {
    await fsp.writeFile(path.join(tmp, "foo.pdf"), "%PDF-1.4\n");
    await fsp.writeFile(path.join(tmp, "photo.png"), Buffer.from([0x89, 0x50]));
    await fsp.writeFile(path.join(tmp, "notes.txt"), "hi");
    for (const [n, type] of [
      ["foo.pdf", "application/pdf"],
      ["photo.png", "image/png"],
      ["notes.txt", extToContentType(".txt")],
    ] as const) {
      const res = await app.inject({ method: "GET", url: rawUrl(n) });
      expect(res.headers["content-security-policy"]).toBeUndefined();
      expect(res.headers["x-content-type-options"]).toBeUndefined();
      expect(res.headers["content-type"]).toBe(type);
    }
  });

  it("E4 isScriptableMediaType classifies by media type", () => {
    for (const t of [
      "application/xhtml+xml",
      "application/xml",
      "text/xml",
      "TEXT/HTML; charset=utf-8",
      " image/svg+xml ",
    ]) {
      expect(isScriptableMediaType(t), t).toBe(true);
    }
    for (const t of ["text/plain; charset=utf-8", "application/pdf", "image/png", "application/octet-stream", ""]) {
      expect(isScriptableMediaType(t), t).toBe(false);
    }
  });

  it("E5 sandboxes ranged SVG (206)", async () => {
    const body = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${"a".repeat(300)}</svg>`);
    await fsp.writeFile(path.join(tmp, "big.svg"), body);
    const first = await app.inject({ method: "GET", url: rawUrl("big.svg"), headers: { range: "bytes=0-99" } });
    expect(first.statusCode).toBe(206);
    expect(first.headers["content-range"]).toBe(`bytes 0-99/${body.length}`);
    expect(first.headers["content-security-policy"]).toBe(SANDBOX);
    expect(first.headers["x-content-type-options"]).toBe("nosniff");
    const last = await app.inject({ method: "GET", url: rawUrl("big.svg"), headers: { range: "bytes=-1" } });
    expect(last.statusCode).toBe(206);
    expect(last.headers["content-range"]).toBe(`bytes ${body.length - 1}-${body.length - 1}/${body.length}`);
    expect(last.headers["content-security-policy"]).toBe(SANDBOX);
    expect(last.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("X1 a malformed Range on SVG still 416s with an empty body", async () => {
    await fsp.writeFile(path.join(tmp, "evil.svg"), "<svg/>");
    const res = await app.inject({ method: "GET", url: rawUrl("evil.svg"), headers: { range: "bytes=abc" } });
    expect(res.statusCode).toBe(416);
    expect(res.headers["content-range"]).toBe("bytes */6");
    expect(res.headers["content-security-policy"]).toBe(SANDBOX);
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.rawPayload.length).toBe(0);
  });
});

/** The route's sandbox policy stands in every mode; the mode adds only the OTHER header kind
 *  (report: baseline + strict Report-Only; enforce: strict enforcing, absent where the route already set its own).
 *  See change: harden-cors-and-csp-reporting (D10). */
function expectRawModeHeaders(svg: Record<string, unknown>, pdf: Record<string, unknown>, mode: CspMode): void {
  const kinds = (h: Record<string, unknown>, name: string) => [h[name]].flat().filter((v): v is string => typeof v === "string");
  const starts = (vals: string[], policy: string) => vals.filter((v) => v.startsWith(`${policy};`)).length;
  const report = mode === "report";
  expect(svg["content-security-policy"]).toBe(SANDBOX);
  const svgRo = kinds(svg, "content-security-policy-report-only");
  expect(svgRo).toHaveLength(report ? 2 : 0);
  expect(pdf["content-security-policy"] === undefined).toBe(mode !== "enforce");
  const pdfRo = kinds(pdf, "content-security-policy-report-only");
  expect(pdfRo).toHaveLength(report ? 2 : 0);
  for (const ro of report ? [svgRo, pdfRo] : []) expect([starts(ro, buildCsp(PREVIEW_FRAMES)), starts(ro, buildStrictCsp(undefined, PREVIEW_FRAMES))]).toEqual([1, 1]);
  if (mode === "enforce") expect(starts(kinds(pdf, "content-security-policy"), buildStrictCsp(undefined, PREVIEW_FRAMES))).toBe(1);
}

describe("GET /api/file/raw — sandbox × dashboard CSP mode (E8)", () => {
  let tmp: string;
  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "file-raw-mode-"));
    await fsp.writeFile(path.join(tmp, "logo.svg"), "<svg/>");
    await fsp.writeFile(path.join(tmp, "foo.pdf"), "%PDF-1.4\n");
  });
  afterEach(async () => {
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  for (const mode of ["enforce", "report", "off"] as const) {
    it(`mode=${mode}`, async () => {
      const app = makeApp([tmp], undefined, mode);
      await app.ready();
      const get = (n: string) =>
        app.inject({ method: "GET", url: `/api/file/raw?cwd=${encodeURIComponent(tmp)}&path=${n}` });
      const svg = await get("logo.svg");
      expectRawModeHeaders(svg.headers, (await get("foo.pdf")).headers, mode);
      await app.close();
    });
  }
});

describe("GET /api/file/raw — git-root widening", () => {
  let app: FastifyInstance;
  let repo: string;
  let worktree: string;

  beforeEach(async () => {
    repo = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "raw-wt-")));
    await git(repo, "init", "-q");
    await git(repo, "config", "user.email", "t@t.t");
    await git(repo, "config", "user.name", "t");
    await fsp.writeFile(path.join(repo, "root.bin"), Buffer.from([1, 2, 3, 4]));
    await git(repo, "add", ".");
    await git(repo, "commit", "-q", "-m", "init");
    worktree = path.join(repo, ".worktrees", "wt");
    await git(repo, "worktree", "add", "-q", worktree);
    app = makeApp([worktree]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fsp.rm(repo, { recursive: true, force: true });
  });

  it("streams a parent-root file for a worktree cwd (widened rule)", async () => {
    const target = path.join(repo, "root.bin");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/raw?cwd=${encodeURIComponent(worktree)}&path=${encodeURIComponent(target)}`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.equals(Buffer.from([1, 2, 3, 4]))).toBe(true);
  });
});

describe("GET /api/file/render (AsciiDoc) — sanitization", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "file-render-san-"));
    app = makeApp([tmp]);
    await app.ready();
  });

  afterEach(async () => {
    purifyFault.mode = null;
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  async function render(name: string, source: string) {
    await fsp.writeFile(path.join(tmp, name), source);
    return app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent(name)}`,
    });
  }

  it("#E15 strips passthrough active content", async () => {
    const res = await render(
      "p.adoc",
      [
        "= T",
        "",
        "+++<img src=x onerror=fetch('//evil')>+++",
        "",
        "pass:[<style>@import url(//evil)</style>]",
        "",
        '+++<div style="position:fixed;inset:0">o</div>+++',
      ].join("\n"),
    );
    expect(res.statusCode).toBe(200);
    const html: string = res.json().data.html;
    expect(html).not.toContain("onerror");
    expect(html).not.toContain("<style");
    expect(html).toContain("<div>o</div>");
    expect(html).not.toMatch(/<div[^>]*style=/);
  });

  it("#E16 preserves legitimate formatting (column widths, stem, diagram blocks)", async () => {
    const res = await render(
      "ok.adoc",
      [
        "= Doc",
        ":stem: latexmath",
        "",
        "== Heading",
        "",
        "* one",
        "* two",
        "",
        '[cols="1,3"]',
        "|===",
        "|a |b",
        "|===",
        "",
        "Inline stem:[a^2] here.",
        "",
        "[source,mermaid]",
        "----",
        "graph TD; A-->B",
        "----",
        "",
        "[plantuml]",
        "----",
        "@startuml",
        "A -> B",
        "@enduml",
        "----",
      ].join("\n"),
    );
    const html: string = res.json().data.html;
    expect(html).toMatch(/<col style="width: ?25%;?">/);
    expect(html).toMatch(/<col style="width: ?75%;?">/);
    expect(html).toContain("\\(a^2\\)");
    const { splitAdocDiagramSegments } = await import("../../../client/src/lib/preview/adoc-diagram-splitter.js");
    const types = splitAdocDiagramSegments(html)
      .filter((seg: any) => seg.kind !== "raw")
      .map((seg: any) => seg.type);
    expect(types).toContain("mermaid");
    expect(types).toContain("plantuml");
  });

  it("#E18 survives a DOM round trip without gaining active content (mutation XSS)", async () => {
    const payloads = [
      '<svg></p><style><a id="</style><img src=1 onerror=alert(1)>">',
      '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=1 onerror=alert(1)&gt;">',
      '<noscript><p title="</noscript><img src=x onerror=alert(1)>">',
      '<form><math><mtext></form><form><mglyph><svg><mtext><textarea><path id="</textarea><img onerror=alert(1) src>">',
      "<svg><style><img src=x onerror=alert(1)></style></svg>",
      "<!--><img src=x onerror=alert(1)>-->",
      '<math><mi xlink:href="data:x,<script>alert(1)</script>"></mi></math>',
      '<a href="x" title="<img src=x onerror=alert(1)>">t</a>',
      "<svg><foreignObject><style><img src=x onerror=alert(1)></style></foreignObject></svg>",
      "<table><caption><style><img src=x onerror=alert(1)></style></caption></table>",
      "<xmp><img src=x onerror=alert(1)></xmp>",
    ];
    const doc = (await (await import("../lib/purify.js")).loadPurify())
      .sanitize("", { RETURN_DOM: true })
      .ownerDocument as Document;
    for (const [i, payload] of payloads.entries()) {
      const res = await render(`m${i}.adoc`, `= T\n\n++++\n${payload}\n++++\n`);
      expect(res.statusCode, payload).toBe(200);
      const tpl = doc.createElement("template");
      tpl.innerHTML = res.json().data.html;
      const host = doc.createElement("div");
      host.innerHTML = tpl.innerHTML;
      expect(host.querySelector("script, style"), payload).toBeNull();
      for (const el of Array.from(host.querySelectorAll("*"))) {
        expect(el.getAttributeNames().filter((n) => n.startsWith("on")), payload).toEqual([]);
      }
    }
  });

  it("#E19 the AsciiDoc pass leaves the shared instance's EML/DOCX sanitizers untouched", async () => {
    const res = await render("hook.adoc", '= T\n\n+++<p style="color:red">x</p>+++\n');
    expect(res.json().data.html).not.toMatch(/<p[^>]*style=/);
    const eml = await sanitizeBody('<p style="color:red">e</p>', { allowRemote: true });
    expect(eml.html).toContain('style="color:red"');
    const purify = await (await import("../lib/purify.js")).loadPurify();
    const docx = purify.sanitize('<p style="color:red">d</p>', { FORBID_TAGS: ["script", "style"] });
    expect(docx).toContain('style="color:red"');
  });

  for (const mode of ["throw", "unsupported", "sanitize-throws"] as const) {
    it(`#X2 fails closed when the sanitizer is unavailable (${mode})`, async () => {
      purifyFault.mode = mode;
      const res = await render("x.adoc", "= T\n\n+++<b id=RAWMARK>+++\n");
      expect(res.json().success).toBe(false);
      expect(res.body).not.toContain("RAWMARK");
    });
  }
});

describe("GET /api/file/render (AsciiDoc)", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "file-render-"));
    app = makeApp([tmp]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  it("rejects non-AsciiDoc extensions with HTTP 400", async () => {
    await fsp.writeFile(path.join(tmp, "x.md"), "# hi");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=x.md`,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ success: false, error: "renderer not supported for extension" });
  });

  it("accepts .adoc and returns sanitized HTML", async () => {
    await fsp.writeFile(path.join(tmp, "notes.adoc"), "= Title\n\nHello *world*.");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=notes.adoc`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(typeof body.data.html).toBe("string");
    expect(body.data.html).toContain("Hello");
    expect(body.data.html).toContain("<strong>world</strong>");
  });

  it("renders the document title (`= Title`) as an h1", async () => {
    await fsp.writeFile(path.join(tmp, "titled.adoc"), "= Field Guide\n\nBody text.");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=titled.adoc`,
    });
    expect(res.json().data.html).toMatch(/<h1>Field Guide<\/h1>/);
  });

  it("accepts .asciidoc extension", async () => {
    await fsp.writeFile(path.join(tmp, "n.asciidoc"), "hello");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=n.asciidoc`,
    });
    expect(res.statusCode).toBe(200);
  });

  it("neutralizes a malicious include directive in safe mode", async () => {
    // In safe:"secure" mode asciidoctor refuses include::… and renders a
    // visible error / leaves the directive uninterpreted — the contents of
    // /etc/passwd MUST NOT appear in the output.
    await fsp.writeFile(path.join(tmp, "evil.adoc"), "= Evil\n\ninclude::/etc/passwd[]\n");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=evil.adoc`,
    });
    expect(res.statusCode).toBe(200);
    const html = res.json().data.html as string;
    // The actual /etc/passwd contents (typically contain "root:") must not
    // appear. Asciidoctor secure mode emits an error stub or leaves the
    // directive uninterpreted; either is acceptable.
    expect(html).not.toMatch(/root:.*:0:0:/);
  });

  it("403s for unknown cwd", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/api/file/render?cwd=/nope&path=x.adoc",
    });
    expect(res.statusCode).toBe(403);
  });

  it("404s when the file does not exist", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=missing.adoc`,
    });
    expect(res.statusCode).toBe(404);
  });

  it("403s on traversal", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent("../foo.adoc")}`,
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("GET /api/file/render (AsciiDoc) — markup repair", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "file-render-repair-"));
    app = makeApp([tmp]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  const render = async (name: string, extra = ""): Promise<any> => {
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent(name)}${extra}`,
    });
    expect(res.statusCode).toBe(200);
    return res.json().data;
  };

  const BROKEN = "= Guide\n\n----\ncode\n\n== Next\n\nbody\n";

  it("E19: a valid document reports empty repairs and warnings plus a numeric mtime", async () => {
    await fsp.writeFile(path.join(tmp, "notes.adoc"), "= Title\n\nHello *world*.\n");
    const data = await render("notes.adoc");
    expect(data.repairs).toEqual([]);
    expect(data.warnings).toEqual([]);
    expect(typeof data.mtime).toBe("number");
    expect(data.mtime).toBe((await fsp.stat(path.join(tmp, "notes.adoc"))).mtimeMs);
  });

  it("E20: an unterminated listing is repaired and renders the following section", async () => {
    await fsp.writeFile(path.join(tmp, "guide.adoc"), BROKEN);
    const data = await render("guide.adoc");
    expect(data.repairs).toEqual([{ rule: "A2", line: 3 }]);
    expect(data.html).toMatch(/<h2[^>]*>Next<\/h2>/);
    expect(JSON.stringify(data.warnings)).not.toContain("unterminated listing block");
  });

  it("E21: repair=0 converts the original and surfaces the converter warning", async () => {
    await fsp.writeFile(path.join(tmp, "guide.adoc"), BROKEN);
    const data = await render("guide.adoc", "&repair=0");
    expect(data.repairs).toEqual([]);
    expect(data.warnings).toEqual([
      expect.objectContaining({ text: "unterminated listing block", line: 3 }),
    ]);
    expect(data.html).not.toMatch(/<h2[^>]*>Next<\/h2>/);
  });

  it("E22: a bare [mermaid] block hydrates via A1", async () => {
    await fsp.writeFile(path.join(tmp, "m.adoc"), "[mermaid]\n----\ngraph TD\n  A-->B\n----\n");
    const data = await render("m.adoc");
    expect(data.repairs).toEqual([{ rule: "A1", line: 1 }]);
    expect(data.html).toContain('class="language-mermaid"');
  });

  it("E23: repair does not defeat secure mode (include stays neutralized)", async () => {
    await fsp.writeFile(
      path.join(tmp, "evil.adoc"),
      "[mermaid]\n----\ngraph TD\n----\n\ninclude::/etc/passwd[]\n",
    );
    const data = await render("evil.adoc");
    expect(data.repairs.length).toBeGreaterThan(0);
    expect(data.html).not.toMatch(/root:.*:0:0:/);
  });

  it("E24: warnings do not leak between requests and the global logger is restored", async () => {
    const { LoggerManager } = (await import("node:module")).createRequire(import.meta.url)("asciidoctor")();
    await fsp.writeFile(path.join(tmp, "broken.adoc"), BROKEN);
    await fsp.writeFile(path.join(tmp, "clean.adoc"), "= Clean\n\nfine\n");
    const first = await render("broken.adoc", "&repair=0");
    expect(first.warnings.length).toBeGreaterThan(0);
    const before = LoggerManager.getLogger();
    const second = await render("clean.adoc");
    expect(second.warnings).toEqual([]);
    expect(LoggerManager.getLogger()).toBe(before);
    await render("broken.adoc", "&repair=0");
    expect(LoggerManager.getLogger()).toBe(before);
  });
});

// ── EML preview endpoints (change: add-eml-preview) ────────────────────────

/** Build a raw multipart/mixed .eml with an HTML body + optional attachments. */
function buildEml(opts: {
  subject?: string;
  html?: string;
  attachments?: { mime: string; filename: string; bytes: Buffer; inline?: boolean; cid?: string }[];
}): string {
  const boundary = "BOUND42";
  const parts: string[] = [];
  parts.push(`Content-Type: text/html; charset=utf-8\r\n\r\n${opts.html ?? "<p>hi</p>"}`);
  for (const a of opts.attachments ?? []) {
    const disp = a.inline ? "inline" : "attachment";
    const cidHeader = a.cid ? `Content-ID: <${a.cid}>\r\n` : "";
    parts.push(
      `Content-Type: ${a.mime}; name="${a.filename}"\r\n` +
        `Content-Disposition: ${disp}; filename="${a.filename}"\r\n` +
        cidHeader +
        `Content-Transfer-Encoding: base64\r\n\r\n${a.bytes.toString("base64")}`,
    );
  }
  const body = `${parts.map((p) => `--${boundary}\r\n${p}`).join("\r\n")}\r\n--${boundary}--\r\n`;
  return (
    `From: Alice <alice@example.com>\r\n` +
    `To: Bob <bob@example.com>\r\n` +
    `Subject: ${opts.subject ?? "Hello"}\r\n` +
    `Date: Wed, 01 Jan 2025 00:00:00 +0000\r\n` +
    `MIME-Version: 1.0\r\n` +
    `Content-Type: multipart/mixed; boundary="${boundary}"\r\n\r\n` +
    body
  );
}

const PDF_BYTES = Buffer.from("%PDF-1.4\nfake pdf\n", "utf8");

describe("GET /api/file/eml", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    clearEmlCache();
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "eml-"));
    app = makeApp([tmp]);
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  async function writeEml(name: string, raw: string): Promise<void> {
    await fsp.writeFile(path.join(tmp, name), raw);
  }
  const get = (qs: string) => app.inject({ method: "GET", url: `/api/file/eml?${qs}` });
  const cwd = () => encodeURIComponent(tmp);

  it("parses headers, sanitized body, attachment metadata (test-plan #5)", async () => {
    await writeEml(
      "mail.eml",
      buildEml({ html: "<p>Hello</p>", attachments: [{ mime: "application/pdf", filename: "doc.pdf", bytes: PDF_BYTES }] }),
    );
    const res = await get(`cwd=${cwd()}&path=mail.eml`);
    expect(res.statusCode).toBe(200);
    const body = res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.headers.subject).toBe("Hello");
    expect(body.data.attachments).toHaveLength(1);
    expect(body.data.attachments[0].mimeType).toBe("application/pdf");
    expect(body.data.attachments[0].filename).toBe("doc.pdf");
    // No base64 bytes leaked into the payload.
    expect(JSON.stringify(body.data)).not.toContain(PDF_BYTES.toString("base64"));
  });

  it("serves an in-scope SYMLINKED .eml — the grant-only guard must not run here", async () => {
    // `assertRegularFile` uses `lstat`, so applying it to EVERY admission rather
    // than only a grant refuses an in-scope final-component symlink that
    // `fs.stat` plus the read previously followed. That is a behaviour change at
    // a layer-①/② site, which the gate integration must never introduce.
    // Regression from the task 8.7 pass; found by the task 4.5 review gate.
    await writeEml("real.eml", buildEml({ subject: "Linked" }));
    await fsp.symlink(path.join(tmp, "real.eml"), path.join(tmp, "alias.eml"));

    const res = await get(`cwd=${cwd()}&path=alias.eml`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as any).data.headers.subject).toBe("Linked");
  });

  it("sanitizes <script> + onclick out of the body (test-plan #6)", async () => {
    await writeEml(
      "x.eml",
      buildEml({ html: `<p onclick="steal()">hi</p><script>alert(1)</script>` }),
    );
    const res = await get(`cwd=${cwd()}&path=x.eml`);
    expect(res.statusCode).toBe(200);
    const html = (res.json() as any).data.html as string;
    expect(html).not.toContain("<script");
    expect(html.toLowerCase()).not.toContain("onclick");
  });

  it("400s a non-.eml extension (test-plan #7)", async () => {
    await fsp.writeFile(path.join(tmp, "doc.pdf"), PDF_BYTES);
    const res = await get(`cwd=${cwd()}&path=doc.pdf`);
    expect(res.statusCode).toBe(400);
    expect((res.json() as any).error).toBe("renderer not supported for extension");
  });

  it("matches .EML case-insensitively (test-plan #2 server)", async () => {
    await writeEml("Mail.EML", buildEml({ subject: "Upper" }));
    const res = await get(`cwd=${cwd()}&path=Mail.EML`);
    expect(res.statusCode).toBe(200);
    expect((res.json() as any).data.headers.subject).toBe("Upper");
  });

  it("parses just under the size cap (test-plan #8)", async () => {
    // A small valid eml is well under the 25 MB cap → 200.
    await writeEml("small.eml", buildEml({ subject: "under" }));
    const res = await get(`cwd=${cwd()}&path=small.eml`);
    expect(res.statusCode).toBe(200);
  });

  it("413s an oversized file before reading it (test-plan #9)", async () => {
    // Sparse 26 MB file — never read into memory because stat.size > cap.
    const fh = await fsp.open(path.join(tmp, "big.eml"), "w");
    await fh.truncate(26 * 1024 * 1024);
    await fh.close();
    const res = await get(`cwd=${cwd()}&path=big.eml`);
    expect(res.statusCode).toBe(413);
  });

  it("403s an unknown cwd (test-plan #10)", async () => {
    const res = await get(`cwd=${encodeURIComponent("/nope")}&path=mail.eml`);
    expect(res.statusCode).toBe(403);
  });

  it("403s path traversal via the shared gate (test-plan #11)", async () => {
    const res = await get(`cwd=${cwd()}&path=${encodeURIComponent("../../../etc/passwd")}`);
    expect(res.statusCode).toBe(403);
  });

  it("400s corrupt/truncated MIME without crashing (test-plan #12)", async () => {
    // Truncated multipart: declares a boundary that never closes + no body.
    await writeEml("bad.eml", "Content-Type: multipart/mixed; boundary=X\r\n\r\n--X\r\nContent-Type: text/html");
    const res = await get(`cwd=${cwd()}&path=bad.eml`);
    // mailparser is lenient; either it parses (200) or fails (400) — never 500/crash.
    expect([200, 400]).toContain(res.statusCode);
  });

  it("blocks remote refs by default; server makes no outbound request (test-plan #17)", async () => {
    // `fetch` is the only outbound surface reachable from parse/sanitize; spy on
    // it to prove no SSRF (node:http/https are non-configurable under ESM).
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    await writeEml(
      "remote.eml",
      buildEml({ html: `<img src="http://localhost:8000/api/file/raw?x=1">` }),
    );
    const allow = await get(`cwd=${cwd()}&path=remote.eml&allowRemote=1`);
    expect(allow.statusCode).toBe(200);
    // Even with allowRemote=1 the SERVER never fetches the URL.
    expect(fetchSpy).not.toHaveBeenCalled();
    // Default (no allowRemote): the remote src is neutralized.
    const blocked = await get(`cwd=${cwd()}&path=remote.eml`);
    const html = (blocked.json() as any).data.html as string;
    expect(html).not.toMatch(/<img[^>]*\ssrc="http/);
    expect(html).toContain("data-blocked-src");
    fetchSpy.mockRestore();
  });

  it("neutralizes remote refs in srcset + CSS @import (hardening)", async () => {
    await writeEml(
      "multi.eml",
      buildEml({
        html:
          `<img srcset="cid:logo@x 1x, https://tracker.example/pixel.gif 2x">` +
          `<style>@import "https://tracker.example/track.css"; .a{background:url(https://tracker.example/bg.png)}</style>`,
      }),
    );
    const html = ((await get(`cwd=${cwd()}&path=multi.eml`)).json() as any).data.html as string;
    // Comma-separated srcset with a trailing remote URL is blocked (moved to data-blocked-srcset).
    expect(html).not.toMatch(/<img[^>]*\ssrcset="[^"]*https:/);
    // @import (no url() wrapper) and url() remote both neutralized to about:blank.
    expect(html).not.toContain("tracker.example/track.css");
    expect(html).not.toContain("tracker.example/bg.png");
    // allowRemote=1 preserves them for the browser to fetch.
    const allowed = ((await get(`cwd=${cwd()}&path=multi.eml&allowRemote=1`)).json() as any).data
      .html as string;
    expect(allowed).toContain("tracker.example/track.css");
  });

  it("parses a 15 MB .eml within the p95 budget (test-plan #18)", async () => {
    const big = Buffer.alloc(15 * 1024 * 1024, 0x41);
    await writeEml(
      "large.eml",
      buildEml({ attachments: [{ mime: "application/pdf", filename: "big.pdf", bytes: big }] }),
    );
    const times: number[] = [];
    for (let i = 0; i < 3; i++) {
      clearEmlCache();
      const t0 = performance.now();
      const res = await get(`cwd=${cwd()}&path=large.eml`);
      times.push(performance.now() - t0);
      expect(res.statusCode).toBe(200);
    }
    const p95 = times.sort((a, b) => a - b)[times.length - 1];
    // Advisory budget with documented fork-contention headroom. Measured ~2.1 s
    // under the saturated full-suite run while parsing the same 15 MB input
    // unchanged; the old 2000 ms ceiling sat on that boundary and flaked. 5000 ms
    // still catches a real regression (an O(n^2) parse or a second full copy of
    // the 15 MB body lands in tens of seconds). See change:
    // contention-harden-real-process-tests.
    expect(p95).toBeLessThan(5000);
  });
});

describe("GET /api/file/eml-attachment", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    clearEmlCache();
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "eml-att-"));
    app = makeApp([tmp]);
    await app.ready();
  });
  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });
  const cwd = () => encodeURIComponent(tmp);
  const get = (qs: string) => app.inject({ method: "GET", url: `/api/file/eml-attachment?${qs}` });

  it("streams a PDF part with safe headers (test-plan #13)", async () => {
    await fsp.writeFile(
      path.join(tmp, "mail.eml"),
      buildEml({ attachments: [{ mime: "application/pdf", filename: "doc.pdf", bytes: PDF_BYTES }] }),
    );
    const res = await get(`cwd=${cwd()}&path=mail.eml&index=0`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("application/pdf");
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.headers["content-disposition"]).toContain("doc.pdf");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.rawPayload.equals(PDF_BYTES)).toBe(true);
  });

  it("serves an HTML-typed part as attachment+nosniff (test-plan #14)", async () => {
    await fsp.writeFile(
      path.join(tmp, "h.eml"),
      buildEml({ attachments: [{ mime: "text/html", filename: "evil.html", bytes: Buffer.from("<script>1</script>") }] }),
    );
    const res = await get(`cwd=${cwd()}&path=h.eml&index=0`);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-disposition"]).toContain("attachment");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
  });

  it("400s a non-integer/negative index (test-plan #15)", async () => {
    await fsp.writeFile(path.join(tmp, "m.eml"), buildEml({ attachments: [{ mime: "application/pdf", filename: "d.pdf", bytes: PDF_BYTES }] }));
    expect((await get(`cwd=${cwd()}&path=m.eml&index=abc`)).statusCode).toBe(400);
    expect((await get(`cwd=${cwd()}&path=m.eml&index=-1`)).statusCode).toBe(400);
  });

  it("404s an out-of-range index (test-plan #16)", async () => {
    await fsp.writeFile(
      path.join(tmp, "two.eml"),
      buildEml({
        attachments: [
          { mime: "application/pdf", filename: "a.pdf", bytes: PDF_BYTES },
          { mime: "application/pdf", filename: "b.pdf", bytes: PDF_BYTES },
        ],
      }),
    );
    const res = await get(`cwd=${cwd()}&path=two.eml&index=5`);
    expect(res.statusCode).toBe(404);
  });
});

describe("GET /api/file/render (docx, two-tier — design D8)", () => {
  let app: FastifyInstance;
  let tmp: string;

  afterEach(async () => {
    if (app) await app.close();
    if (tmp) await fsp.rm(tmp, { recursive: true, force: true });
  });

  async function setup(office?: Parameters<typeof makeApp>[1]) {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "docx-render-"));
    app = makeApp([tmp], office);
    await app.ready();
  }

  it("engine available → mode:'pdf'; /api/file/rendered-pdf streams application/pdf (test-plan #7)", async () => {
    await setup({ docxPdfEngine: stubEngine(true) });
    await fsp.writeFile(path.join(tmp, "d.docx"), await buildDocx(DOCX_HEADING_TABLE));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=d.docx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true, data: { mode: "pdf" } });
    const pdf = await app.inject({
      method: "GET",
      url: `/api/file/rendered-pdf?cwd=${encodeURIComponent(tmp)}&path=d.docx`,
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("engine unavailable → mode:'html' with markup, no <script> (test-plan #8)", async () => {
    await setup({ docxPdfEngine: stubEngine(false) });
    await fsp.writeFile(path.join(tmp, "d.docx"), await buildDocx(DOCX_HEADING_TABLE));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=d.docx`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.mode).toBe("html");
    expect(body.data.html).toContain("Hello heading");
    expect(body.data.html).toContain("<table>");
    expect(body.data.html).not.toContain("<script>");
  });

  it("engine throws DOCKER_UNAVAILABLE mid-request → falls through to mode:'html' (test-plan #9)", async () => {
    await setup({ docxPdfEngine: stubEngine(true, { throwOnAvailable: true }) });
    await fsp.writeFile(path.join(tmp, "d.docx"), await buildDocx(DOCX_HEADING_TABLE));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=d.docx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.mode).toBe("html");
  });

  it("null-href hyperlink docx (html mode) → success:true, guard applied, no crash (test-plan #10)", async () => {
    await setup({ docxPdfEngine: stubEngine(false) });
    await fsp.writeFile(path.join(tmp, "d.docx"), await buildDocx(DOCX_NULL_HYPERLINK));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=d.docx`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.html).toContain("dangling link");
  });

  it("html over the byte cap → truncated:true (bounded-preview wiring, test-plan #11)", async () => {
    // Force the bounded-preview branch with a tiny html byte cap. The image
    // strip mechanics are covered by the office-preview unit test.
    await setup({ docxPdfEngine: stubEngine(false), officeCaps: { htmlByteCap: 1 } });
    await fsp.writeFile(path.join(tmp, "d.docx"), await buildDocx(DOCX_HEADING_TABLE));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=d.docx`,
    });
    expect(res.json().data.truncated).toBe(true);
  });

  it("corrupt / non-zip docx → {success:false}, no crash (test-plan #12)", async () => {
    await setup({ docxPdfEngine: stubEngine(false) });
    await fsp.writeFile(path.join(tmp, "bad.docx"), Buffer.from("PK\x03\x04not a real docx"));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=bad.docx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(false);
  });

  it("ext .pdf on render → HTTP 400 (test-plan #13)", async () => {
    await setup();
    await fsp.writeFile(path.join(tmp, "x.pdf"), Buffer.from("%PDF-1.4"));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=x.pdf`,
    });
    expect(res.statusCode).toBe(400);
  });

  it("size under cap → 200, over cap → 413 before read (BVA, test-plan #14)", async () => {
    await setup({ docxPdfEngine: stubEngine(false), officeCaps: { docxSizeCap: 100_000 } });
    // Under cap: a real (small) docx renders.
    await fsp.writeFile(path.join(tmp, "small.docx"), await buildDocx(DOCX_HEADING_TABLE));
    const under = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=small.docx`,
    });
    expect(under.statusCode).toBe(200);
    // Over cap: a 200 KB dummy .docx is rejected before any parse.
    await fsp.writeFile(path.join(tmp, "big.docx"), Buffer.alloc(200_000, 1));
    const over = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=big.docx`,
    });
    expect(over.statusCode).toBe(413);
  });

  it("traversal → 403 on render AND rendered-pdf (test-plan #15)", async () => {
    await setup({ docxPdfEngine: stubEngine(true) });
    const trav = encodeURIComponent("../../../etc/passwd.docx");
    const r1 = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=${trav}`,
    });
    expect(r1.statusCode).toBe(403);
    const r2 = await app.inject({
      method: "GET",
      url: `/api/file/rendered-pdf?cwd=${encodeURIComponent(tmp)}&path=${trav}`,
    });
    expect(r2.statusCode).toBe(403);
  });
});

describe("GET /api/file/render (pptx, engine-only PDF — design P1/P4)", () => {
  let app: FastifyInstance;
  let tmp: string;

  afterEach(async () => {
    if (app) await app.close();
    if (tmp) await fsp.rm(tmp, { recursive: true, force: true });
  });

  async function setup(office?: Parameters<typeof makeApp>[1]) {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "pptx-render-"));
    app = makeApp([tmp], office);
    await app.ready();
  }

  // The engine is stubbed, so any bytes named `.pptx` suffice (LibreOffice
  // never runs in the unit suite).
  const PPTX_BYTES = Buffer.from("PK\x03\x04 fake pptx zip");

  it("engine available → mode:'pdf'; /api/file/rendered-pdf streams application/pdf (test-plan #6.5)", async () => {
    await setup({ docxPdfEngine: stubEngine(true) });
    await fsp.writeFile(path.join(tmp, "deck.pptx"), PPTX_BYTES);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=deck.pptx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ success: true, data: { mode: "pdf" } });
    const pdf = await app.inject({
      method: "GET",
      url: `/api/file/rendered-pdf?cwd=${encodeURIComponent(tmp)}&path=deck.pptx`,
    });
    expect(pdf.statusCode).toBe(200);
    expect(pdf.headers["content-type"]).toBe("application/pdf");
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("engine unavailable → {success:false}, no in-process render, no crash (test-plan #6.6)", async () => {
    await setup({ docxPdfEngine: stubEngine(false) });
    await fsp.writeFile(path.join(tmp, "deck.pptx"), PPTX_BYTES);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=deck.pptx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(false);
  });

  it("engine throws DOCKER_UNAVAILABLE → {success:false}, no crash (test-plan #6.6)", async () => {
    await setup({ docxPdfEngine: stubEngine(true, { throwOnAvailable: true }) });
    await fsp.writeFile(path.join(tmp, "deck.pptx"), PPTX_BYTES);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=deck.pptx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(false);
  });

  it("ext .key → HTTP 400 (test-plan #6.7)", async () => {
    await setup({ docxPdfEngine: stubEngine(true) });
    await fsp.writeFile(path.join(tmp, "deck.key"), PPTX_BYTES);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=deck.key`,
    });
    expect(res.statusCode).toBe(400);
  });

  it("size > cap → HTTP 413 before convert (BVA, test-plan #6.8)", async () => {
    await setup({ docxPdfEngine: stubEngine(true), officeCaps: { pptxSizeCap: 100_000 } });
    await fsp.writeFile(path.join(tmp, "big.pptx"), Buffer.alloc(200_000, 1));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=big.pptx`,
    });
    expect(res.statusCode).toBe(413);
  });

  it("traversal → 403 on render AND rendered-pdf (test-plan #6.9)", async () => {
    await setup({ docxPdfEngine: stubEngine(true) });
    const trav = encodeURIComponent("../../../etc/passwd.pptx");
    const r1 = await app.inject({
      method: "GET",
      url: `/api/file/render?cwd=${encodeURIComponent(tmp)}&path=${trav}`,
    });
    expect(r1.statusCode).toBe(403);
    const r2 = await app.inject({
      method: "GET",
      url: `/api/file/rendered-pdf?cwd=${encodeURIComponent(tmp)}&path=${trav}`,
    });
    expect(r2.statusCode).toBe(403);
  });
});

describe("GET /api/file/sheet (xlsx/csv)", () => {
  let app: FastifyInstance;
  let tmp: string;

  afterEach(async () => {
    if (app) await app.close();
    if (tmp) await fsp.rm(tmp, { recursive: true, force: true });
  });

  async function setup(office?: Parameters<typeof makeApp>[1]) {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "sheet-"));
    app = makeApp([tmp], office);
    await app.ready();
  }

  it("multi-sheet xlsx → one entry per sheet, activeSheet=0 (test-plan #14)", async () => {
    await setup();
    const buf = xlsxBuf({ Alpha: [["a", "b"], [1, 2]], Beta: [["c"], [3]] });
    await fsp.writeFile(path.join(tmp, "book.xlsx"), buf);
    const res = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=book.xlsx`,
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.success).toBe(true);
    expect(body.data.sheets.map((s: any) => s.name)).toEqual(["Alpha", "Beta"]);
    expect(body.data.activeSheet).toBe(0);
  });

  it("row cap via limit → rows==cap, truncated, totalRows true (BVA, test-plan #15)", async () => {
    await setup();
    const body = [["h"], ...Array.from({ length: 12 }, (_, i) => [i])];
    await fsp.writeFile(path.join(tmp, "big.xlsx"), xlsxBuf({ S: body }));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=big.xlsx&limit=5`,
    });
    const s = res.json().data.sheets[0];
    expect(s.rows.length).toBe(5);
    expect(s.totalRows).toBe(12);
    expect(s.truncated).toBe(true);
  });

  it("CP1250 csv → accented chars decode, non-UTF-8 charset reported (test-plan #16)", async () => {
    await setup();
    const rows = ["nev;varos"];
    for (let i = 0; i < 40; i++) rows.push("Árvíztűrő;Győr Székesfehérvár");
    await fsp.writeFile(path.join(tmp, "hu.csv"), iconv.encode(`${rows.join("\n")}\n`, "windows-1250"));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=hu.csv`,
    });
    const body = res.json();
    expect(body.success).toBe(true);
    expect(JSON.stringify(body.data.sheets)).toContain("Árvíztűrő");
    expect(body.data.encoding).toBeDefined();
    expect(body.data.encoding).not.toBe("UTF-8");
  });

  it("password-protected / corrupt xlsx → {success:false}, no crash (test-plan #17)", async () => {
    await setup();
    await fsp.writeFile(path.join(tmp, "enc.xlsx"), Buffer.from("PK\x03\x04" + "g".repeat(60)));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=enc.xlsx`,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().success).toBe(false);
  });

  it("ext .txt → HTTP 400 (test-plan #18)", async () => {
    await setup();
    await fsp.writeFile(path.join(tmp, "x.txt"), "hi");
    const res = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=x.txt`,
    });
    expect(res.statusCode).toBe(400);
  });

  it("oversize → 413 before read (test-plan #19)", async () => {
    await setup({ officeCaps: { sheetSizeCap: 1000 } });
    await fsp.writeFile(path.join(tmp, "big.csv"), Buffer.alloc(5000, 65));
    const res = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=big.csv`,
    });
    expect(res.statusCode).toBe(413);
  });

  // E70 (change: harden-untrusted-content-ingestion): the size gate is the
  // pre-parse bound — exactly the cap passes, one byte over is refused before
  // the parser runs (no parsed payload in the body).
  it("size cap boundary: cap bytes → 200, cap+1 → 413 with no parsed rows (E70)", async () => {
    await setup({ officeCaps: { sheetSizeCap: 1000 } });
    const csv = (n: number) => "a,b\n" + "x,y\n".repeat(Math.ceil(n / 4)).slice(0, n - 4);
    await fsp.writeFile(path.join(tmp, "at.csv"), csv(1000));
    await fsp.writeFile(path.join(tmp, "over.csv"), csv(1001));
    expect((await fsp.stat(path.join(tmp, "at.csv"))).size).toBe(1000);
    expect((await fsp.stat(path.join(tmp, "over.csv"))).size).toBe(1001);
    const get = (f: string) =>
      app.inject({ method: "GET", url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=${f}` });
    const parseSpy = vi.spyOn(officePreviewModule, "parseSheet");
    const ok = await get("at.csv");
    expect(ok.statusCode).toBe(200);
    expect(ok.json().success).toBe(true);
    expect(parseSpy).toHaveBeenCalledTimes(1); // the spy does observe a real parse
    const over = await get("over.csv");
    expect(parseSpy).toHaveBeenCalledTimes(1); // cap+1 refused BEFORE the parser ran
    parseSpy.mockRestore();
    expect(over.statusCode).toBe(413);
    expect(Object.keys(over.json()).sort()).toEqual(["error", "success"]);
  });
});

describe("POST /api/diagram/render and Kroki resolution (test-plan #E1–#E7, #X1, #X2)", () => {
  it("resolution ladder decision table (test-plan #E1)", async () => {
    const { resolveKrokiEndpoint } = await import("@blackbelt-technology/pi-dashboard-shared/config.js");

    // All 8 combinations of {env set/unset} × {config url set/unset} × {allowRemote true/false}
    // 1. env set, config set, remote true -> env
    expect(resolveKrokiEndpoint({ url: "http://config:8000", allowRemote: true }, "http://env:8000")).toBe("http://env:8000");
    // 2. env set, config set, remote false -> env
    expect(resolveKrokiEndpoint({ url: "http://config:8000", allowRemote: false }, "http://env:8000")).toBe("http://env:8000");
    // 3. env set, config unset, remote true -> env
    expect(resolveKrokiEndpoint({ allowRemote: true }, "http://env:8000")).toBe("http://env:8000");
    // 4. env set, config unset, remote false -> env
    expect(resolveKrokiEndpoint({ allowRemote: false }, "http://env:8000")).toBe("http://env:8000");
    // 5. env unset, config set, remote true -> config
    expect(resolveKrokiEndpoint({ url: "http://config:8000", allowRemote: true }, undefined)).toBe("http://config:8000");
    // 6. env unset, config set, remote false -> config
    expect(resolveKrokiEndpoint({ url: "http://config:8000", allowRemote: false }, undefined)).toBe("http://config:8000");
    // 7. env unset, config unset, remote true -> https://kroki.io
    expect(resolveKrokiEndpoint({ allowRemote: true }, undefined)).toBe("https://kroki.io");
    // 8. env unset, config unset, remote false -> null (decline)
    expect(resolveKrokiEndpoint({ allowRemote: false }, undefined)).toBeNull();
  });

  it("request cannot choose endpoint (test-plan #E2)", async () => {
    const { renderDiagram, clearDiagramCache } = await import("../lib/diagram-render.js");
    clearDiagramCache();
    const calls: string[] = [];
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      calls.push(url);
      return { ok: true, text: async () => "<svg>mock</svg>" };
    });

    const res = await renderDiagram("plantuml", "@startuml\nA->B\n@enduml", {
      krokiConfig: { url: "http://allowed-host:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(res.success).toBe(true);
    expect(calls[0]).toContain("http://allowed-host:8000/plantuml/svg/");
  });

  it("happy path renders sanitized SVG via mock upstream (test-plan #E3)", async () => {
    const { renderDiagram, clearDiagramCache, encodeDiagramSource } = await import("../lib/diagram-render.js");
    clearDiagramCache();
    const dirtySvg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text onclick="evil()">hello</text></svg>';
    let calledUrl = "";
    const mockFetch = vi.fn().mockImplementation(async (url: string) => {
      calledUrl = url;
      return { ok: true, text: async () => dirtySvg };
    });

    const source = "@startuml\nBob -> Alice : hello\n@enduml";
    const res = await renderDiagram("plantuml", source, {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });

    expect(res.success).toBe(true);
    if (res.success) {
      expect(res.svg).not.toContain("<script>");
      expect(res.svg).not.toContain("onclick");
      expect(res.svg).toContain("<svg");
      expect(res.svg).toContain("hello");
    }
    const expectedPath = `/plantuml/svg/${encodeDiagramSource(source)}`;
    expect(calledUrl).toBe(`http://mock-kroki:8000${expectedPath}`);
  });

  it("type whitelist rejection: graphviz and garbage (test-plan #E4)", async () => {
    const { renderDiagram } = await import("../lib/diagram-render.js");
    const mockFetch = vi.fn();
    const res1 = await renderDiagram("graphviz", "digraph { a -> b }", {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(res1.success).toBe(false);
    if (!res1.success) {
      expect(res1.statusCode).toBe(400);
      expect(res1.code).toBe("bad_request");
    }
    const res2 = await renderDiagram("garbage", "whatever", {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(res2.success).toBe(false);
    if (!res2.success) {
      expect(res2.statusCode).toBe(400);
      expect(res2.code).toBe("bad_request");
    }
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("source size cap boundary (test-plan #E5)", async () => {
    const { renderDiagram, DIAGRAM_SOURCE_CAP } = await import("../lib/diagram-render.js");
    const mockFetch = vi.fn().mockResolvedValue({ ok: true, text: async () => "<svg></svg>" });

    const atCap = "a".repeat(DIAGRAM_SOURCE_CAP);
    const overCap = "a".repeat(DIAGRAM_SOURCE_CAP + 1);

    const resAt = await renderDiagram("plantuml", atCap, {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(resAt.success).toBe(true);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    const resOver = await renderDiagram("plantuml", overCap, {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(resOver.success).toBe(false);
    if (!resOver.success) {
      expect(resOver.statusCode).toBe(413);
    }
    expect(mockFetch).toHaveBeenCalledTimes(1); // not called again
  });

  it("cache hit and one-byte miss (test-plan #E6)", async () => {
    const { renderDiagram, clearDiagramCache } = await import("../lib/diagram-render.js");
    clearDiagramCache();
    let fetchCount = 0;
    const mockFetch = vi.fn().mockImplementation(async () => {
      fetchCount++;
      return { ok: true, text: async () => "<svg>rendered</svg>" };
    });

    const opts = {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    };

    // 1st render
    await renderDiagram("plantuml", "A -> B", opts);
    expect(fetchCount).toBe(1);

    // 2nd render (exact same source) -> cache hit
    await renderDiagram("plantuml", "A -> B", opts);
    expect(fetchCount).toBe(1);

    // 3rd render (one byte changed) -> cache miss, re-fetch
    await renderDiagram("plantuml", "A -> C", opts);
    expect(fetchCount).toBe(2);
  });

  it("cache key includes endpoint (test-plan #E7)", async () => {
    const { renderDiagram, clearDiagramCache } = await import("../lib/diagram-render.js");
    clearDiagramCache();
    let fetchCount = 0;
    const mockFetch = vi.fn().mockImplementation(async () => {
      fetchCount++;
      return { ok: true, text: async () => "<svg>rendered</svg>" };
    });

    const source = "A -> B";
    // Render with endpoint 1
    await renderDiagram("plantuml", source, {
      krokiConfig: { url: "http://endpoint-1:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(fetchCount).toBe(1);

    // Render same source with endpoint 2
    await renderDiagram("plantuml", source, {
      krokiConfig: { url: "http://endpoint-2:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    });
    expect(fetchCount).toBe(2);
  });

  it("upstream 500/refused degrades distinctly without cache pollution (test-plan #X1)", async () => {
    const { renderDiagram, clearDiagramCache } = await import("../lib/diagram-render.js");
    clearDiagramCache();
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 500,
      text: async () => "Internal Server Error",
    });

    const opts = {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      fetchFn: mockFetch as any,
    };

    const res = await renderDiagram("plantuml", "A -> B", opts);
    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.code).toBe("upstream_failure");
      expect(res.statusCode).toBe(502);
    }

    // A subsequent call should attempt fetch again (no cached error)
    mockFetch.mockResolvedValueOnce({ ok: true, text: async () => "<svg>recovered</svg>" });
    const retry = await renderDiagram("plantuml", "A -> B", opts);
    expect(retry.success).toBe(true);
  });

  it("hung upstream times out within abort timeout (test-plan #X2)", async () => {
    const { renderDiagram, clearDiagramCache } = await import("../lib/diagram-render.js");
    clearDiagramCache();

    const mockFetch = vi.fn().mockImplementation((_url: string, init?: { signal?: AbortSignal }) => {
      return new Promise((_resolve, reject) => {
        if (init?.signal) {
          init.signal.addEventListener("abort", () => {
            reject(new Error("The operation was aborted"));
          });
        }
      });
    });

    const res = await renderDiagram("plantuml", "A -> B", {
      krokiConfig: { url: "http://mock-kroki:8000", allowRemote: false },
      timeoutMs: 50, // fast timeout for test
      fetchFn: mockFetch as any,
    });

    expect(res.success).toBe(false);
    if (!res.success) {
      expect(res.code).toBe("upstream_failure");
      expect(res.error).toContain("aborted");
    }
  });

  it("route POST /api/diagram/render integration", async () => {
    const app = Fastify({ logger: false });
    const { registerFileRoutes } = await import("../routes/file-routes.js");
    registerFileRoutes(app, {
      sessionManager: { listAll: () => [] } as any,
      preferencesStore: {} as any,
      networkGuard: async () => {},
    });

    // 1. Missing type/source
    const badReq = await app.inject({
      method: "POST",
      url: "/api/diagram/render",
      payload: {},
    });
    expect(badReq.statusCode).toBe(400);

    // 2. Unsupported type
    const unsupp = await app.inject({
      method: "POST",
      url: "/api/diagram/render",
      payload: { type: "graphviz", source: "digraph {}" },
    });
    expect(unsupp.statusCode).toBe(400);

    // 3. No endpoint configured -> 503 unavailable
    const origKrokiUrl = process.env.KROKI_URL;
    delete process.env.KROKI_URL;
    try {
      const unavail = await app.inject({
        method: "POST",
        url: "/api/diagram/render",
        payload: { type: "plantuml", source: "@startuml\nA->B\n@enduml" },
      });
      expect(unavail.statusCode).toBe(503);
      const json = unavail.json();
      expect(json.success).toBe(false);
      expect(json.code).toBe("unavailable");
    } finally {
      if (origKrokiUrl !== undefined) process.env.KROKI_URL = origKrokiUrl;
    }
  });
});

/**
 * Task 9b.6 / test-plan E25 (design D7): `gateFilePath` and `gateOfficeFile`
 * return an INTERNAL `{ code, error }` failure, which the route converts via
 * `denialBody`. The wire must carry `{ success: false, error }` with the gate's
 * status — the internal `code` key must never reach the client, or the two
 * shapes would have merged into one and the pre-existing contract would have
 * changed.
 */
describe("gate refusals never leak their internal numeric `code` to the wire (test-plan #E25)", () => {
  let app: FastifyInstance;
  let tmp: string;

  beforeEach(async () => {
    tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "gate-wire-"));
    app = makeApp([tmp]);
    await app.ready();
  });

  afterEach(async () => {
    await app.close();
    await fsp.rm(tmp, { recursive: true, force: true });
  });

  it("gateOfficeFile keeps { success, error } at both its 400 and its 403", async () => {
    const badExt = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent(tmp)}&path=${encodeURIComponent(
        path.join(tmp, "x.txt"),
      )}`,
    });
    expect(badExt.statusCode).toBe(400);
    expect(badExt.json()).toMatchObject({
      success: false,
      error: "renderer not supported for extension",
    });
    expect(badExt.json()).not.toHaveProperty("code");

    const unknownCwd = await app.inject({
      method: "GET",
      url: `/api/file/sheet?cwd=${encodeURIComponent("/nope")}&path=${encodeURIComponent(
        "/nope/x.csv",
      )}`,
    });
    expect(unknownCwd.statusCode).toBe(403);
    expect(unknownCwd.json()).toMatchObject({ success: false, error: "unknown session path" });
    // Only the admission wire code string may appear — never the internal numeric status `code`.
    expect(unknownCwd.json().code).toBe("cwd_unknown");
  });

  it("gateFilePath keeps { success, error } on the EML route", async () => {
    const res = await app.inject({
      method: "GET",
      url: `/api/file/eml?cwd=${encodeURIComponent("/nope")}&path=${encodeURIComponent(
        "/nope/x.eml",
      )}`,
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ success: false, error: "unknown session path" });
    expect(res.json().code).toBe("cwd_unknown");
  });
});
