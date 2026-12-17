/**
 * L1 (opt-in Chromium) — mock-site stability seen from a real page: mock-set changes update open tabs in place, failing
 * parts stay contained, the pane runtime starts once, leaving a pane holds it (capped at 3 held panes), reference
 * navigation is bounded, a reload keeps the reviewer's place, lazy panes mount one at a time, pane height follows content
 * without polling, the spotlight tracks only while its target moves, ring lines are measured once per flush.
 * Skipped when Playwright's Chromium cannot be launched. Fixture mocks use `createElement` (no JSX transform needed).
 * See change: fix-mock-site-stability (test-plan #F1-#F14, #F16, #F18-#F37, #X1-#X7).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { launchChromium } from "../mock-site/browser.mjs";
import { main as headlessMain } from "../mock-site/headless.mjs";
import { loadRecordPath } from "../mock-site/load-record.mjs";
import { resetMockSites, sites, startMockSite, stopMockSite } from "../mock-site-serve.js";
import { freePort, rmFixtureRoot } from "./mock-site-fake-launcher";
import { makeServableFixture } from "./mock-site-fixture";

vi.setConfig({ testTimeout: 180_000, hookTimeout: 60_000 });

let browser: any = null;
beforeAll(async () => {
  try {
    const pw = await import("playwright");
    browser = (await launchChromium(pw.chromium)).browser;
  } catch { browser = null; }
}, 60_000);
afterAll(async () => { await browser?.close(); });

const roots: string[] = [];
const pages: any[] = [];
afterEach(async () => {
  for (const p of pages.splice(0)) await p.context().close().catch(() => undefined);
  for (const p of [...sites.keys()]) await stopMockSite(p);
  resetMockSites();
  for (const r of roots.splice(0)) rmFixtureRoot(r);
});

const A = "2026-12-01-a", B = "2026-12-02-b", C = "2026-12-03-c";

// ── fixture mocks (source text) ─────────────────────────────────────────────────────────────────────────────────────
const HEAD = `import { createElement as h, useEffect, useState } from "react";\nimport { Fix } from "mock-site/kit";\n`;
/** A mock module: `frames` is the source of the frame list; `extra` declares components. */
const src = (title: string, frames: string[], extra = "") => `${HEAD}${extra}\nexport default { title: ${JSON.stringify(title)}, category: "C", frames: [\n${frames.join(",\n")}\n] };\n`;
const FILL = (px: number) => `{ title: "Fill", proposed: h("div", { style: { height: ${px} } }, "fill") }`;
/** `n` wait steps of ~0.7 s each (live). */
const waits = (n: number) => `[${Array.from({ length: n }, (_, i) => `{ say: "s${i + 1}", act: "wait", target: "body" }`).join(", ")}]`;
const SCRIPT = (n: number, content = `h("div", { "data-testid": "c" }, "content")`) => `{ title: "Script", loop: false, proposed: ${content}, script: ${waits(n)} }`;
/** A lazy isolated (fixture-backed) non-scripted pane. */
const ISO = (content: string) => `{ title: "Iso", fixtures: () => ({}), proposed: ${content} }`;
const RING = (n: number, label = "ringed") => `h(Fix, { n: ${n}, tip: "t" }, h("b", null, ${JSON.stringify(label)}))`;

/** A servable fixture holding exactly the given files (`rel` -> source; a dir key gets `mock.tsx`). */
function fixture(files: Record<string, string>): string {
  const root = makeServableFixture();
  roots.push(root);
  for (const d of ["mockups/2026-11-03-a", "mockups/2026-11-02-b"]) fs.rmSync(path.join(root, d), { recursive: true });
  fs.mkdirSync(path.join(root, "openspec/changes"), { recursive: true });
  for (const [rel, body] of Object.entries(files)) write(root, rel.endsWith(".tsx") ? rel : `${rel}/mock.tsx`, body);
  return root;
}
const write = (root: string, rel: string, body: string) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), body);
};
async function serve(root: string): Promise<string> {
  const port = await freePort();
  const r = await startMockSite({ dir: root, port });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return `http://localhost:${port}`;
}
async function open(url: string, o: { height?: number; init?: string } = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: o.height ?? 900 } });
  const page = await ctx.newPage();
  pages.push(page);
  if (o.init) await page.addInitScript(o.init);
  const errors: string[] = [];
  page.on("pageerror", (e: Error) => errors.push(`${e.name}: ${e.message}`));
  await page.goto(url);
  return { page, errors };
}

// ── page helpers ────────────────────────────────────────────────────────────────────────────────────────────────────
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const until = (fn: () => Promise<unknown> | unknown, ms = 15_000) => vi.waitFor(fn as () => Promise<void>, { timeout: ms, interval: 100 });
const text = async (page: any) => String(await page.locator("body").textContent());
const shows = (page: any, s: string, ms = 30_000) => until(async () => expect(await text(page), `never showed ${s}`).toContain(s), ms);
const play = (spec: string) => `[data-mk-play="${spec}"]`;
const frameSel = (spec: string) => `iframe[data-pane="${spec}"]`;
const capK = async (page: any, spec: string) => Number(((await page.locator(`[data-pane-health="${spec}"] .mk-seek-cap`).textContent()) ?? "0").split("/")[0]);
const frameOf = async (page: any, spec: string) => (await page.waitForSelector(frameSel(spec), { timeout: 30_000 })).contentFrame();
const docId = (frame: any) => frame.evaluate(() => performance.timeOrigin);
const scrollY = (page: any): Promise<number> => page.evaluate(() => scrollY);
const scrollToY = (page: any, y: number) => page.evaluate((v: number) => scrollTo(0, v), y);
/** Is `sel` (shell) fully outside the viewport? */
const outOfView = (page: any, sel: string) => page.evaluate((s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return b.bottom <= 0 || b.top >= innerHeight; }, sel);
const centre = (page: any, sel: string) => page.evaluate((s: string) => document.querySelector(s)!.scrollIntoView({ block: "center" }), sel);
const article = (n: number) => `article.mk-frame:nth-of-type(${n})`;
/** Started and playing (at least one step done). */
async function start(page: any, spec: string, k = 1) {
  await page.click(play(spec));
  await until(async () => expect(await capK(page, spec)).toBeGreaterThanOrEqual(k), 40_000);
}
/** The step count once it settled (a step in flight when held finishes: one step at most). */
async function settledK(page: any, spec: string) { await sleep(1200); return capK(page, spec); }
/** Emulate a hidden / visible tab. */
const setTabHidden = (page: any, hidden: boolean) => page.evaluate((hd: boolean) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => hd });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hd ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, hidden);

// ── group 2: mock-set changes update open tabs in place ────────────────────────────────────────────────────────────
describe("mock-set changes update the open tab in place", () => {
  it("F11 another mock added while reviewing: listed within 5 s, no reload, scroll and the playing pane kept", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(1200), SCRIPT(30), FILL(2000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/2/proposed`;
    await scrollToY(page, 1200);
    await start(page, spec);
    const shell = await page.evaluate(() => performance.timeOrigin);
    const pane = await docId(await frameOf(page, spec));
    write(root, `mockups/${B}/mock.tsx`, src("TITLE_B", [FILL(100)]));
    await shows(page, "TITLE_B", 5000);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(shell);
    expect(await scrollY(page)).toBe(1200);
    expect(await docId(await frameOf(page, spec))).toBe(pane);
  });

  it("F12 the shown mock removed: the next listed mock shows within 5 s, no reload, the address keeps #A", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(100)]), [`mockups/${C}`]: src("TITLE_C", [FILL(100)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await until(async () => expect(await page.locator(`section[data-mk-locate-checked="${A}"]`).count()).toBe(1), 30_000);
    const shell = await page.evaluate(() => performance.timeOrigin);
    fs.rmSync(path.join(root, `mockups/${A}`), { recursive: true });
    await until(async () => expect(await page.locator(`section[data-mk-locate-checked="${C}"]`).count()).toBe(1), 5000);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(shell);
    expect(new URL(page.url()).hash).toBe(`#${A}`);
  });

  it("F13 the shown mock moved into a change: still shown, scroll kept, no reload, at most one store update", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(3000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    await scrollToY(page, 900);
    const shell = await page.evaluate(() => performance.timeOrigin);
    const v0 = Number(await page.locator(".mk-site").getAttribute("data-mk-mocks"));
    fs.mkdirSync(path.join(root, "openspec/changes/x/mockups"), { recursive: true });
    fs.renameSync(path.join(root, `mockups/${A}`), path.join(root, `openspec/changes/x/mockups/${A}`));
    const version = async () => Number(await page.locator(".mk-site").getAttribute("data-mk-mocks"));
    await until(async () => expect(await version()).toBeGreaterThan(v0), 5000);
    await sleep(2000);
    expect(await page.locator(`section[data-mk-locate-checked="${A}"]`).count()).toBe(1);
    expect(await scrollY(page)).toBe(900);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(shell);
    expect((await version()) - v0).toBe(1);
  });

  it("F14 an added mock needing a new dependency bundle reloads the tab; the place is restored", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(4000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    await scrollToY(page, 1500);
    const shell = await page.evaluate(() => performance.timeOrigin);
    write(root, `mockups/${B}/mock.tsx`, `import esc from "escape-html";\nexport default { title: esc("TITLE_B"), category: "C", frames: [{ title: "F", proposed: "x" }] };\n`);
    await until(async () => expect(await page.evaluate(() => performance.timeOrigin)).not.toBe(shell), 60_000);
    await shows(page, "TITLE_B");
    await until(async () => expect(Math.abs((await scrollY(page)) - 1500)).toBeLessThanOrEqual(2), 10_000);
    expect(await page.locator(`section[data-mk-locate-checked="${A}"]`).count()).toBe(1);
  });

  it("F16 another mock decided: it leaves the sidebar; scroll and the playing pane kept", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(800), SCRIPT(30), FILL(2000)]), [`mockups/${C}`]: src("TITLE_C", [FILL(100)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_C");
    const spec = `${A}/2/proposed`;
    await scrollToY(page, 800);
    await start(page, spec);
    const pane = await docId(await frameOf(page, spec));
    fs.writeFileSync(path.join(root, `mockups/${C}/decision.json`), JSON.stringify({ status: "accepted", by: "agent", at: "2026-12-09T00:00:00Z" }));
    await until(async () => expect(await text(page)).not.toContain("TITLE_C"), 5000);
    expect(await scrollY(page)).toBe(800);
    expect(await docId(await frameOf(page, spec))).toBe(pane);
  });

  it("F18 the shown section stays mounted on an update (thumbnail index refetched); never 'Nothing open'", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(30)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await start(page, spec);
    await page.evaluate(() => {
      const w = window as any;
      w.mkRemoved = 0; w.mkNothing = 0;
      new MutationObserver((recs) => {
        for (const r of recs) for (const n of Array.from(r.removedNodes)) if ((n as Element).matches?.("section.mk-change") || (n as Element).querySelector?.("section.mk-change")) w.mkRemoved++;
        if (document.body.textContent?.includes("Nothing open")) w.mkNothing++;
      }).observe(document.querySelector(".mk-main")!, { childList: true, subtree: true });
    });
    let thumbs = 0;
    page.on("request", (r: any) => { if (r.url().includes("__mock/thumbs")) thumbs++; });
    write(root, `mockups/${B}/mock.tsx`, src("TITLE_B", [FILL(100)]));
    await shows(page, "TITLE_B", 5000);
    await until(() => expect(thumbs).toBeGreaterThanOrEqual(1), 5000);
    await sleep(1000);
    expect(await page.evaluate(() => [(window as any).mkRemoved, (window as any).mkNothing])).toEqual([0, 0]);
    expect(await page.locator(frameSel(spec)).count()).toBe(1);
  });
});

// ── group 3: a failing part never blanks the page ──────────────────────────────────────────────────────────────────
const BOOM = (name: string, msg: string) => `function ${name}(): never { throw new Error(${JSON.stringify(msg)}); }\n`;

describe("a failing mock part never blanks the page", () => {
  it("X1 one frame throws: frames 1 and 3 render, frame 2 shows the panel (id, 2, message); the sidebar still works", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({
      [`mockups/${A}`]: src("TITLE_A", [`{ title: "One", proposed: "FRAME_ONE" }`, `{ title: "Two", proposed: h(Bad) }`, `{ title: "Three", proposed: "FRAME_THREE" }`], BOOM("Bad", "FRAME2_BOOM")),
      [`mockups/${C}`]: src("TITLE_C", [FILL(100)]),
    });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "FRAME_THREE");
    expect(await text(page)).toContain("FRAME_ONE");
    const panel = page.locator("[data-mk-part-error]");
    expect(await panel.count()).toBe(1);
    const ref = String(await panel.getAttribute("data-mk-part-error"));
    expect(ref.startsWith(`${A}/2`)).toBe(true);
    expect(await panel.textContent()).toContain("FRAME2_BOOM");
    await page.click(`a.mk-item[href="#${C}"]`);
    await until(async () => expect(await page.locator(`section[data-mk-locate-checked="${C}"]`).count()).toBe(1));
  });

  it("X2 + X3 an edit making frame 5 throw shows the panel there only, scroll kept; the next fixing edit renders it, no reload", async (ctx) => {
    if (!browser) return ctx.skip();
    const ok = `import { createElement as h } from "react";\nexport function Five() { return h("div", null, "FIVE_OK"); }\n`;
    const root = fixture({
      [`mockups/${A}/Five.tsx`]: ok,
      [`mockups/${A}`]: src("TITLE_A", [FILL(600), FILL(600), FILL(600), FILL(600), `{ title: "Five", proposed: h(Five) }`, FILL(1500)], `import { Five } from "./Five.tsx";\n`),
    });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "FIVE_OK");
    await centre(page, article(5));
    const y = await scrollY(page);
    const shell = await page.evaluate(() => performance.timeOrigin);
    write(root, `mockups/${A}/Five.tsx`, `export function Five(): never { throw new Error("FIVE_BOOM"); }\n`);
    await until(async () => expect(await page.locator("[data-mk-part-error]").count()).toBe(1), 10_000);
    expect(String(await page.locator("[data-mk-part-error]").getAttribute("data-mk-part-error")).startsWith(`${A}/5`)).toBe(true);
    expect(await page.locator("article.mk-frame").count()).toBe(6);
    expect(await scrollY(page)).toBe(y);
    write(root, `mockups/${A}/Five.tsx`, ok.replace("FIVE_OK", "FIVE_FIXED"));
    await shows(page, "FIVE_FIXED", 10_000);
    expect(await page.locator("[data-mk-part-error]").count()).toBe(0);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(shell);
  });

  it("X4 an isolated pane's content throws: the panel is inside its frame; the shell and the step bar stay", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(2, "h(Boom)")], BOOM("Boom", "PANE_BOOM")) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await page.click(play(spec));
    const fr = await frameOf(page, spec);
    await until(async () => expect(await fr.locator("[data-mk-part-error]").count()).toBe(1), 20_000);
    expect(await fr.locator("[data-mk-part-error]").textContent()).toContain("PANE_BOOM");
    expect(await page.locator(`section[data-mk-locate-checked="${A}"]`).count()).toBe(1);
    expect(await page.locator(`[data-pane-health="${spec}"] .mk-seg`).count()).toBe(2);
  });

  it("X5 mock-check exits non-zero naming the failing frame and its message", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [`{ title: "One", proposed: "x" }`, `{ title: "Two", proposed: h(Bad) }`], BOOM("Bad", "FRAME2_BOOM")) });
    const url = await serve(root);
    const r = await headlessMain("check", [A, "--url", url, "--no-thumbs"], root);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain(`${A}/2`);
    expect(r.out).toContain("FRAME2_BOOM");
    // The load record fails too, so `mock-decide accept` refuses the mock.
    expect(JSON.parse(fs.readFileSync(loadRecordPath(root, A), "utf8")).pass).toBe(false);
  });

  it("X5b mock-check <pane ref>: a scripted pane whose content throws, but whose script never needs it, exits non-zero", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(1, "h(Boom)")], BOOM("Boom", "SCRIPTED_BOOM")) });
    const url = await serve(root);
    const r = await headlessMain("check", [`${A}/1/proposed`, "--url", url, "--loops", "1"], root);
    expect(r.code).not.toBe(0);
    expect(r.out).toContain("SCRIPTED_BOOM");
  });
});

// ── group 4: the pane runtime starts once per document ──────────────────────────────────────────────────────────────
describe("pane runtime starts once per document", () => {
  it("X6 Retry after a pane render error renders the content; Replay runs from step 1 with one pointer", async (ctx) => {
    if (!browser) return ctx.skip();
    const flaky = `function Flaky() { if (!(window as any).mkFixed) throw new Error("FLAKY"); return h("div", { "data-testid": "ok" }, "FLAKY_OK"); }\n`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(3, "h(Flaky)")], flaky) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await page.click(play(spec));
    const fr = await frameOf(page, spec);
    await until(async () => expect(await fr.locator("[data-mk-part-error]").count()).toBe(1), 20_000);
    await until(async () => expect(await capK(page, spec)).toBe(3), 30_000);
    await fr.evaluate(() => { (window as any).mkFixed = true; });
    await fr.click("[data-mk-part-error] button");
    await until(async () => expect(await fr.locator("[data-testid=ok]").count()).toBe(1));
    const seen: number[] = [];
    await page.click(`[data-pane-health="${spec}"] .mk-pp`); // Replay
    await until(async () => { seen.push(await capK(page, spec)); expect(seen.some((k) => k < 3) && seen.at(-1) === 3).toBe(true); }, 30_000);
    expect(await fr.locator(".mk-cursor").count()).toBe(1);
    expect(await fr.locator("[data-testid=ok]").count()).toBe(1);
  });

  it("X7 a mock edit while a pane plays (script unchanged): edited content, same document, one pointer and caption; controls answer", async (ctx) => {
    if (!browser) return ctx.skip();
    const before = src("TITLE_A", [SCRIPT(10, `h("div", null, "BEFORE_EDIT")`)]);
    const root = fixture({ [`mockups/${A}`]: before });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await start(page, spec, 3);
    const fr = await frameOf(page, spec);
    const doc = await docId(fr);
    write(root, `mockups/${A}/mock.tsx`, before.replace("BEFORE_EDIT", "AFTER_EDIT"));
    await until(async () => expect(await fr.locator("body").textContent()).toContain("AFTER_EDIT"), 10_000);
    expect(await docId(fr)).toBe(doc);
    expect(await fr.locator(".mk-cursor").count()).toBe(1);
    expect(await fr.locator(".mk-caption").count()).toBe(1);
    await page.click(`[data-pane-health="${spec}"] .mk-pp`); // Pause
    const k = await settledK(page, spec);
    await sleep(1500);
    expect(await capK(page, spec)).toBe(k);
    await page.click(`[data-pane-health="${spec}"] .mk-seg >> nth=1`); // step 2
    await until(async () => expect(await capK(page, spec)).toBe(2), 10_000);
  });
});

// ── group 5: leaving a pane holds it in place ───────────────────────────────────────────────────────────────────────
describe("leaving a pane holds it in place", () => {
  it("F1 scrolled away with the wheel: same document, step kept while away; back, it plays on to the end", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(8), FILL(3000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await start(page, spec);
    const doc = await docId(await frameOf(page, spec));
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 2500);
    await until(async () => expect(await outOfView(page, frameSel(spec))).toBe(true));
    const k = await settledK(page, spec);
    expect(k).toBeLessThan(8);
    await sleep(3000);
    expect(await capK(page, spec)).toBe(k);
    expect(await docId(await frameOf(page, spec))).toBe(doc);
    await page.mouse.wheel(0, -2500);
    await until(async () => expect(await capK(page, spec)).toBe(8), 30_000);
    expect(await docId(await frameOf(page, spec))).toBe(doc);
  });

  it("F2 panes above grow without input: the site never scrolls; the pane holds while out of view", async (ctx) => {
    if (!browser) return ctx.skip();
    const grow = `function Grow() { const [g, set] = useState(100); useEffect(() => { const on = () => set(1000); addEventListener("mk-grow", on); return () => removeEventListener("mk-grow", on); }, []); return h("div", { style: { height: g } }, "grow"); }\n`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [`{ title: "Grow", proposed: h(Grow) }`, SCRIPT(12), FILL(2000)], grow) });
    const { page } = await open(`${await serve(root)}/#${A}`, { height: 1000 });
    await shows(page, "TITLE_A");
    const spec = `${A}/2/proposed`;
    expect(await outOfView(page, `[data-pane-health="${spec}"]`)).toBe(false);
    await start(page, spec);
    expect(await scrollY(page)).toBe(0);
    await page.evaluate(() => dispatchEvent(new Event("mk-grow")));
    await until(async () => expect(await outOfView(page, frameSel(spec))).toBe(true));
    const k = await settledK(page, spec);
    await sleep(2000);
    expect(await scrollY(page)).toBe(0);
    expect(await capK(page, spec)).toBe(k);
    expect(await page.locator(frameSel(spec)).count()).toBe(1);
  });

  it("F3 clicks on another pane, a theme button and another pane's segment never stop a playing pane", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(30), SCRIPT(30)]) });
    const { page } = await open(`${await serve(root)}/#${A}`, { height: 1400 });
    await shows(page, "TITLE_A");
    const a = `${A}/1/proposed`, b = `${A}/2/proposed`;
    await start(page, a);
    await page.click(play(b));
    await page.click(".mk-bar .mk-theme button >> nth=1");
    await page.click(`[data-pane-health="${b}"] .mk-seg >> nth=2`);
    const k = await capK(page, a);
    await until(async () => expect(await capK(page, a)).toBeGreaterThan(k + 1), 10_000);
    expect(await page.locator(frameSel(a)).count()).toBe(1);
  });

  it("F4 a hidden tab holds 5 started panes; shown again, each resumes from its own step, no Play overlay", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", Array.from({ length: 5 }, () => SCRIPT(30))) });
    const { page } = await open(`${await serve(root)}/#${A}`, { height: 1900 });
    await shows(page, "TITLE_A");
    const specs = [1, 2, 3, 4, 5].map((n) => `${A}/${n}/proposed`);
    for (const s of specs) await page.click(play(s));
    for (const s of specs) await until(async () => expect(await capK(page, s)).toBeGreaterThanOrEqual(1), 40_000);
    await setTabHidden(page, true);
    await sleep(1200);
    const held = await Promise.all(specs.map((s) => capK(page, s)));
    await sleep(4000);
    expect(await Promise.all(specs.map((s) => capK(page, s)))).toEqual(held);
    await setTabHidden(page, false);
    for (const [i, s] of specs.entries()) await until(async () => expect(await capK(page, s)).toBeGreaterThan(held[i]), 10_000);
    expect(await page.locator("iframe[data-pane]").count()).toBe(5);
    expect(await page.locator("[data-mk-play]").count()).toBe(0);
  });

  it("F5 a fourth pane held out of view unloads the longest held one, which says why; the other three stay", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(40), FILL(1500), SCRIPT(40), FILL(1500), SCRIPT(40), FILL(1500), SCRIPT(40), FILL(2500)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const specs = [1, 3, 5, 7].map((n) => `${A}/${n}/proposed`);
    for (const s of specs) {
      await centre(page, `[data-pane-health="${s}"]`);
      await start(page, s);
    }
    await centre(page, article(8));
    const first = specs[0];
    await until(async () => expect(await page.locator(`${play(first)} [data-mk-evicted]`).count()).toBe(1), 10_000);
    expect(await page.locator(`${play(first)}`).textContent()).toContain("Unloaded while off screen");
    for (const s of specs.slice(1)) expect(await page.locator(frameSel(s)).count(), s).toBe(1);
  });

  it("F6 five started panes: one shown fullscreen for 2 s, then left; all five keep their documents", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", Array.from({ length: 5 }, () => SCRIPT(40))) });
    const { page } = await open(`${await serve(root)}/#${A}`, { height: 1900 });
    await shows(page, "TITLE_A");
    if (!(await page.evaluate(() => document.fullscreenEnabled))) return ctx.skip();
    const specs = [1, 2, 3, 4, 5].map((n) => `${A}/${n}/proposed`);
    for (const s of specs) await page.click(play(s));
    for (const s of specs) await until(async () => expect(await capK(page, s)).toBeGreaterThanOrEqual(1), 40_000);
    const docs = await Promise.all(specs.map(async (s) => docId(await frameOf(page, s))));
    await page.click(`[data-pane-health="${specs[0]}"] .mk-fs-btn`);
    await until(async () => expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true));
    await sleep(2000);
    await page.evaluate(() => document.exitFullscreen());
    await sleep(1000);
    expect(await page.locator("[data-mk-play]").count()).toBe(0);
    expect(await Promise.all(specs.map(async (s) => docId(await frameOf(page, s))))).toEqual(docs);
  });

  it("F7 pane time stands still while held", async (ctx) => {
    if (!browser) return ctx.skip();
    const clock = `function Now() { const [t, set] = useState(Date.now()); useEffect(() => { const i = setInterval(() => set(Date.now()), 100); return () => clearInterval(i); }, []); return h("div", { "data-testid": "now" }, String(t)); }\n`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(40, "h(Now)"), FILL(3000)], clock) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await start(page, spec);
    const fr = await frameOf(page, spec);
    const now = async () => Number(await fr.locator("[data-testid=now]").textContent());
    const t0 = await now();
    await scrollToY(page, 3000);
    await until(async () => expect(await outOfView(page, frameSel(spec))).toBe(true));
    await sleep(10_000);
    await scrollToY(page, 0);
    await sleep(300);
    expect(Math.abs((await now()) - t0)).toBeLessThan(1000);
  });

  it("F8 held while measuring: the stage arrives only after the return, at the full-run height", async (ctx) => {
    if (!browser) return ctx.skip();
    const grower = `function Grower() { const [n, set] = useState(0); return h("div", null, h("button", { "data-testid": "grow", onClick: () => set((x) => x + 1) }, "grow"), ...Array.from({ length: n }, (_, i) => h("div", { key: i, style: { height: 60 } }, "row " + i))); }\n`;
    const steps = `[${Array.from({ length: 6 }, (_, i) => `{ say: "grow ${i + 1}", target: "grow", act: "click" }`).join(", ")}]`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [`{ title: "G", loop: false, proposed: h(Grower), script: ${steps} }`, FILL(3000)], grower) });
    const url = await serve(root);
    const spec = `${A}/1/proposed`;
    // Reference: a measuring run never held.
    const ref = await open(`${url}/#${A}`);
    await shows(ref.page, "TITLE_A");
    await ref.page.click(play(spec));
    await until(async () => expect(await ref.page.locator(frameSel(spec)).getAttribute("data-mk-stage")).toBe("done"), 40_000);
    const fullH = await ref.page.locator(frameSel(spec)).evaluate((el: HTMLIFrameElement) => el.style.height);
    const { page } = await open(`${url}/#${A}`);
    await shows(page, "TITLE_A");
    await page.click(play(spec));
    await scrollToY(page, 3000);
    await sleep(20_000);
    expect(await page.locator(frameSel(spec)).getAttribute("data-mk-stage")).toBe("measuring");
    await scrollToY(page, 0);
    await until(async () => expect(await page.locator(frameSel(spec)).getAttribute("data-mk-stage")).toBe("done"), 30_000);
    expect(await page.locator(frameSel(spec)).evaluate((el: HTMLIFrameElement) => el.style.height)).toBe(fullH);
  });

  it("F9 a hot update changing the script unloads the started pane: Play overlay, 4 segments", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(6)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await start(page, spec, 3);
    write(root, `mockups/${A}/mock.tsx`, src("TITLE_A", [SCRIPT(4)]));
    await until(async () => expect(await page.locator(play(spec)).count()).toBe(1), 10_000);
    expect(await page.locator(`[data-pane-health="${spec}"] .mk-seg`).count()).toBe(4);
    expect(await page.locator(frameSel(spec)).count()).toBe(0);
  });

  it("F10 a steps player scrolled away mid-play shows its step while away and continues after the return", async (ctx) => {
    if (!browser) return ctx.skip();
    const steps = `[${["one", "two", "three", "four"].map((l) => `{ label: "${l}", proposed: "${l.toUpperCase()}" }`).join(", ")}]`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [`{ title: "P", play: true, steps: ${steps} }`, FILL(3000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const label = () => page.locator(".mk-dot-l").textContent();
    await page.click(".mk-player .mk-play-ov");
    await until(async () => expect(await label()).toMatch(/^1b /), 10_000);
    await scrollToY(page, 3000);
    await sleep(10_000);
    expect(await label()).toMatch(/^1b /);
    await scrollToY(page, 0);
    await until(async () => expect(await label()).toMatch(/^1c /), 5000);
  });
});

// ── group 6: reference navigation is bounded ────────────────────────────────────────────────────────────────────────
describe("reference navigation is bounded", () => {
  it("F19 late thumbnails (refetched after an update) never scroll the reviewer's page", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(3), FILL(3000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    await page.route(/__mock\/thumbs/, async (route: any) => { await sleep(1000); await route.continue(); });
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, 600);
    await until(async () => expect(await scrollY(page)).toBeGreaterThan(0));
    await sleep(500);
    const y = await scrollY(page);
    write(root, `mockups/${B}/mock.tsx`, src("TITLE_B", [FILL(100)]));
    await shows(page, "TITLE_B", 5000);
    await sleep(2500);
    expect(await scrollY(page)).toBe(y);
  });

  it("F20 a cold deep link to a ring scrolls to it once and highlights it", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(1500), `{ title: "R", proposed: h("div", null, ${RING(1)}) }`, FILL(2000)]) });
    const { page } = await open(`${await serve(root)}/#${A}/2/proposed/1`);
    const ring = page.locator(`${article(2)} .mk-ring`);
    await until(async () => expect(await ring.getAttribute("class")).toContain("mk-hit"), 10_000);
    expect(await ring.evaluate((el: Element) => { const b = el.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })).toBe(true);
    const y = await scrollY(page);
    await sleep(2000);
    expect(await scrollY(page)).toBe(y);
  });

  it("F22 the reviewer's wheel over a pane ends a reference navigation: no programmatic scroll after it", async (ctx) => {
    if (!browser) return ctx.skip();
    const late = `function LateRing() { const [on, set] = useState(false); useEffect(() => { const t = setTimeout(() => set(true), 4000); return () => clearTimeout(t); }, []); return h("div", { style: { height: 300 } }, on ? ${RING(1, "late")} : "waiting"); }\n`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(2500), ISO("h(LateRing)"), FILL(2000)], late) });
    const { page } = await open(`${await serve(root)}/#${A}/2/proposed/1`);
    const spec = `${A}/2/proposed`;
    await page.waitForSelector(frameSel(spec), { timeout: 30_000 });
    const box = await page.locator(frameSel(spec)).boundingBox();
    await page.mouse.move(box.x + 50, box.y + 50);
    await page.mouse.wheel(0, -300);
    await sleep(800);
    const y = await scrollY(page);
    await sleep(5000);
    expect(await scrollY(page)).toBe(y);
  });

  it("F23 a reference to a scripted pane's step highlights the segment and never starts the pane", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [SCRIPT(4)]) });
    const spec = `${A}/1/proposed`;
    const { page } = await open(`${await serve(root)}/#${spec}/step-3`);
    const seg = page.locator(`[data-pane-health="${spec}"] .mk-seg >> nth=2`);
    await until(async () => expect(await seg.getAttribute("class")).toContain("mk-hit"), 15_000);
    await sleep(1000);
    expect(await page.locator(frameSel(spec)).count()).toBe(0);
  });
});

// ── group 7: a reload keeps the reviewer's place ────────────────────────────────────────────────────────────────────
describe("a reload keeps the reviewer's place", () => {
  const tall = () => src("TITLE_A", [FILL(1500), FILL(1500), FILL(1500), FILL(1500)]);

  it("F24 a reload restores the scroll position of the shown mock", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: tall() });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    await scrollToY(page, 2400);
    await page.reload();
    await shows(page, "TITLE_A");
    await until(async () => expect(Math.abs((await scrollY(page)) - 2400)).toBeLessThanOrEqual(2), 10_000);
  });

  it("F25 a reload at a deep reference restores the saved position, not the ring's", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(1000), FILL(1000), `{ title: "R", proposed: h("div", null, ${RING(2)}) }`, FILL(4000)]) });
    const { page } = await open(`${await serve(root)}/#${A}/3/proposed/2`);
    await until(async () => expect(await page.locator(`${article(3)} .mk-ring`).getAttribute("class")).toContain("mk-hit"), 15_000);
    await page.evaluate(() => scrollBy(0, 1500));
    const y = await scrollY(page);
    await page.reload();
    await shows(page, "TITLE_A");
    await until(async () => expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(2), 10_000);
    await sleep(2000);
    expect(Math.abs((await scrollY(page)) - y)).toBeLessThanOrEqual(2);
  });

  it("F26 a reload with the retry marker restores the place", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: tall() });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    await scrollToY(page, 1800);
    await page.evaluate(() => location.replace(`${location.pathname}?__mock_retry=1${location.hash}`));
    await page.waitForURL(/__mock_retry=1/);
    await shows(page, "TITLE_A");
    await until(async () => expect(Math.abs((await scrollY(page)) - 1800)).toBeLessThanOrEqual(2), 10_000);
  });

  it("F27 the default mock is pinned in the address: a newer mock never switches the view, also after a reload", async (ctx) => {
    if (!browser) return ctx.skip();
    const A2 = "2026-12-05-a", B2 = "2026-12-06-b";
    const root = fixture({ [`mockups/${A2}`]: src("TITLE_A2", [FILL(100)]) });
    const { page } = await open(`${await serve(root)}/`);
    await shows(page, "TITLE_A2");
    await until(() => expect(page.url().endsWith(`#${A2}`)).toBe(true));
    write(root, `mockups/${B2}/mock.tsx`, src("TITLE_B2", [FILL(100)]));
    await shows(page, "TITLE_B2", 5000);
    expect(await page.locator(`section[data-mk-locate-checked="${A2}"]`).count()).toBe(1);
    await page.reload();
    await until(async () => expect(await page.locator(`section[data-mk-locate-checked="${A2}"]`).count()).toBe(1), 30_000);
  });

  it("F28 in an opaque frame a reload throws nothing and the notice names scroll restore", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: tall() });
    const url = await serve(root);
    const ctx2 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    const page = await ctx2.newPage();
    pages.push(page);
    const errors: string[] = [];
    page.on("pageerror", (e: Error) => errors.push(`${e.name}: ${e.message}`));
    await page.route(`${url}/**`, async (route: any) => {
      try { const r = await route.fetch(); await route.fulfill({ response: r, headers: { ...r.headers(), "access-control-allow-origin": "*" } }); } catch { await route.abort().catch(() => undefined); }
    });
    await page.route("http://mk-wrap.test/wrap", (route: any) => route.fulfill({ contentType: "text/html", body: `<!doctype html><iframe id="a" sandbox="allow-scripts" src="${url}/#${A}" style="width:1300px;height:850px"></iframe>` }));
    await page.goto("http://mk-wrap.test/wrap");
    const note = page.frameLocator("#a").getByTestId("mk-opaque-note");
    await until(async () => expect(await note.textContent()).toContain("scroll restore after reload"), 30_000);
    const frame = page.frames().find((f: any) => f.url().startsWith(url));
    await frame.evaluate(() => location.reload());
    await until(async () => expect(await note.textContent()).toContain("scroll restore after reload"), 30_000);
    await sleep(1000);
    expect(errors).toEqual([]);
  });
});

// ── group 8: lazy panes mount one at a time ─────────────────────────────────────────────────────────────────────────
/** Records every pane iframe the shell inserts: `[spec, ms, its pane's distance from the viewport centre, the nearest still-unmounted lazy pane's distance (near = within NEAR_PX 600, as the queue)]` at insert; distances of `.mk-phone-wrap`, the element the queue ranks on `window.mkInserted` (top document only). */
const RECORD_INSERTS = `if (window === window.top) { window.mkInserted = []; const d = (x) => { const b = x.closest(".mk-phone-wrap")?.getBoundingClientRect(); return b ? Math.abs(b.top + b.height / 2 - innerHeight / 2) : -1; }; new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) { const f = n.matches?.("iframe[data-pane]") ? [n] : [...(n.querySelectorAll?.("iframe[data-pane]") ?? [])]; for (const x of f) window.mkInserted.push([x.dataset.pane, performance.now(), d(x), Math.min(Infinity, ...[...document.querySelectorAll(".mk-phone-wrap")].filter((p) => { const r = p.getBoundingClientRect(); return p.querySelector(".mk-iso-ph") && !p.querySelector("iframe[data-pane]") && r.bottom > -600 && r.top < innerHeight + 600; }).map((p) => d(p)))]); } }).observe(document, { childList: true, subtree: true }); }`;

describe("lazy panes mount one at a time", () => {
  it("F21 a deep link into a lazy pane far below mounts that pane before the other queued ones and highlights the ring", async (ctx) => {
    if (!browser) return ctx.skip();
    const iso = ISO(`h("div", { style: { height: 150 } }, ${RING(1)})`);
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(4000), iso, iso, iso, iso, FILL(2000)]) });
    const target = `${A}/4/proposed`;
    const { page } = await open(`${await serve(root)}/#${target}/1`, { init: RECORD_INSERTS });
    const fr = await frameOf(page, target);
    await until(async () => expect(await fr.locator(".mk-ring.mk-hit").count()).toBe(1), 20_000);
    await until(async () => expect((await page.evaluate(() => (window as any).mkInserted)).length).toBeGreaterThanOrEqual(2), 10_000);
    const order: string[] = (await page.evaluate(() => (window as any).mkInserted)).map(([s]: [string]) => s);
    expect(order[0]).toBe(target);
  });

  it("F37 six lazy panes coming near at once mount one per task, nearest to the viewport centre first", async (ctx) => {
    if (!browser) return ctx.skip();
    const iso = ISO(`h("div", { style: { height: 120 } }, "pane")`);
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [FILL(3000), iso, iso, iso, iso, iso, iso, FILL(3000)]) });
    const { page } = await open(`${await serve(root)}/#${A}`, { init: RECORD_INSERTS });
    await shows(page, "TITLE_A");
    await sleep(1000);
    expect(await page.evaluate(() => (window as any).mkInserted.length)).toBe(0);
    await centre(page, article(4));
    await until(async () => expect(await page.evaluate(() => (window as any).mkInserted.length)).toBe(6), 15_000);
    const ins: [string, number, number, number][] = await page.evaluate(() => (window as any).mkInserted);
    for (let i = 1; i < ins.length; i++) expect(ins[i][1], `${ins[i][0]} after ${ins[i - 1][0]}`).toBeGreaterThan(ins[i - 1][1]);
    // Each choice was nearest when it was made: compared at its own insert, never after later mounts moved the panes.
    for (const [spec, , d, rest] of ins) { expect(d, spec).toBeGreaterThanOrEqual(0); expect(d, spec).toBeLessThanOrEqual(rest + 1); }
  });
});

// ── group 9: pane height without polling ────────────────────────────────────────────────────────────────────────────
describe("pane height follows content without polling", () => {
  const isoHeight = (page: any, spec: string): Promise<number> => page.locator(frameSel(spec)).evaluate((el: HTMLIFrameElement) => el.getBoundingClientRect().height);

  it("F34 a 300 ms height transition: the pane frame ends at the expanded height, no inner scrollbar", async (ctx) => {
    if (!browser) return ctx.skip();
    const exp = `function Exp() { const [o, set] = useState(false); useEffect(() => { const on = () => set(true); addEventListener("mk-expand", on); return () => removeEventListener("mk-expand", on); }, []); return h("div", { "data-testid": "panel", style: { height: o ? 420 : 100, transition: "height 300ms", overflow: "hidden" } }, "panel"); }\n`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [ISO("h(Exp)")], exp) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    const spec = `${A}/1/proposed`;
    const fr = await frameOf(page, spec);
    await until(async () => expect(await fr.locator("[data-testid=panel]").count()).toBe(1), 20_000);
    await sleep(500);
    await fr.evaluate(() => new Promise<void>((r) => { addEventListener("transitionend", () => r(), { once: true }); dispatchEvent(new Event("mk-expand")); }));
    await until(async () => {
      const [sh, ch] = await fr.evaluate(() => [document.documentElement.scrollHeight, document.documentElement.clientHeight]);
      expect(Math.abs((await isoHeight(page, spec)) - sh)).toBeLessThanOrEqual(1);
      expect(sh).toBeLessThanOrEqual(ch);
    }, 300);
  });

  it("F35 text growing inside an absolutely positioned element grows the pane frame by the same amount", async (ctx) => {
    if (!browser) return ctx.skip();
    // An absolutely positioned portal under body (a popover): the canvas (paint containment) is not its containing block.
    const abs = `import { createPortal } from "react-dom";\nfunction Pop() { return createPortal(h("div", { "data-testid": "abs", style: { position: "absolute", top: 0, left: 0, width: 200 } }, h("div", { style: { height: 300 } }, "text")), document.body); }\n`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [ISO(`h("div", null, "base", h(Pop))`)], abs) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    const spec = `${A}/1/proposed`;
    const fr = await frameOf(page, spec);
    await until(async () => expect(await fr.locator("[data-testid=abs]").count()).toBe(1), 20_000);
    await sleep(1000);
    const h0 = await isoHeight(page, spec);
    await fr.evaluate(() => { const d = document.createElement("div"); d.style.height = "200px"; d.textContent = "more"; document.querySelector("[data-testid=abs]")!.append(d); });
    await until(async () => expect(Math.abs((await isoHeight(page, spec)) - (h0 + 200))).toBeLessThanOrEqual(2), 2000);
  });

  it("F36 an idle pane document registers no interval timer of the site", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [ISO(`h("div", null, "idle")`)]) });
    const init = `window.mkIntervals = []; const _si = window.setInterval; window.setInterval = function (...a) { window.mkIntervals.push(String(new Error().stack)); return _si.apply(this, a); };`;
    const { page } = await open(`${await serve(root)}/#${A}`, { init });
    const fr = await frameOf(page, `${A}/1/proposed`);
    await until(async () => expect(await fr.locator("body").textContent()).toContain("idle"), 20_000);
    await sleep(3000);
    const site = (await fr.evaluate(() => (window as any).mkIntervals as string[])).filter((s: string) => /\/site\/[\w-]+\.tsx?/.test(s));
    expect(site).toEqual([]);
  });
});

// ── group 10: spotlight tracks only while moving ────────────────────────────────────────────────────────────────────
describe("the spotlight tracks only while its target moves", () => {
  const target = `h("div", null, h("div", { "data-testid": "above" }), h("button", { "data-testid": "tgt", style: { margin: 20, width: 80, height: 40, transition: "transform 300ms" } }, "target"))`;
  /** A pane resting on its final `spot` step. */
  async function resting() {
    const frame = `{ title: "Spot", loop: false, proposed: ${target}, script: [{ say: "one", act: "wait", target: "body" }, { say: "Here", act: "spot", target: "tgt" }] }`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [frame]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    const spec = `${A}/1/proposed`;
    await start(page, spec, 2);
    const fr = await frameOf(page, spec);
    await until(async () => expect(await fr.locator(".mk-spot").getAttribute("data-mk-follow")).toBe("off"), 5000);
    return fr;
  }
  /** Spot box vs target box (max abs difference of left/top/width/height). */
  const gap = (fr: any): Promise<number> => fr.evaluate(() => {
    const s = document.querySelector(".mk-spot")!.getBoundingClientRect();
    const t = document.querySelector("[data-testid=tgt]")!.getBoundingClientRect();
    return Math.max(Math.abs(s.left - t.left), Math.abs(s.top - t.top), Math.abs(s.width - t.width), Math.abs(s.height - t.height));
  });

  it("F29 at rest 5 s: not tracking, still marking its target", async (ctx) => {
    if (!browser) return ctx.skip();
    const fr = await resting();
    await sleep(5000);
    expect(await fr.locator(".mk-spot").getAttribute("data-mk-follow")).toBe("off");
    expect(await gap(fr)).toBeLessThanOrEqual(1);
  });

  it("F30 a CSS transition slides the target 200 px: the spot follows, then stops tracking", async (ctx) => {
    if (!browser) return ctx.skip();
    const fr = await resting();
    await fr.evaluate(() => new Promise<void>((r) => { const t = document.querySelector<HTMLElement>("[data-testid=tgt]")!; t.addEventListener("transitionend", () => r(), { once: true }); t.style.transform = "translateX(200px)"; }));
    await until(async () => expect(await gap(fr)).toBeLessThanOrEqual(1), 1000);
    await until(async () => expect(await fr.locator(".mk-spot").getAttribute("data-mk-follow")).toBe("off"), 2000);
  });

  it("F31 text inserted above moves the target: the spot follows within 2 frames", async (ctx) => {
    if (!browser) return ctx.skip();
    const fr = await resting();
    const g = await fr.evaluate(() => new Promise<number>((r) => {
      const d = document.createElement("div"); d.style.height = "120px"; d.textContent = "inserted";
      document.querySelector("[data-testid=above]")!.append(d);
      requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        const s = document.querySelector(".mk-spot")!.getBoundingClientRect(), t = document.querySelector("[data-testid=tgt]")!.getBoundingClientRect();
        r(Math.abs(s.top - t.top));
      })));
    }));
    expect(g).toBeLessThanOrEqual(1);
  });

  it("F32 a Web Animation moves the target: the spot follows to the final box and stops after", async (ctx) => {
    if (!browser) return ctx.skip();
    const fr = await resting();
    await fr.evaluate(() => document.querySelector("[data-testid=tgt]")!.animate([{ transform: "translateX(0)" }, { transform: "translateX(150px)" }], { duration: 300, fill: "forwards" }));
    await sleep(600);
    expect(await gap(fr)).toBeLessThanOrEqual(1);
    await until(async () => expect(await fr.locator(".mk-spot").getAttribute("data-mk-follow")).toBe("off"), 2000);
  });
});

// ── group 11: ring lines measured in batches ────────────────────────────────────────────────────────────────────────
describe("ring lines", () => {
  it("F33 six rings whose canvas changes class every frame for 60 frames: at most one batched measurement per frame", async (ctx) => {
    if (!browser) return ctx.skip();
    const rings = `h("div", { className: "anim", style: { display: "flex", gap: 30, padding: 30 } }, ${[1, 2, 3, 4, 5, 6].map((n) => RING(n)).join(", ")})`;
    const root = fixture({ [`mockups/${A}`]: src("TITLE_A", [`{ title: "Rings", proposed: ${rings} }`]) });
    const { page } = await open(`${await serve(root)}/#${A}`);
    await shows(page, "TITLE_A");
    await until(async () => expect(await page.locator(".mk-ring-line").count()).toBe(6));
    await sleep(500);
    const [flushes, frames] = await page.evaluate(() => new Promise<[number, number]>((r) => {
      const w = window as any;
      const f0 = w.__mkRingFlushes ?? 0;
      const el = document.querySelector(".anim")!;
      let n = 0;
      const tick = () => {
        if (n >= 60) return setTimeout(() => r([(w.__mkRingFlushes ?? 0) - f0, n]), 50);
        el.classList.toggle("alt"); n++;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    expect(flushes).toBeGreaterThan(0);
    expect(flushes).toBeLessThanOrEqual(frames);
    for (const inset of await page.locator(".mk-ring-line").evaluateAll((ls: HTMLElement[]) => ls.map((l) => l.style.inset))) expect(inset).toMatch(/px/);
  });
});
