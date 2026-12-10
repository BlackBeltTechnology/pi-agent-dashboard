// @vitest-environment node
/**
 * End-to-end test of the capture builder (`capture/run.ts`) in REAL Chromium against a stand-in dashboard
 * (a tiny HTTP server serving a page that carries every `data-tour` anchor). It proves the builder's own
 * contract: theme + language are in storage BEFORE the page loads, the clock is frozen at the anchor, the
 * manifest's network stub overrides the server, masks are painted over secrets in the OUTPUT, crops follow the
 * anchor, WebP files land at `{lang}/{light|dark}/{id}.webp`, plugin-gated shots are skipped with a reason, and
 * one failing shot never replaces its previous file.
 *
 * It does NOT prove the real dashboard's selectors/routes (that needs the docker harness: `orchestrate.mjs`,
 * CI job `ci-welcome-shots.yml`). Self-skips when no Chromium is installed.
 * @structural-pin reads written WebP bytes (RIFF/WEBP header) and decoded pixels; no source text is asserted.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CaptureOptions } from "../../capture/capture-core";
import { acquireBrowser, runCapture } from "../../capture/run";
import { TOUR_ANCHORS } from "../../src/tour-anchors";

async function chromiumAvailable(): Promise<boolean> {
  try {
    const b = await chromium.launch();
    await b.close();
    return true;
  } catch {
    return false;
  }
}
const hasChromium = await chromiumAvailable();
const ANCHOR = Date.UTC(2026, 5, 20, 10, 0, 0);

/** One anchor element. Session cards carry the fixture session names the manifest selects them by (`:has-text`). */
function render(anchor: string): string {
  if (anchor === "pairing-dialog") return `<div id="pairing" data-tour="${anchor}">pending: <span id="pend"></span></div>`;
  if (anchor === "F-session-card") return ["add-session-store", "welcome-live"].map((n) => `<div data-tour="${anchor}">${n}</div>`).join("\n");
  return `<div data-tour="${anchor}">${anchor}</div>`;
}

const PAGE = (anchors: readonly string[]) => `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;font:14px sans-serif;background:#fff;color:#000}
  @media (prefers-color-scheme: dark){body{background:#111;color:#eee}}
  [data-tour]{min-height:24px;border-bottom:1px solid #ccc;padding:2px 8px}
  #secret{position:absolute;left:100px;top:100px;width:200px;height:40px;background:#f00;border:0}
  #pairing{width:300px;height:120px;background:#0a0;color:#fff}
</style></head><body>
<div data-testid="header-app-bar">bar</div>
<input id="secret" type="password" value="sk-live-do-not-leak">
${anchors.map(render).join("\n")}
<script>
  const q = new URLSearchParams({
    theme: localStorage.getItem("dashboard:theme") || "",
    lang: localStorage.getItem("pi-dashboard-language") || "",
    now: String(Date.now()),
    scheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
    path: location.pathname,
  });
  fetch("/api/pair/pending").then((r) => r.json()).then((j) => {
    const first = (j.data || [])[0] || {};
    q.set("pending", first.pendingId || "none");
    q.set("created", String(first.createdAt || ""));
    document.getElementById("pend") && (document.getElementById("pend").textContent = first.pendingId || "none");
  }).catch(() => q.set("pending", "error")).finally(() => fetch("/__probe?" + q));
</script></body></html>`;

let server: Server;
let baseUrl: string;
let tmp: string;
const probes: URLSearchParams[] = [];
let plugins: string[] = ["goal"];
let anchorsOnPage: readonly string[] = TOUR_ANCHORS;

beforeAll(async () => {
  if (!hasChromium) return;
  tmp = mkdtempSync(path.join(tmpdir(), "welcome-capture-"));
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    if (url.pathname === "/__probe") {
      probes.push(url.searchParams);
      res.writeHead(204).end();
    } else if (url.pathname === "/api/plugins") {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ plugins: plugins.map((id) => ({ id, status: { loaded: true } })) }));
    } else if (url.pathname === "/api/pair/pending") {
      res.writeHead(404, { "content-type": "application/json" }).end('{"success":false}');
    } else {
      res.writeHead(200, { "content-type": "text/html" }).end(PAGE(anchorsOnPage));
    }
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  if (server) await new Promise((r) => server.close(r));
  if (tmp) rmSync(tmp, { recursive: true, force: true });
});

const opts = (over: Partial<CaptureOptions>): CaptureOptions => ({
  baseUrl,
  outDir: path.join(tmp, "shots"),
  langs: ["en"],
  modes: ["light", "dark"],
  only: [],
  project: "/fixtures/sample-git",
  anchorMs: ANCHOR,
  json: false,
  summaryFile: undefined,
  detect: false,
  ...over,
});

async function decode(page: Page, file: string): Promise<{ width: number; height: number; pixel: (x: number, y: number) => number[] }> {
  const b64 = readFileSync(file).toString("base64");
  const r = await page.evaluate(async (data: string) => {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const bmp = await createImageBitmap(new Blob([bytes]));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx?.drawImage(bmp, 0, 0);
    const d = ctx?.getImageData(0, 0, bmp.width, bmp.height);
    return { width: bmp.width, height: bmp.height, data: Array.from(d?.data ?? []) };
  }, b64);
  return { width: r.width, height: r.height, pixel: (x, y) => r.data.slice((y * r.width + x) * 4, (y * r.width + x) * 4 + 4) };
}

describe.skipIf(!hasChromium)("capture builder in real Chromium", () => {
  describe("full run (en + hu, light + dark)", () => {
    let outcome: Awaited<ReturnType<typeof runCapture>>;

    beforeAll(async () => {
      probes.length = 0;
      plugins = ["goal"];
      outcome = await runCapture(opts({ langs: ["en", "hu"], only: ["anatomy", "pairing-dialog", "goals-board", "automations-board"] }), () => {});
    }, 120_000);

    it("writes WebP at {lang}/{mode}/{id}.webp; the plugin-gated shot is skipped with a reason", () => {
      expect(outcome.ok).toBe(true);
      if (!outcome.ok) return;
      const s = outcome.summary;
      // 3 runnable ids × 2 langs × 2 modes produced; the plugin-gated one is skipped.
      expect([s.produced, s.failed, s.skipped]).toEqual([12, 0, 4]);
      const skipped = s.results.filter((r) => r.status === "skipped");
      expect(skipped.map((r) => r.status === "skipped" && `${r.id}:${r.reason}`)).toEqual(Array(4).fill("automations-board:requires-plugin"));
      for (const lang of ["en", "hu"]) {
        for (const mode of ["light", "dark"]) {
          for (const id of ["anatomy", "pairing-dialog", "goals-board"]) {
            const bytes = readFileSync(path.join(tmp, "shots", lang, mode, `${id}.webp`));
            expect(bytes.subarray(0, 4).toString("latin1")).toBe("RIFF");
            expect(bytes.subarray(8, 12).toString("latin1")).toBe("WEBP");
          }
        }
      }
    });

    it("sets theme + language before load, freezes the clock at the anchor, matches prefers-color-scheme", () => {
      for (const lang of ["en", "hu"]) {
        for (const mode of ["light", "dark"]) {
          const p = probes.find((q) => q.get("lang") === lang && q.get("theme") === mode && q.get("path") === "/");
          expect(p, `${lang}/${mode} probe`).toBeDefined();
          expect([p?.get("now"), p?.get("scheme")]).toEqual([String(ANCHOR), mode]);
        }
      }
    });

    it("applies the manifest's network stub over the server's answer ($now resolved) and expands {project}", () => {
      expect(probes.find((q) => q.get("pending") === "welcome-demo")?.get("created")).toBe(String(ANCHOR));
      expect(probes.some((q) => (q.get("path") ?? "").startsWith("/folder/") && !(q.get("path") ?? "").includes("{"))).toBe(true);
    });

    it("paints the mask over a secret in the OUTPUT and crops to the anchor", async () => {
      const browser = await chromium.launch();
      try {
        const page = await (await browser.newContext()).newPage();
        // Whole-viewport shot: 1440×900 and the password field is painted over (not the red the page drew).
        const full = await decode(page, path.join(tmp, "shots", "en", "light", "anatomy.webp"));
        expect([full.width, full.height]).toEqual([1440, 900]);
        const [r, g, b] = full.pixel(200, 120) as [number, number, number];
        expect(Math.abs(r - 0x7a) + Math.abs(g - 0x7a) + Math.abs(b - 0x7a)).toBeLessThan(40);
        // Crop: the pairing-dialog shot is the element's box (300×120 + the anchor style's padding and border), not the viewport.
        const crop = await decode(page, path.join(tmp, "shots", "en", "dark", "pairing-dialog.webp"));
        expect([crop.width, crop.height]).toEqual([316, 125]);
      } finally {
        await browser.close();
      }
    });
  });

  it("a failing shot is reported, never throws, and leaves the previous file untouched", async () => {
    anchorsOnPage = TOUR_ANCHORS.filter((a) => a !== "K-composer-status");
    const target = path.join(tmp, "stale", "en", "dark", "composer-status.webp");
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "previous");
    try {
      const out = await runCapture(opts({ outDir: path.join(tmp, "stale"), modes: ["dark"], only: ["composer-status", "anatomy"] }), () => {}, { anchorTimeoutMs: 800 });
      expect(out.ok).toBe(true);
      if (!out.ok) return;
      expect(out.summary).toMatchObject({ produced: 1, failed: 1 });
      expect(out.summary.results.find((r) => r.status === "failed")).toMatchObject({ id: "composer-status", error: expect.stringContaining("Timeout") });
      expect(readFileSync(target, "utf8")).toBe("previous");
    } finally {
      anchorsOnPage = TOUR_ANCHORS;
    }
  }, 60_000);

  it("runtime mode (no fixture project) skips {project} entries instead of failing them", async () => {
    const out = await runCapture(opts({ outDir: path.join(tmp, "rt"), project: undefined, modes: ["dark"], only: ["openspec-board", "anatomy"] }), () => {});
    expect(out.ok && out.summary).toMatchObject({ produced: 1, skipped: 1, failed: 0 });
  }, 60_000);

  it("acquireBrowser reports a launchable driver", async () => {
    const got = await acquireBrowser();
    expect(got.ok).toBe(true);
    if (got.ok) await got.browser.close();
  });
});
