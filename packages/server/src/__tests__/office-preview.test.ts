/**
 * Unit tests for the office-preview pure helpers + sheet parser.
 * See change: render-office-previews.
 */

import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { OFFICE_SIZE_CAPS } from "@blackbelt-technology/pi-dashboard-shared/file-kind.js";
import Fastify, { type FastifyInstance } from "fastify";
import iconv from "iconv-lite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as XLSX from "../../vendor/xlsx/xlsx.mjs";
import { ContainmentBindingRefused } from "../lib/dashboard-state-guard.js";
import {
  applyImageCap,
  type DocxPdfEngine,
  hyperlinkGuard,
  OFFICE_CAPS,
  parseSheet,
  pdfCachePath,
  pickCsvEncoding,
  resolveRowLimit,
} from "../lib/office-preview.js";
import { registerFileRoutes } from "../routes/file-routes.js";

describe("hyperlinkGuard (design D2)", () => {
  it("sets href='' on a hyperlink with null href AND null anchor", () => {
    const doc = { children: [{ type: "hyperlink", href: null, anchor: null, children: [] }] };
    hyperlinkGuard(doc);
    expect((doc.children[0] as any).href).toBe("");
  });

  it("leaves a hyperlink with a real href untouched", () => {
    const doc = { children: [{ type: "hyperlink", href: "http://x", anchor: null }] };
    hyperlinkGuard(doc);
    expect((doc.children[0] as any).href).toBe("http://x");
  });

  it("leaves an internal-anchor hyperlink untouched", () => {
    const doc = { children: [{ type: "hyperlink", href: null, anchor: "sec1" }] };
    hyperlinkGuard(doc);
    expect((doc.children[0] as any).href).toBeNull();
  });

  it("walks nested children", () => {
    const doc = {
      children: [{ type: "paragraph", children: [{ type: "hyperlink", href: null, anchor: null }] }],
    };
    hyperlinkGuard(doc);
    expect((doc.children[0] as any).children[0].href).toBe("");
  });
});

describe("applyImageCap (design D3)", () => {
  const caps = { imageCap: 20, htmlByteCap: 2 * 1024 * 1024 };

  it("keeps html unchanged under both caps", () => {
    const html = "<p>hi</p><img src='data:image/png;base64,AAAA'>";
    const out = applyImageCap(html, 1, caps);
    expect(out.truncated).toBe(false);
    expect(out.html).toBe(html);
  });

  it("strips images when image count exceeds the cap", () => {
    const html = "<p>x</p>" + "<img src='data:image/png;base64,AAAA'>".repeat(25);
    const out = applyImageCap(html, 25, caps);
    expect(out.truncated).toBe(true);
    expect(out.html).not.toContain("<img");
    expect(out.html).toContain("preview-image-placeholder");
  });

  it("strips images when serialized html exceeds the byte cap", () => {
    // A single but huge base64 image trips the byte cap even though the image
    // COUNT is under the image cap. Stripping removes the base64 payload so it
    // never reaches the browser.
    const big = `<img src='data:image/png;base64,${"A".repeat(4000)}'>`;
    const html = `<p>x</p>${big}`;
    const out = applyImageCap(html, 1, { imageCap: 20, htmlByteCap: 2048 });
    expect(out.truncated).toBe(true);
    expect(out.html).not.toContain("<img");
    expect(out.html).not.toContain("data:image");
    expect(Buffer.byteLength(out.html, "utf8")).toBeLessThan(Buffer.byteLength(html, "utf8"));
  });
});

describe("resolveRowLimit", () => {
  it("defaults to rowCap when unset/invalid", () => {
    expect(resolveRowLimit(undefined, OFFICE_CAPS)).toBe(OFFICE_CAPS.rowCap);
    expect(resolveRowLimit(0, OFFICE_CAPS)).toBe(OFFICE_CAPS.rowCap);
    expect(resolveRowLimit(-5, OFFICE_CAPS)).toBe(OFFICE_CAPS.rowCap);
    expect(resolveRowLimit(Number.NaN, OFFICE_CAPS)).toBe(OFFICE_CAPS.rowCap);
  });
  it("clamps to rowCapMax", () => {
    expect(resolveRowLimit(999999, OFFICE_CAPS)).toBe(OFFICE_CAPS.rowCapMax);
    expect(resolveRowLimit(50, OFFICE_CAPS)).toBe(50);
  });
});

describe("pdfCachePath", () => {
  it("is deterministic on path+mtime+size and changes when any varies", () => {
    const a = pdfCachePath("/x/a.docx", 100, 10);
    expect(a).toBe(pdfCachePath("/x/a.docx", 100, 10));
    expect(a).not.toBe(pdfCachePath("/x/a.docx", 101, 10));
    expect(a).not.toBe(pdfCachePath("/x/a.docx", 100, 11));
    expect(a.endsWith(".pdf")).toBe(true);
  });
});

function xlsxBuffer(sheets: Record<string, unknown[][]>): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, aoa] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), name);
  }
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

describe("pickCsvEncoding (design D6)", () => {
  it("prefers a competitive Latin-2 candidate over a Latin-1 top pick", () => {
    expect(
      pickCsvEncoding([
        { name: "ISO-8859-1", confidence: 10 },
        { name: "ISO-8859-2", confidence: 9 },
      ]),
    ).toBe("ISO-8859-2");
  });
  it("keeps Latin-1 when no Latin-2 candidate is competitive", () => {
    expect(
      pickCsvEncoding([
        { name: "ISO-8859-1", confidence: 30 },
        { name: "ISO-8859-2", confidence: 5 },
      ]),
    ).toBe("ISO-8859-1");
  });
  it("returns the top pick when it is not Latin-1", () => {
    expect(pickCsvEncoding([{ name: "UTF-8", confidence: 50 }])).toBe("UTF-8");
  });
  it("defaults to UTF-8 on an empty ranking", () => {
    expect(pickCsvEncoding([])).toBe("UTF-8");
  });
});

describe("parseSheet — xlsx", () => {
  it("returns one entry per sheet with activeSheet=0 (test-plan #14)", async () => {
    const buf = xlsxBuffer({
      Alpha: [["a", "b"], [1, 2]],
      Beta: [["c"], [3]],
    });
    const res = await parseSheet(buf, ".xlsx", { rowLimit: 500, colCap: 100 });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.sheets.map((s) => s.name)).toEqual(["Alpha", "Beta"]);
    expect(res.activeSheet).toBe(0);
    expect(res.sheets[0].header).toEqual(["a", "b"]);
  });

  it("bounds rows to the cap, reports true total + truncated (BVA, test-plan #15)", async () => {
    const body = Array.from({ length: 12 }, (_, i) => [i]);
    const buf = xlsxBuffer({ S: [["h"], ...body] });
    const res = await parseSheet(buf, ".xlsx", { rowLimit: 5, colCap: 100 });
    expect(res.success).toBe(true);
    if (!res.success) return;
    expect(res.sheets[0].rows.length).toBe(5);
    expect(res.sheets[0].totalRows).toBe(12);
    expect(res.sheets[0].truncated).toBe(true);
  });

  it("corrupt (truncated zip) buffer → success:false, no throw", async () => {
    const valid = xlsxBuffer({ S: [["a"], [1]] });
    const res = await parseSheet(valid.subarray(0, 40), ".xlsx", {
      rowLimit: 500,
      colCap: 100,
    });
    expect(res.success).toBe(false);
  });

  it("password-protected / encrypted buffer → success:false, no throw (test-plan #17)", async () => {
    const encrypted = Buffer.from(`PK\x03\x04${"g".repeat(60)}`);
    const res = await parseSheet(encrypted, ".xlsx", { rowLimit: 500, colCap: 100 });
    expect(res.success).toBe(false);
  });
});

describe("parseSheet — csv encoding (design D6, test-plan #16)", () => {
  it("decodes a non-UTF-8 (CP1250) csv and reports a charset", async () => {
    // Representative Hungarian CSV. A one-line sample is too short for any
    // statistical detector to disambiguate the Latin-2 family; ő/ű share code
    // points across ISO-8859-2 and windows-1250, so either label decodes the
    // double-acute vowels correctly — the real D6 requirement.
    const rows = ["nev;varos"];
    for (let i = 0; i < 40; i++) {
      rows.push("Árvíztűrő tükörfúrógép;Magyarország Győr Székesfehérvár őrület");
    }
    const buf = iconv.encode(`${rows.join("\n")}\n`, "windows-1250");
    const res = await parseSheet(buf, ".csv", { rowLimit: 500, colCap: 100 });
    expect(res.success).toBe(true);
    if (!res.success) return;
    // Accented chars — including the ő/ű double-acute vowels — survive.
    const flat = JSON.stringify(res.sheets);
    expect(flat).toContain("Árvíztűrő");
    expect(flat).toContain("Győr");
    // A Central-European (Latin-2 family) charset is reported, not UTF-8.
    expect(res.encoding).toBeDefined();
    expect(/8859-2|1250/.test(res.encoding ?? "")).toBe(true);
  });
});

describe("untrusted-content-ingestion: spreadsheet parser + caps (change: harden-untrusted-content-ingestion)", () => {
  it("E71 patched parser in use: resolved xlsx >= 0.20.2 (CVE-2023-30533, CVE-2024-22363)", () => {
    // `xlsx` 0.20.x does not export ./package.json; the loaded module reports its own version.
    const version = XLSX.version;
    const [maj, min, pat] = version.split(".").map(Number);
    const ok = maj > 0 || min > 20 || (min === 20 && pat >= 2);
    expect(ok, `xlsx ${version}`).toBe(true);
  });

  it("E72 server OFFICE_CAPS size fields read from the shared OFFICE_SIZE_CAPS", () => {
    expect(OFFICE_CAPS.docxSizeCap).toBe(OFFICE_SIZE_CAPS.docx);
    expect(OFFICE_CAPS.pptxSizeCap).toBe(OFFICE_SIZE_CAPS.pptx);
    expect(OFFICE_CAPS.sheetSizeCap).toBe(OFFICE_SIZE_CAPS.sheet);
  });
});

// ── decided-real binding at the route (change: close-local-listener-and-egress-gaps, D2) ──────────

describe("office routes bind the converter + fallback read to the decided real path", () => {
  const MARKER = "OUTSIDE-SECRET-MARKER-77c1";
  const q = encodeURIComponent;
  let app: FastifyInstance;
  let base: string;
  let cwd: string;
  let outside: string;
  let converted: { real: string; out: string }[];
  let behaviour: (real: string, out: string, call: number) => Promise<void>;
  let availableImpl: () => Promise<boolean>;

  const engine: DocxPdfEngine = {
    available: () => availableImpl(),
    async toPdf(real, out) {
      converted.push({ real, out });
      await behaviour(real, out, converted.length);
    },
  };
  const okPdf = async (_real: string, out: string) => {
    await fsp.writeFile(out, "%PDF-1.4 clean");
  };
  /** Replace `target` with a different inode (new file first, then rename over: the old inode is still live). */
  const swapInode = async (target: string, content = "swapped-in-different-file") => {
    const next = `${target}.next`;
    await fsp.writeFile(next, content);
    await fsp.rename(next, target);
  };
  const render = (p: string) => app.inject({ method: "GET", url: `/api/file/render?cwd=${q(cwd)}&path=${q(p)}` });
  const pdf = (p: string) => app.inject({ method: "GET", url: `/api/file/rendered-pdf?cwd=${q(cwd)}&path=${q(p)}` });
  const exists = (p: string) =>
    fsp.access(p).then(
      () => true,
      () => false,
    );
  const cachePathOf = async (rel: string) => {
    const real = await fsp.realpath(path.join(cwd, rel));
    const st = await fsp.stat(real);
    return pdfCachePath(real, st.mtimeMs, st.size);
  };

  beforeEach(async () => {
    base = await fsp.realpath(await fsp.mkdtemp(path.join(os.tmpdir(), "office-bind-")));
    cwd = path.join(base, "cwd");
    outside = path.join(base, "outside");
    await fsp.mkdir(cwd);
    await fsp.mkdir(outside);
    await fsp.writeFile(path.join(outside, "secret.docx"), MARKER);
    await fsp.writeFile(path.join(cwd, "a.docx"), "docx-a");
    await fsp.writeFile(path.join(cwd, "real.docx"), "docx-real");
    await fsp.symlink(path.join(cwd, "real.docx"), path.join(cwd, "l.docx"));
    await fsp.writeFile(path.join(cwd, "deck.pptx"), "pptx-deck");
    converted = [];
    behaviour = okPdf;
    availableImpl = async () => true;
    app = Fastify({ logger: false });
    registerFileRoutes(app, {
      sessionManager: { listAll: () => [{ cwd }] } as never,
      preferencesStore: { getPinnedDirectories: () => [] } as never,
      networkGuard: async () => undefined,
      docxPdfEngine: engine,
    } as never);
    await app.ready();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    await fsp.rm(base, { recursive: true, force: true });
  });

  it("T.40 toPdf receives the decided real path; two links to one file share one cache entry and one conversion", async () => {
    const real = path.join(cwd, "real.docx");
    expect((await pdf("a.docx")).statusCode).toBe(200);
    expect(converted[0].real).toBe(path.join(cwd, "a.docx"));
    expect((await pdf("l.docx")).statusCode).toBe(200);
    expect(converted).toHaveLength(2);
    expect(converted[1].real).toBe(real); // the link's decided real, never the link path
    // `real.docx` itself: same decided real as `l.docx` → cache hit, no third conversion
    const direct = await pdf("real.docx");
    expect(direct.statusCode).toBe(200);
    expect(converted).toHaveLength(2);
    expect(direct.rawPayload.toString()).toContain("%PDF");
    const st = await fsp.stat(real);
    const key = pdfCachePath(real, st.mtimeMs, st.size);
    expect(converted[1].out.startsWith(key.replace(/\.pdf$/, ""))).toBe(true); // keyed on the decided real
    expect(await exists(key)).toBe(true);
  });

  it("T.153 inode swapped during conversion: output deleted, no cache entry, 403, no PDF byte streamed", async () => {
    const key = await cachePathOf("a.docx");
    behaviour = async (real, out) => {
      await fsp.writeFile(out, "%PDF-POISON");
      await swapInode(real);
    };
    const res = await pdf("a.docx");
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ success: false, error: "path outside working directory" });
    expect(res.rawPayload.toString()).not.toContain("%PDF");
    expect(await exists(converted[0].out)).toBe(false);
    expect(await exists(key)).toBe(false);
  });

  it("T.154 a different dev (same ino) after conversion discards like an inode swap", async () => {
    const key = await cachePathOf("a.docx");
    behaviour = async (real, out) => {
      await fsp.writeFile(out, "%PDF-POISON");
      const realLstat = fsp.lstat.bind(fsp);
      vi.spyOn(fsp, "lstat").mockImplementation((async (p: Parameters<typeof fsp.lstat>[0], ...rest: unknown[]) => {
        const st = await (realLstat as (...a: unknown[]) => Promise<import("node:fs").Stats>)(p, ...rest);
        if (p === real) st.dev += 1;
        return st;
      }) as typeof fsp.lstat);
    };
    const res = await pdf("a.docx");
    vi.restoreAllMocks();
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ success: false, error: "path outside working directory" });
    expect(res.rawPayload.toString()).not.toContain("%PDF");
    expect(await exists(converted[0].out)).toBe(false);
    expect(await exists(key)).toBe(false);
  });

  it("T.155 converter unavailable, a.docx replaced by a link to an outside file before the fallback read: 403, nothing rendered", async () => {
    availableImpl = async () => {
      const link = path.join(cwd, "a.docx.lnk");
      await fsp.symlink(path.join(outside, "secret.docx"), link);
      await fsp.rename(link, path.join(cwd, "a.docx"));
      return false;
    };
    const res = await render("a.docx");
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ success: false, error: "path outside working directory" });
    expect(res.body).not.toContain(MARKER);
    expect(res.body).not.toContain("html");
  });

  it.each([
    ["a.docx", "docx"],
    ["deck.pptx", "pptx"],
  ])("T.156 render of an admitted %s whose (dev,ino) changes in conversion: 403, no cache entry, later rendered-pdf never streams poison", async (rel) => {
    const key = await cachePathOf(rel);
    let first = true;
    behaviour = async (real, out) => {
      if (first) {
        first = false;
        await fsp.writeFile(out, "%PDF-POISON");
        await swapInode(real);
      } else {
        await okPdf(real, out);
      }
    };
    const res = await render(rel);
    expect(res.statusCode).toBe(403);
    expect(res.json()).toEqual({ success: false, error: "path outside working directory" });
    expect(await exists(converted[0].out)).toBe(false);
    expect(await exists(key)).toBe(false);
    const later = await pdf(rel);
    expect(later.rawPayload.toString()).not.toContain("POISON");
    expect([200, 403]).toContain(later.statusCode);
    if (later.statusCode === 200) expect(converted).toHaveLength(2); // re-converted, not served from a cache
  });

  describe("T.157 ContainmentBindingRefused thrown from inside the renderers maps to 403", () => {
    const cases: [string, string, () => void][] = [
      ["render docx, toPdf throws", "/api/file/render?path=a.docx", () => {
        behaviour = async () => {
          throw new ContainmentBindingRefused();
        };
      }],
      ["render docx, available() throws", "/api/file/render?path=a.docx", () => {
        availableImpl = async () => {
          throw new ContainmentBindingRefused();
        };
      }],
      ["render pptx, toPdf throws", "/api/file/render?path=deck.pptx", () => {
        behaviour = async () => {
          throw new ContainmentBindingRefused();
        };
      }],
      ["render pptx, available() throws", "/api/file/render?path=deck.pptx", () => {
        availableImpl = async () => {
          throw new ContainmentBindingRefused();
        };
      }],
      ["rendered-pdf, toPdf throws", "/api/file/rendered-pdf?path=a.docx", () => {
        behaviour = async () => {
          throw new ContainmentBindingRefused();
        };
      }],
    ];
    it.each(cases)("%s", async (_name, route, arrange) => {
      arrange();
      const [url, qs] = route.split("?");
      const res = await app.inject({ method: "GET", url: `${url}?cwd=${q(cwd)}&${qs}` });
      expect(res.statusCode).toBe(403);
      expect(res.json()).toMatchObject({ success: false, error: "path outside working directory" });
      expect(res.body).not.toContain('"mode"');
    });
  });

  it("T.158 the discard of the swapped output fails (EPERM): still 403, not streamed, no cache entry", async () => {
    const key = await cachePathOf("a.docx");
    behaviour = async (real, out) => {
      await fsp.writeFile(out, "%PDF-POISON");
      await swapInode(real);
      const eperm = () => Promise.reject(Object.assign(new Error("EPERM: operation not permitted"), { code: "EPERM" }));
      vi.spyOn(fsp, "rm").mockImplementation(eperm);
      vi.spyOn(fsp, "unlink").mockImplementation(eperm);
    };
    const res = await pdf("a.docx");
    vi.restoreAllMocks();
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ success: false, error: "path outside working directory" });
    expect(res.rawPayload.toString()).not.toContain("%PDF");
    expect(await exists(key)).toBe(false); // nothing ever published at the cache path
    // …and the leftover cannot be served by a later request for the same (swapped) file
    behaviour = okPdf;
    const again = await pdf("a.docx");
    expect(again.rawPayload.toString()).not.toContain("POISON");
  });
});
