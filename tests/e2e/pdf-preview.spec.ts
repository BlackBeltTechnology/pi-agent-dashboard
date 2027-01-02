import type { Page, Route } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { cspHeaders } from "./helpers/csp-strict.js";
import { spawnFreshGitSession } from "./helpers/index.js";
import { pixelDiff } from "./helpers/trusted-types.js";

/**
 * L3 — PDF preview on pdf.js 6 (change: upgrade-pdfjs-6; test-plan #F1–#F6).
 *
 * A worker takes its CSP from its own response, so a route on the pdf.js worker decides the
 * policy mode: it finds the strict policy of that same response, whichever header carries it,
 * and sends it as the enforcing or as the report-only header, without its `report-uri` (nothing
 * reaches the shared counters). Works in a `report` and in an `enforce` harness. A page
 * listener does not see worker violations, so the recorder runs in front of the worker code.
 */

test.use({ serviceWorkers: "block" });

/** `no-wasm`: the strict policy enforced without `'wasm-unsafe-eval'`, as behind a proxy with a stricter policy. */
type Mode = "enforce" | "report" | "no-wasm";

/** `share`: allowed non-white part of the first page canvas. A missing decoder gives 0, or 0.95 for CCITT. */
interface Sample {
  file: string;
  share: [min: number, max: number];
  /** `script-src wasm-eval` events of the worker per opening where the policy refuses WebAssembly. */
  refusals: number;
  decoder?: "jbig2" | "openjpeg";
}

const SAMPLES: Sample[] = [
  { file: "bitmap-halftone.pdf", share: [0.05, 0.1], refusals: 1, decoder: "jbig2" },
  { file: "ccitt_EndOfBlock_false.pdf", share: [0.55, 0.75], refusals: 1, decoder: "jbig2" },
  { file: "bug_jpx.pdf", share: [0.01, 0.03], refusals: 1, decoder: "openjpeg" },
  // Two PostScript functions; the interpreter fallback lives in the worker, no file is loaded. pdf.js builds
  // them synchronously, and the first `new Module` of each throws.
  { file: "postscript_type4_many_outputs.pdf", share: [0.9, 1], refusals: 2 },
];

const DOC_TEXT = "sample-git fixture PDF";
const WORKER_GLOB = "**/assets/pdf.worker*.mjs";

const RECORDER = `self.__cspRecorded = [];
self.addEventListener("securitypolicyviolation", (e) => self.__cspRecorded.push(e.effectiveDirective + " " + e.blockedURI));
`;
const DROP_NEW_BUILTINS =
  "delete Map.prototype.getOrInsertComputed; delete WeakMap.prototype.getOrInsertComputed; delete Math.sumPrecise;\n";

async function routeWorker(page: Page, mode: Mode, prelude = RECORDER): Promise<void> {
  await page.unroute(WORKER_GLOB);
  await page.route(WORKER_GLOB, async (route: Route) => {
    const res = await route.fetch();
    const csp = await cspHeaders(res);
    const strict = [...csp.enforcing, ...csp.reportOnly].find((v) => v.includes("report-uri /__pi/csp-report/strict"));
    if (!strict) {
      await route.abort();
      throw new Error("the pdf.js worker response carries no strict CSP policy");
    }
    const headers = res.headers();
    for (const h of [
      "content-security-policy",
      "content-security-policy-report-only",
      "content-encoding",
      "content-length",
    ]) {
      delete headers[h];
    }
    headers[mode === "report" ? "content-security-policy-report-only" : "content-security-policy"] = strict
      .replace(mode === "no-wasm" ? " 'wasm-unsafe-eval'" : "", "")
      .split(";")
      .map((d) => d.trim())
      .filter((d) => d && !d.startsWith("report-uri"))
      .join("; ");
    await route.fulfill({ status: res.status(), headers, body: prelude + (await res.text()) });
  });
}

/** Share of non-white pixels of the first page canvas; -1 while the page is not rendered. */
function inkShare(page: Page): Promise<number> {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('.pdfViewer .page[data-loaded="true"] canvas');
    if (!canvas?.width) return -1;
    const { data } = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
    let ink = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] < 250 || data[i + 1] < 250 || data[i + 2] < 250) ink++;
    return ink / (data.length / 4);
  });
}

/** Wait until the share is the same non-negative value in two reads in a row, then return it. */
async function settledShare(page: Page): Promise<number> {
  let last = -1;
  await expect
    .poll(
      async () => {
        const now = await inkShare(page);
        const same = now >= 0 && now === last;
        last = now;
        return same;
      },
      { timeout: 30_000, intervals: [500] },
    )
    .toBe(true);
  return last;
}

async function expectShare(page: Page, { file, share: [min, max] }: Sample): Promise<void> {
  const inRange = (v: number) => v >= min && v <= max;
  // Poll first: the canvas can be white for a while before the decoded image is painted.
  await expect
    .poll(async () => inRange(await inkShare(page)), { timeout: 30_000, message: `${file}: canvas share in range` })
    .toBe(true);
  const settled = await settledShare(page);
  expect(inRange(settled), `${file}: settled canvas share ${settled}`).toBe(true);
}

function pdfWorker(page: Page) {
  const worker = page.workers().find((w) => w.url().includes("/assets/pdf.worker"));
  if (!worker) throw new Error("no pdf.js worker is running");
  return worker;
}

async function expectViolations(page: Page, file: string, count: number): Promise<void> {
  const recorded = () => pdfWorker(page).evaluate(() => (self as unknown as { __cspRecorded: string[] }).__cspRecorded);
  await expect
    .poll(async () => (await recorded()).length, { timeout: 10_000, message: `${file}: recorded violations` })
    .toBe(count);
  expect(await recorded(), file).toEqual(Array(count).fill("script-src wasm-eval"));
}

/** Page 1 as a PNG, independent of layout and viewport. */
async function canvasPng(page: Page): Promise<Buffer> {
  const url = await page.evaluate(
    () => document.querySelector<HTMLCanvasElement>(".pdfViewer .page canvas")!.toDataURL("image/png"),
  );
  return Buffer.from(url.split(",")[1], "base64");
}

const textLayer = (page: Page) => page.locator(".pdfViewer .textLayer").first();

/** Decode warnings and requested pdf.js data files; `reset()` before each file. */
function watch(page: Page) {
  const seen = { decodeWarnings: [] as string[], dataFiles: [] as string[] };
  page.on("console", (m) => {
    if (/Unable to decode image/i.test(m.text())) seen.decodeWarnings.push(m.text());
  });
  page.on("request", (r) => {
    const at = r.url().indexOf("/assets/pdfjs-");
    if (at >= 0) seen.dataFiles.push(r.url().slice(at).split("/").slice(3).join("/"));
  });
  return {
    seen,
    reset() {
      seen.decodeWarnings.length = 0;
      seen.dataFiles.length = 0;
    },
  };
}

test.describe("PDF preview (pdf.js 6)", () => {
  // The editor pane, not `fileViewUrl()`: that overlay has no definite height, so a PDF collapses to 0 px there.
  let open: (file: string) => Promise<void>;
  test.beforeEach(async ({ page }) => {
    const sid = await (await spawnFreshGitSession(page)).getAttribute("data-session-id");
    open = async (file) => {
      // Fresh document, then the deep link client-side: on a cold load the `?file=` target does not open the pane.
      await page.goto(`/session/${sid}`);
      await expect(page.getByPlaceholder(/message/i).first()).toBeVisible({ timeout: 20_000 });
      await page.evaluate((u) => window.history.pushState(null, "", u), `/session/${sid}/editor?file=${encodeURIComponent(file)}`);
      await expect(page.locator(`[data-testid="editor-tab"][data-tab-path="${file}"]:visible`).first()).toBeVisible({
        timeout: 20_000,
      });
    };
  });

  test("F1: scans render through the JavaScript decoders where a policy refuses WebAssembly", async ({ page }) => {
    test.setTimeout(180_000);
    const { seen, reset } = watch(page);
    await routeWorker(page, "no-wasm");
    for (const sample of SAMPLES) {
      reset();
      await open(`pdfjs/${sample.file}`);
      await expectShare(page, sample);
      await expectViolations(page, sample.file, sample.refusals);
      expect(seen.dataFiles, `${sample.file}: requested data files`).toEqual(
        sample.decoder ? [`wasm/${sample.decoder}.wasm`, `wasm/${sample.decoder}_nowasm_fallback.js`] : [],
      );
      expect(seen.decodeWarnings, sample.file).toEqual([]);
    }
  });

  test("F6: the strict policy lets scans decode with WebAssembly, without a violation, and the fallback looks the same", async ({
    page,
    context,
  }) => {
    test.setTimeout(300_000);
    const { seen, reset } = watch(page);
    const wasmPngs: Buffer[] = [];
    for (const mode of ["report", "enforce"] as const) {
      await routeWorker(page, mode);
      for (const sample of SAMPLES) {
        reset();
        await open(`pdfjs/${sample.file}`);
        await expectShare(page, sample);
        await expectViolations(page, `${sample.file} (${mode})`, 0);
        expect(seen.dataFiles, `${sample.file} (${mode}): requested data files`).toEqual(
          sample.decoder ? [`wasm/${sample.decoder}.wasm`] : [],
        );
        expect(seen.decodeWarnings, `${sample.file} (${mode})`).toEqual([]);
        if (mode === "enforce") wasmPngs.push(await canvasPng(page));
      }
      await open("doc.pdf");
      await expect(textLayer(page)).toContainText(DOC_TEXT, { timeout: 30_000 });
      await settledShare(page);
      await expectViolations(page, `doc.pdf (${mode})`, 0);
    }

    // The same files where WebAssembly is refused: the fallback decoder must draw the same picture.
    await routeWorker(page, "no-wasm");
    const blank = await context.newPage(); // no CSP, so `pixelDiff` may read data: URLs
    for (const [i, sample] of SAMPLES.entries()) {
      reset();
      await open(`pdfjs/${sample.file}`);
      await expectShare(page, sample);
      const png = await canvasPng(page);
      const pixels = await page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>(".pdfViewer .page canvas")!;
        return c.width * c.height;
      });
      expect((await pixelDiff(blank, wasmPngs[i]!, png)) / pixels, `${sample.file}: differing pixels`).toBeLessThanOrEqual(0.005);
      expect(seen.decodeWarnings, `${sample.file} without WebAssembly`).toEqual([]);
    }
  });

  test("F2: works in a browser without the newest built-in functions", async ({ page }) => {
    await page.addInitScript(DROP_NEW_BUILTINS);
    await routeWorker(page, "enforce", RECORDER + DROP_NEW_BUILTINS);
    await open("doc.pdf");
    await expect(textLayer(page)).toContainText(DOC_TEXT, { timeout: 30_000 });
    await expect(page.locator(".pdfViewerContainer")).toBeVisible();
    await open("pdfjs/bitmap-halftone.pdf");
    await expectShare(page, SAMPLES[0]);
    // An error or a refusal replaces the viewer container.
    await expect(page.locator(".pdfViewerContainer")).toBeVisible();
  });

  test("F4: a text-only PDF loads no pdf.js data file", async ({ page }) => {
    const { seen } = watch(page);
    await open("doc.pdf");
    await expect(textLayer(page)).toContainText(DOC_TEXT, { timeout: 30_000 });
    expect(seen.dataFiles).toEqual([]);
  });

  test("F3: Shift-JIS text without an embedded font shows through the shipped character maps", async ({ page }) => {
    await page.goto("/");
    // Precondition: without a Japanese font both characters draw the same "missing glyph" box.
    const distinct = await page.evaluate(() => {
      const draw = (ch: string) => {
        const c = document.createElement("canvas");
        c.width = c.height = 40;
        const ctx = c.getContext("2d")!;
        ctx.font = "32px sans-serif";
        ctx.fillText(ch, 4, 34);
        return c.toDataURL();
      };
      return draw("あ") !== draw("い");
    });
    expect(distinct, "install a Japanese font").toBe(true);

    const maps: string[] = [];
    page.on("response", (r) => {
      if (r.url().includes("/cmaps/")) maps.push(`${r.status()} ${r.url().split("/").pop()}`);
    });
    await open("pdfjs/noembed-sjis.pdf");
    await expect(textLayer(page)).toContainText("あいうえお", { timeout: 30_000 });
    await expect.poll(() => inkShare(page), { timeout: 30_000 }).toBeGreaterThan(0.0005);
    expect(maps).toContain("200 90ms-RKSJ-H.bcmap");
  });

  test("F5: opening a PDF does not change the dashboard's colour scheme", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    await page.goto("/");
    expect(await scheme()).toBe("normal");
    await open("doc.pdf");
    await expect(textLayer(page)).toContainText(DOC_TEXT, { timeout: 30_000 });
    expect(await scheme()).toBe("normal");
  });
});
