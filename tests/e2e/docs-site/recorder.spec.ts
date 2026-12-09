/**
 * Frame recorder (packages/docs-site/capture/recorder.ts) against fixture pages served by a
 * tiny node http server — no docs build, no docker harness, no playwright webServer.
 * Recorded frames are served back and shown in plain pages (JS off where the case says so).
 * Config: playwright.docs-site.config.ts (the recorder cases need no web server).
 * Seam: "docs-site Playwright lane". See change: add-public-docs-animated-tutorials (test-plan F14–F19).
 */
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize, relative } from "node:path";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { recordFrames } from "../../../packages/docs-site/capture/recorder.js";
// @ts-expect-error — plain ESM script without type declarations
import { checkFrames } from "../../../packages/docs-site/scripts/check-frames.mjs";

// ── fixture + frame server ───────────────────────────────────────────────

const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);
const SVG_BG = `<svg xmlns="http://www.w3.org/2000/svg" width="4" height="4"><rect width="4" height="4" fill="#0a0"/></svg>`;
const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

const fixtures = new Map<string, string>();
let frameRoot = "";
let server: Server;
let origin = "";
let port = 0;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: fixture-page driver: setup plus one assertion block per case
  server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://x");
    const fx = /^\/fx\/([\w-]+)\.html$/.exec(url.pathname);
    if (fx && fixtures.has(fx[1] as string)) {
      res.writeHead(200, { "content-type": MIME[".html"] as string });
      res.end(fixtures.get(fx[1] as string));
      return;
    }
    if (url.pathname === "/fx/img/logo.png") {
      res.writeHead(200, { "content-type": "image/png" });
      res.end(PNG_1X1);
      return;
    }
    if (url.pathname === "/fx/img/bg.svg") {
      res.writeHead(200, { "content-type": "image/svg+xml" });
      res.end(SVG_BG);
      return;
    }
    if (url.pathname.startsWith("/frames/") && frameRoot) {
      const file = normalize(join(frameRoot, decodeURIComponent(url.pathname.slice("/frames/".length))));
      if (file.startsWith(frameRoot) && existsSync(file) && statSync(file).isFile()) {
        res.writeHead(200, { "content-type": MIME[extname(file)] ?? "application/octet-stream" });
        res.end(readFileSync(file));
        return;
      }
    }
    res.writeHead(404).end("not found");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  port = (server.address() as AddressInfo).port;
  origin = `http://127.0.0.1:${port}`;
});

test.afterAll(async () => {
  await new Promise<void>((ok) => server.close(() => ok()));
});

test.beforeEach(() => {
  frameRoot = mkdtempSync(join(tmpdir(), "pi-recorder-"));
});

test.afterEach(() => {
  rmSync(frameRoot, { recursive: true, force: true });
});

const SCRUB = (): { origins: string[]; ports: number[] } => ({ origins: [origin], ports: [port] });

/** Serve `html` as a fixture page and open it. */
async function open(page: Page, name: string, html: string): Promise<void> {
  fixtures.set(name, html);
  await page.goto(`${origin}/fx/${name}.html`);
}

async function record(page: Page, target: string, n = 1, extra: { safeCanvases?: string[]; crop?: { testid: string } } = {}) {
  return recordFrames(page, { target, viewport: "desktop", n, ...(extra.crop ? { crop: extra.crop } : {}) }, {
    stagingDir: frameRoot,
    scrub: SCRUB(),
    ...(extra.safeCanvases ? { safeCanvases: extra.safeCanvases } : {}),
  });
}

/** Show a recorded frame in a fresh page of `context`. */
async function show(context: BrowserContext, rel: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`${origin}/frames/${rel}`);
  return page;
}

async function viewer(browser: Browser, opts: { js: boolean; width?: number; height?: number }): Promise<BrowserContext> {
  return browser.newContext({ javaScriptEnabled: opts.js, viewport: { width: opts.width ?? 1280, height: opts.height ?? 800 } });
}

const doc = (head: string, body: string): string =>
  `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>fx</title>${head}</head><body>${body}</body></html>`;

// ── F14 ──────────────────────────────────────────────────────────────────

test("F14 filled input, checked box and selected option show with JS off", async ({ page, browser }) => {
  await open(page, "state", doc("", `
    <input id="q" type="text" placeholder="Ask">
    <input id="cb" type="checkbox"><input id="cb2" type="checkbox" checked>
    <select id="sel"><option value="a">Alpha</option><option value="b">Beta</option></select>
    <textarea id="ta"></textarea>
    <input id="pw" type="password">
    <script>
      document.getElementById("q").value = "Summarize this repo";
      document.getElementById("cb").checked = true;
      document.getElementById("cb2").checked = false;
      document.getElementById("sel").value = "b";
      document.getElementById("ta").value = "line one\\nline two";
      document.getElementById("pw").value = "hunter2-secret";
    </script>`));
  const rec = await record(page, "state");

  const ctx = await viewer(browser, { js: false });
  const shown = await show(ctx, rec.files.dark);
  await expect(shown.locator("#q")).toHaveValue("Summarize this repo");
  await expect(shown.locator("#cb")).toBeChecked();
  await expect(shown.locator("#cb2")).not.toBeChecked();
  await expect(shown.locator("#sel")).toHaveValue("b");
  await expect(shown.locator("#ta")).toHaveValue("line one\nline two");
  expect(readFileSync(join(frameRoot, rec.files.dark), "utf8")).not.toContain("hunter2-secret");
  await ctx.close();
});

// ── F15 ──────────────────────────────────────────────────────────────────

test("F15 scrolled chat container shows the last message at the recorded position", async ({ page, browser }) => {
  const msgs = Array.from({ length: 30 }, (_, i) => `<div class="msg" id="${i === 29 ? "last" : `m${i}`}">message ${i}</div>`).join("");
  await open(page, "chat", doc(`<style>
      body{margin:0}
      #chat{margin:20px;height:240px;width:400px;overflow:auto;display:flex;flex-direction:column;gap:8px;padding:12px;border:1px solid #888}
      .msg{flex:none;height:30px;background:#ddd}
    </style>`, `<div id="chat">${msgs}</div>
    <script>const c=document.getElementById("chat"); c.scrollTop=c.scrollHeight;</script>`));
  expect(await page.evaluate(() => (document.getElementById("chat") as HTMLElement).scrollTop)).toBeGreaterThan(0);
  const focus = await page.locator("#last").boundingBox();
  const rec = await record(page, "chat");

  const ctx = await viewer(browser, { js: false });
  const shown = await show(ctx, rec.files.dark);
  const box = await shown.locator("#last").boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.x - focus!.x)).toBeLessThanOrEqual(2);
  expect(Math.abs(box!.y - focus!.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(box!.width - focus!.width)).toBeLessThanOrEqual(2);
  expect(Math.abs(box!.height - focus!.height)).toBeLessThanOrEqual(2);
  // the container clips: the first message is scrolled out of view, the last one is inside it
  const chat = await shown.locator("#chat").boundingBox();
  expect(box!.y + box!.height).toBeLessThanOrEqual(chat!.y + chat!.height + 1);
  expect(await shown.locator("#chat").evaluate((e) => getComputedStyle(e).overflow)).toBe("hidden");
  await ctx.close();
});

// ── F16 ──────────────────────────────────────────────────────────────────

test("F16 unsafe canvas becomes a placeholder, a listed safe canvas an equal-size data: image", async ({ page, browser }) => {
  await open(page, "canvas", doc("<style>body{margin:0} canvas{display:block;margin:10px}</style>", `
    <canvas data-testid="qr" width="120" height="120"></canvas>
    <canvas data-testid="chart" id="chart-canvas" width="200" height="100" style="width:200px;height:100px"></canvas>
    <script>
      for (const c of document.querySelectorAll("canvas")) { const g=c.getContext("2d"); g.fillStyle="#c00"; g.fillRect(0,0,c.width,c.height); }
    </script>`));
  const qr = await page.getByTestId("qr").boundingBox();
  const chart = await page.getByTestId("chart").boundingBox();
  const rec = await record(page, "canvas", 1, { safeCanvases: ["chart"] });

  const ctx = await viewer(browser, { js: false });
  const shown = await show(ctx, rec.files.dark);
  const qrEl = shown.getByTestId("qr");
  const chartEl = shown.getByTestId("chart");
  expect(await qrEl.evaluate((e) => e.tagName)).not.toBe("CANVAS");
  expect(await qrEl.evaluate((e) => e.tagName)).not.toBe("IMG");
  expect(await chartEl.evaluate((e) => e.tagName)).toBe("IMG");
  expect(await chartEl.getAttribute("src")).toMatch(/^data:image\/png;base64,/);
  const qrBox = await qrEl.boundingBox();
  const chartBox = await chartEl.boundingBox();
  expect([qrBox!.width, qrBox!.height]).toEqual([qr!.width, qr!.height]);
  expect([chartBox!.width, chartBox!.height]).toEqual([chart!.width, chart!.height]);
  // the unsafe canvas contributes no pixels to the file
  const html = readFileSync(join(frameRoot, rec.files.dark), "utf8");
  expect(html.match(/data:image\/png;base64,/g)?.length).toBe(1);
  await ctx.close();
});

// ── F17 ──────────────────────────────────────────────────────────────────

test("F17 a (hover:none) rule recorded under touch applies in a desktop browser", async ({ browser }) => {
  const touch = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 800 } });
  const page = await touch.newPage();
  await open(page, "media", doc(`<style>
      .x{opacity:0}
      @media (hover:none){.x{opacity:1}}
      .h{opacity:1}
      @media (hover:hover){.h{opacity:0.25}}
      .w{opacity:0.5}
      @media (hover:none) and (min-width:5000px){.w{opacity:1}}
      @layer utilities{
        .y{opacity:0}
        @media (hover:none){.y{opacity:1}}
        .z{opacity:0;@media (hover:none){opacity:1}}
        .q{opacity:1;@media (hover:hover){opacity:0.25}}
      }
    </style>`, `<p class="x">x</p><p class="h">h</p><p class="w">w</p><p class="y">y</p><p class="z">z</p><p class="q">q</p>`));
  expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true);
  const rec = await record(page, "media");
  await touch.close();

  const ctx = await viewer(browser, { js: false, width: 1280 });
  const shown = await show(ctx, rec.files.dark);
  expect(await shown.evaluate(() => matchMedia("(hover: hover)").matches)).toBe(true);
  const opacity = (sel: string): Promise<string> => shown.locator(sel).evaluate((e) => getComputedStyle(e).opacity);
  expect(await opacity(".x")).toBe("1");
  expect(await opacity(".h")).toBe("1"); // the (hover:hover) block was dropped, not kept
  expect(await opacity(".w")).toBe("0.5"); // width condition kept: still not applicable at 1280
  expect(await opacity(".y")).toBe("1"); // inside @layer
  expect(await opacity(".z")).toBe("1"); // nested @media in a style rule
  expect(await opacity(".q")).toBe("1");
  await ctx.close();
});

// ── F18 ──────────────────────────────────────────────────────────────────

test("F18 body text in a recorded frame uses the pinned font face", async ({ page, browser }) => {
  await open(page, "fonts", doc(`<style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}
      code{font-family:'SF Mono',Menlo,Monaco,'Cascadia Code',Consolas,'Courier New',monospace}
    </style>`, `<p id="t">The quick brown fox jumps over the lazy dog</p><code id="c">const answer = 42;</code>`));
  const rec = await record(page, "fonts");
  const html = readFileSync(join(frameRoot, rec.files.dark), "utf8");
  expect(html).not.toMatch(/<style\b/i);
  const links = [...html.matchAll(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"/g)].map((m) => m[1] as string);
  expect(links[0]).toMatch(/^\.\.\/css\/fonts\.[0-9a-f]+\.css$/);

  const ctx = await viewer(browser, { js: true });
  const shown = await show(ctx, rec.files.dark);
  const used = await shown.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].filter((f) => f.status === "loaded").map((f) => f.family.replace(/"/g, ""));
  });
  expect(used.length).toBeGreaterThan(0);
  const cdp = await ctx.newCDPSession(shown);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const { root } = await cdp.send("DOM.getDocument");
  const platformFont = async (selector: string) => {
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector });
    const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId });
    return fonts;
  };
  const sans = await platformFont("#t");
  expect(sans.map((f) => f.isCustomFont)).toEqual([true]);
  expect(sans[0]?.familyName).toMatch(/Inter/);
  const mono = await platformFont("#c");
  expect(mono.map((f) => f.isCustomFont)).toEqual([true]);
  expect(mono[0]?.familyName).toMatch(/JetBrains Mono/);
  await ctx.close();
});

// ── F19 ──────────────────────────────────────────────────────────────────

test("F19 theme pair: JS-derived colour and prefers-color-scheme rules differ, text is identical", async ({ browser }) => {
  const live = await browser.newContext({ colorScheme: "dark" });
  const page = await live.newPage();
  await open(page, "theme", doc(`<style>
      :root[data-theme=dark]{--bg:#111111;--fg:#eeeeee}
      :root[data-theme=light]{--bg:#ffffff;--fg:#111111}
      body{background:var(--bg);color:var(--fg)}
      @media (prefers-color-scheme:dark){.pc{color:rgb(9,9,9)}}
      @media (prefers-color-scheme:light){.pc{color:rgb(8,8,8)}}
    </style>`, `<p id="js">Hello theme</p><p class="pc" id="pc">media</p>
    <script>
      const mq = matchMedia("(prefers-color-scheme: dark)");
      const apply = () => {
        document.documentElement.dataset.theme = mq.matches ? "dark" : "light";
        document.getElementById("js").style.color = mq.matches ? "rgb(1, 2, 3)" : "rgb(4, 5, 6)";
      };
      mq.addEventListener("change", apply); apply();
    </script>`));
  const rec = await record(page, "theme");
  // the original colour scheme is restored
  expect(await page.evaluate(() => matchMedia("(prefers-color-scheme: dark)").matches)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");

  const ctx = await viewer(browser, { js: false });
  const dark = await show(ctx, rec.files.dark);
  const light = await show(ctx, rec.files.light);
  const colour = (p: Page, sel: string): Promise<string> => p.locator(sel).evaluate((e) => getComputedStyle(e).color);
  expect(await colour(dark, "#js")).toBe("rgb(1, 2, 3)");
  expect(await colour(light, "#js")).toBe("rgb(4, 5, 6)");
  expect(await colour(dark, "#pc")).toBe("rgb(9, 9, 9)");
  expect(await colour(light, "#pc")).toBe("rgb(8, 8, 8)");
  expect(await dark.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(17, 17, 17)");
  expect(await light.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(255, 255, 255)");
  expect(await dark.locator("body").innerText()).toBe(await light.locator("body").innerText());
  expect(await dark.locator("body").innerText()).toContain("Hello theme");
  await live.close();
  await ctx.close();
});

// ── output contract: size, crop, check-frames ────────────────────────────

const sha = (b: Buffer): string => createHash("sha256").update(b).digest("hex");

function walk(root: string, rel = ""): string[] {
  return readdirSync(join(root, rel)).flatMap((e) => {
    const next = rel ? `${rel}/${e}` : e;
    return statSync(join(root, next)).isDirectory() ? walk(root, next) : [next];
  });
}

test("check-frames accepts the recorder output tree; sheets and assets de-duplicate; size and crop are returned", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 600 });
  await open(page, "tree", doc(`<style>
      body{margin:0;background:url(/fx/img/bg.svg) #fff;font-family:Roboto,sans-serif}
      #card{margin:30px 50px;width:300px;height:120px;background:url("/fx/img/logo.png") #eef}
      @font-face{font-family:Remote;src:url(http://fonts.invalid/r.woff2)}
      .remote{background-image:url(http://remote.invalid/x.png)}
    </style>`, `<div id="card" data-testid="card" style="outline:1px solid url(/fx/img/logo.png)">
      <img id="i1" src="/fx/img/logo.png" srcset="/fx/img/logo.png 1x, /fx/img/logo.png 2x" alt="logo">
      <img id="i2" src="http://remote.invalid/y.png" alt="remote">
      <img id="i3" alt="blob">
      <a href="/somewhere">link</a>
    </div>
    <script>
      fetch("/fx/img/logo.png").then(r=>r.blob()).then(b=>{ document.getElementById("i3").src = URL.createObjectURL(b); });
    </script>`));
  await page.waitForFunction(() => (document.getElementById("i3") as HTMLImageElement).src.startsWith("blob:"));
  const card = await page.getByTestId("card").boundingBox();

  const a = await record(page, "tree", 1, { crop: { testid: "card" } });
  const b = await record(page, "tree", 2);
  expect([a.width, a.height]).toEqual([800, 600]);
  expect(a.crop).toEqual({ x: Math.round(card!.x), y: Math.round(card!.y), w: Math.round(card!.width), h: Math.round(card!.height) });
  expect(b.crop).toBeUndefined();
  expect(Object.keys(a.files).sort()).toEqual(["dark", "light"]);
  expect(a.files.dark).toBe("tree/desktop-dark-1.html");
  expect(a.files.light).toBe("tree/desktop-light-1.html");

  const files = walk(frameRoot);
  const htmls = files.filter((f) => f.endsWith(".html"));
  expect(htmls.sort()).toEqual(["tree/desktop-dark-1.html", "tree/desktop-dark-2.html", "tree/desktop-light-1.html", "tree/desktop-light-2.html"]);
  // identical sheets across the pair and across frames de-duplicate: one app sheet + the pinned fonts sheet
  const sheets = files.filter((f) => f.startsWith("css/"));
  expect(sheets.filter((f) => !f.startsWith("css/fonts."))).toHaveLength(1);
  expect(sheets.filter((f) => f.startsWith("css/fonts."))).toHaveLength(1);
  // fixture logo (png) and bg (svg) are content-addressed assets; fonts are staged too
  expect(files.filter((f) => /^assets\/[0-9a-f]+\.png$/.test(f))).toHaveLength(1);
  expect(files.filter((f) => /^assets\/[0-9a-f]+\.svg$/.test(f))).toHaveLength(1);
  expect(files.filter((f) => /^assets\/fonts\/.+\.woff2$/.test(f)).length).toBeGreaterThanOrEqual(6);
  const html = readFileSync(join(frameRoot, a.files.dark), "utf8");
  expect(html).not.toContain("remote.invalid");
  expect(html).not.toContain("blob:");
  expect(html).not.toContain(String(port));

  const manifest = {
    files: Object.fromEntries(files.map((f) => [f, sha(readFileSync(join(frameRoot, f)))])),
    targets: {
      tree: {
        desktop: {
          width: a.width, height: a.height, ...(a.crop ? { crop: a.crop } : {}),
          frames: [{ files: a.files, caption: "first" }, { files: b.files, caption: "second" }],
        },
      },
    },
  };
  expect(checkFrames({ dir: frameRoot, manifest })).toEqual([]);
  expect(relative(frameRoot, join(frameRoot, "css"))).toBe("css");
});
