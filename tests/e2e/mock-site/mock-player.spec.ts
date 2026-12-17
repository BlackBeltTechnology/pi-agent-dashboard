/**
 * L3 — scripted-frame player: play gate, step bar, leaving (holds in place: fix-mock-site-stability), thumbnails, fullscreen, pane scroll guard.
 * Config: playwright.mock-site.config.ts (self-started site, no docker harness).
 * See change: redesign-settings-ux-and-onboarding (test-plan P1, F1-F12, F14-F21, F28, F29, X3), and
 * mock-player-step-controls (fixed stage and pane scroll guard, moved onto Play).
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page, test } from "@playwright/test";
import { prepareMockSite } from "../../../packages/mockup-loop/src/mock-site/env.mjs";
import { main } from "../../../packages/mockup-loop/src/mock-site/headless.mjs";
import { thumbDir, thumbName } from "../../../packages/mockup-loop/src/mock-site/thumbs.mjs";
import { EARLY_FOCUS_PANE, GUARD_MOCK, LOCATE_MOCK, PLAYER_MOCK, readMarker, STAGE_MOCK, THUMB_MOCK } from "./fixture.js";

const M = () => readMarker();
const url = (h = "") => `${M().url}/${h ? `#${h}` : ""}`;
const ready = async (page: Page) => { await expect(page.locator(".mk-frame").first()).toBeVisible(); await page.waitForTimeout(300); };
const ST = STAGE_MOCK;
const G = GUARD_MOCK;
const PL = PLAYER_MOCK;
const TH = THUMB_MOCK;
const spec = (id: string, n: number) => `${id}/${n}/proposed`;
const iframe = (page: Page, sp: string) => page.locator(`iframe[data-pane="${sp}"]`);
const frameOf = async (page: Page, sp: string) => (await (await iframe(page, sp).elementHandle())!.contentFrame())!;
const staged = (page: Page, sp: string, timeout = 20_000) => expect(iframe(page, sp)).toHaveAttribute("data-mk-stage", "done", { timeout });
const heightOf = (page: Page, sp: string) => iframe(page, sp).evaluate((el) => parseFloat((el as HTMLElement).style.height));
const topOf = (l: Locator) => l.evaluate((el) => el.getBoundingClientRect().top + scrollY);
const hostY = (page: Page) => page.evaluate(() => window.scrollY);
const bar = (page: Page, sp: string) => page.locator(`[data-pane-health="${sp}"]`);
const label = (page: Page, sp: string) => bar(page, sp).locator(".mk-seek-cap");
const pp = (page: Page, sp: string) => bar(page, sp).locator(".mk-pp");
const seg = (page: Page, sp: string, k: number) => page.locator(`[id="r-${sp}/step-${k}"]`);
const playBtn = (page: Page, sp: string) => page.locator(`[data-mk-play="${sp}"]`);
/** Start a scripted pane: scroll its overlay into view, click Play, wait for the pane document. */
const play = async (page: Page, sp: string) => {
  await playBtn(page, sp).scrollIntoViewIfNeeded();
  await playBtn(page, sp).click();
  await expect(iframe(page, sp)).toHaveCount(1);
};
const AT_END = /^(\d+)\/\1\b/;
const open = async (page: Page, h: string) => { await page.goto(url(h)); await ready(page); };

// ── Play gate ──────────────────────────────────────────────────────────────────

test("P1: opening a page with a Locate walk and scripted frames loads no scripted pane document, scrolled to the bottom", async ({ page }) => {
  const docs: string[] = [];
  page.on("request", (r) => { if (r.url().includes("?pane=")) docs.push(decodeURIComponent(r.url())); });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, PL);
  for (let i = 0; i < 4; i++) { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await page.waitForTimeout(500); }
  expect(docs).toEqual([]);
});

test("F1: clicking one Play mounts exactly that pane's iframe, with &mkOnce=1", async ({ page }) => {
  await open(page, PL);
  const sp = spec(PL, 6);
  await play(page, sp);
  await expect(page.locator("iframe[data-pane]")).toHaveCount(1);
  expect(await iframe(page, sp).getAttribute("src")).toContain("&mkOnce=1");
});

test("F2: a started 3-step pane plays once: 3/3, Replay, and the label stays put", async ({ page }) => {
  await open(page, PL);
  const sp = spec(PL, 6);
  await play(page, sp);
  await expect(label(page, sp)).toHaveText("3/3 inc 3", { timeout: 40_000 });
  await expect(pp(page, sp)).toHaveText("Replay");
  await page.waitForTimeout(4000);
  await expect(label(page, sp)).toHaveText("3/3 inc 3");
});

test("F3: Replay restarts from step 1 on fresh state and plays to the end again", async ({ page }) => {
  await open(page, PL);
  const sp = spec(PL, 6);
  await play(page, sp);
  await expect(label(page, sp)).toHaveText("3/3 inc 3", { timeout: 40_000 });
  await pp(page, sp).click();
  const f = page.frameLocator(`iframe[data-pane="${sp}"]`);
  await expect(label(page, sp)).toHaveText(/^1\/3/, { timeout: 20_000 });
  await expect(f.getByTestId("count")).toHaveText("count: 1"); // fresh state, not 4
  await expect(label(page, sp)).toHaveText("3/3 inc 3", { timeout: 40_000 });
});

test("F4: a segment of a not-started pane mounts it and plays just that step (3/7, Play)", async ({ page }) => {
  await open(page, PL);
  const sp = spec(PL, 1);
  await seg(page, sp, 3).scrollIntoViewIfNeeded();
  await seg(page, sp, 3).click();
  await expect(iframe(page, sp)).toHaveCount(1);
  await expect(label(page, sp)).toHaveText("3/7 inc 3", { timeout: 40_000 });
  await expect(pp(page, sp)).toHaveText("Play");
  await expect(page.frameLocator(`iframe[data-pane="${sp}"]`).getByTestId("count")).toHaveText("count: 3");
});

test("F5: a segment clicked while playing converges to that step and holds (6/7)", async ({ page }) => {
  await open(page, PL);
  const sp = spec(PL, 1);
  await play(page, sp);
  await expect(label(page, sp)).toHaveText(/^[12]\/7/, { timeout: 30_000 });
  await seg(page, sp, 6).click();
  await expect(label(page, sp)).toHaveText("6/7 inc 6", { timeout: 40_000 });
  await expect(pp(page, sp)).toHaveText("Play");
  await page.waitForTimeout(2500);
  await expect(label(page, sp)).toHaveText("6/7 inc 6");
});

test("F6: after a failed step, Replay loads a new pane document and restarts at 1/N", async ({ page }) => {
  test.setTimeout(90_000);
  await open(page, PL);
  const sp = spec(PL, 2);
  await play(page, sp);
  await expect(bar(page, sp).locator(".mk-health-err")).toBeVisible({ timeout: 30_000 });
  await expect(pp(page, sp)).toHaveText("Replay");
  await (await frameOf(page, sp)).evaluate(() => { (window as unknown as { __old?: number }).__old = 1; });
  await pp(page, sp).click();
  const seen = new Set<string>();
  const end = Date.now() + 30_000;
  while (Date.now() < end && !seen.has("1/3")) { seen.add(((await label(page, sp).textContent()) ?? "").split(" ")[0]); await page.waitForTimeout(40); }
  expect(seen.has("1/3")).toBe(true);
  expect(await (await frameOf(page, sp)).evaluate(() => (window as unknown as { __old?: number }).__old)).toBeUndefined();
});

test("F7: a 200-char caption and a failing step keep the bar's height; the next frame does not move", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1600 });
  await open(page, PL);
  const sp = spec(PL, 3);
  const next = page.locator(`[id="r-${PL}/4"]`);
  await bar(page, sp).scrollIntoViewIfNeeded();
  const h0 = await bar(page, sp).evaluate((el) => el.getBoundingClientRect().height);
  await playBtn(page, sp).click();
  await staged(page, sp); // no thumbnail here: the measured stage replaces the placeholder height once
  const t0 = await topOf(next);
  await expect(bar(page, sp).locator(".mk-health-err")).toBeVisible({ timeout: 30_000 });
  expect(await bar(page, sp).evaluate((el) => el.getBoundingClientRect().height)).toBe(h0);
  expect(await topOf(next)).toBe(t0);
});

// ── Leaving ────────────────────────────────────────────────────────────────────

const LONG = spec(PL, 5);
const SIBLING = spec(PL, 6);

/** Completed steps shown in a pane's bar. */
const stepOf = async (page: Page, sp: string) => Number(((await label(page, sp).textContent()) ?? "").split("/")[0]);
/** Held: same document, and no further step for 2 s (a step in flight when it left may finish first). */
const expectHeld = async (page: Page, sp: string) => {
  await expect(iframe(page, sp)).toHaveCount(1);
  await page.waitForTimeout(1200);
  const k = await stepOf(page, sp);
  await page.waitForTimeout(2000);
  expect(await stepOf(page, sp)).toBe(k);
  await expect(iframe(page, sp)).toHaveCount(1);
  return k;
};
/** Back in view: it plays on from the held step. */
const expectResumes = async (page: Page, sp: string, from: number) => {
  await iframe(page, sp).scrollIntoViewIfNeeded();
  await expect.poll(() => stepOf(page, sp), { timeout: 30_000 }).toBeGreaterThan(from);
};
const docOf = async (page: Page, sp: string) => (await frameOf(page, sp)).evaluate(() => performance.timeOrigin);

test("F8: wheel over the page header scrolls the playing pane away: held in place, resumes when back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, PL);
  await play(page, LONG);
  await expect.poll(() => stepOf(page, LONG), { timeout: 20_000 }).toBeGreaterThan(0);
  const doc = await docOf(page, LONG);
  await page.mouse.move(600, 20);
  await page.mouse.wheel(0, 3000);
  await expect(iframe(page, LONG)).not.toBeInViewport({ timeout: 10_000 });
  const k = await expectHeld(page, LONG);
  await expectResumes(page, LONG, k);
  expect(await docOf(page, LONG)).toBe(doc);
});

test("F9: wheel over another pane: the pane that leaves the screen holds, its document stays", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1400 }); // both panes on screen
  await open(page, PL);
  await play(page, SIBLING);
  await play(page, LONG);
  // The pointer rests on the other pane's step bar: the fixture app's CSS sets `overscroll-behavior: none` in pane
  // documents, so a wheel over a staged pane iframe never scrolls the page at all (not a site behaviour).
  const box = (await bar(page, SIBLING).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const inView = () => iframe(page, LONG).evaluate((el) => el.getBoundingClientRect().bottom > 0);
  for (let i = 0; i < 12 && (await inView()); i++) { await page.mouse.wheel(0, 400); await page.waitForTimeout(150); }
  await expect(iframe(page, LONG)).not.toBeInViewport({ timeout: 10_000 });
  await expectHeld(page, LONG);
});

test("F10: a scrollbar-style pointerdown, or a reference link, that scrolls the pane away holds it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, PL);
  await play(page, LONG);
  await page.mouse.move(1270, 400);
  await page.mouse.down();
  await page.evaluate(() => scrollTo(0, 3000));
  await page.mouse.up();
  const k = await expectHeld(page, LONG);
  await expectResumes(page, LONG, k);
  await page.evaluate((id) => document.querySelector<HTMLElement>(`a.mk-ov-card[href="#${id}/8"]`)!.click(), PL);
  await expect(iframe(page, LONG)).not.toBeInViewport({ timeout: 10_000 });
  const k2 = await expectHeld(page, LONG);
  await expectResumes(page, LONG, k2);
});

test("F11: a pane above growing by 900 px without input: the site never scrolls the page; the pane holds, then resumes", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, PL);
  await play(page, LONG);
  await expect(label(page, LONG)).toHaveText(/^\d+\/10/, { timeout: 20_000 });
  const y = await hostY(page);
  await page.evaluate(() => { document.querySelector<HTMLElement>("[data-testid=grower]")!.style.height = "900px"; });
  await page.waitForTimeout(1000);
  expect(await hostY(page)).toBe(y);
  await expect(iframe(page, LONG)).not.toBeInViewport({ timeout: 10_000 });
  const k = await expectHeld(page, LONG);
  expect(await hostY(page)).toBe(y);
  await expectResumes(page, LONG, k);
});

test("F12: a hidden tab holds the playing pane (same document); opening another mock unloads it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, PL);
  await play(page, LONG);
  await expect.poll(() => stepOf(page, LONG), { timeout: 20_000 }).toBeGreaterThan(0);
  const doc = await docOf(page, LONG);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { get: () => true, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  const k = await expectHeld(page, LONG);
  await page.evaluate(() => { Object.defineProperty(document, "hidden", { get: () => false, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await expect.poll(() => stepOf(page, LONG), { timeout: 30_000 }).toBeGreaterThan(k);
  expect(await docOf(page, LONG)).toBe(doc);
  await page.evaluate((id) => { location.hash = id; }, TH);
  await expect(page.locator("iframe[data-pane]")).toHaveCount(0, { timeout: 10_000 });
});

test("F28: ?pane=<spec>/step-3 shows the state after step 3 and counts one completed run", async ({ page }) => {
  await page.goto(`${M().url}/?pane=${encodeURIComponent(`${spec(PL, 1)}/step-3`)}`);
  await expect(page.getByTestId("count")).toHaveText("count: 3", { timeout: 20_000 });
  await expect.poll(() => page.evaluate(() => (window as unknown as { __mkHealth?: { completed: number } }).__mkHealth?.completed), { timeout: 15_000 }).toBe(1);
});

test("F29: a pane resting on its final spot step: the previous segment removes the spotlight and shows the previous state", async ({ page }) => {
  await open(page, PL);
  const sp = spec(PL, 8);
  await play(page, sp);
  const f = page.frameLocator(`iframe[data-pane="${sp}"]`);
  await expect(label(page, sp)).toHaveText(/^3\/3/, { timeout: 40_000 });
  await expect(f.locator(".mk-spot")).toHaveCount(1);
  await seg(page, sp, 2).click();
  await expect(label(page, sp)).toHaveText("2/3 press b", { timeout: 30_000 });
  await expect(f.locator(".mk-spot")).toHaveCount(0);
  await expect(f.getByTestId("part")).toHaveText("state 2");
});

// ── Fullscreen ─────────────────────────────────────────────────────────────────

test("F20: fullscreen drops the column scale and zooms to fit; leaving restores the column scale", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, LOCATE_MOCK);
  await page.addStyleTag({ content: ".mk-locate-fit { max-width: 712px; }" }); // a 700 px column
  const sp = `${LOCATE_MOCK}/locate/proposed`;
  await play(page, sp);
  await staged(page, sp);
  const scaleOf = () => iframe(page, sp).evaluate((e) => e.getBoundingClientRect().width / (e as HTMLElement).offsetWidth);
  const k0 = await scaleOf();
  expect(k0).toBeLessThan(0.7);
  await bar(page, sp).locator(".mk-fs-btn").click();
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement), { timeout: 10_000 }).toBe(true);
  const box = page.locator(`[id="r-${sp}"] .mk-fs-box`);
  await expect.poll(async () => Number(await box.evaluate((e) => (e as HTMLElement).style.zoom || "0")), { timeout: 10_000 }).toBeGreaterThan(0);
  const { w, h, iw, ih, zoom } = await page.evaluate((s) => {
    const fr = document.querySelector<HTMLIFrameElement>(`iframe[data-pane="${s}"]`)!;
    return { w: fr.clientWidth, h: parseFloat(fr.style.height), iw: innerWidth, ih: innerHeight, zoom: Number((fr.closest(".mk-fs-box") as HTMLElement).style.zoom) };
  }, sp);
  expect(w).toBe(1100); // content width (the border is outside)
  expect(Math.abs(zoom - Math.min((0.96 * iw) / (w + 2), (ih - 72) / (h + 2)))).toBeLessThanOrEqual(0.01);
  await page.keyboard.press("Escape");
  if (await page.evaluate(() => !!document.fullscreenElement)) await page.evaluate(() => document.exitFullscreen());
  await expect.poll(() => page.evaluate(() => !!document.fullscreenElement)).toBe(false);
  await expect.poll(scaleOf, { timeout: 10_000 }).toBeCloseTo(k0, 1);
});

test("F21: no fullscreen control when document.fullscreenEnabled is false", async ({ page }) => {
  await page.addInitScript(() => { Object.defineProperty(document, "fullscreenEnabled", { get: () => false, configurable: true }); });
  await open(page, PL);
  await expect(bar(page, spec(PL, 6))).toBeVisible();
  await expect(page.locator(".mk-fs-btn")).toHaveCount(0);
});

// ── Thumbnails ─────────────────────────────────────────────────────────────────

const thumbJson = (sp: string, theme: string) => JSON.parse(fs.readFileSync(path.join(thumbDir(M().root), `${thumbName(sp, theme).slice(0, -4)}.json`), "utf8")) as { h: number; w: number; deps: { path: string }[] };
const dropThumbs = (id: string) => {
  const dir = thumbDir(M().root);
  if (!fs.existsSync(dir)) return;
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".json"))) {
    try { if (String(JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")).spec).startsWith(`${id}/`)) for (const e of [".json", ".png"]) fs.rmSync(path.join(dir, f.replace(/\.json$/, e)), { force: true }); } catch { /* skip */ }
  }
};
const bg = (page: Page, sp: string) => page.locator(`[id="r-${sp}"] .mk-iso-ph`).evaluate((e) => (e as HTMLElement).style.backgroundImage);
const phBox = (page: Page, sp: string) => page.locator(`[id="r-${sp}"] .mk-fs-box`).evaluate((e) => { const b = e.getBoundingClientRect(); return [b.width, b.height]; });

test.describe.serial("thumbnails", () => {
  test.beforeAll(async () => {
    test.setTimeout(400_000);
    dropThumbs(TH);
    const r = await main("thumbs", [TH, "--url", M().url], M().root);
    expect({ code: r.code, out: r.out }).toMatchObject({ code: 0 });
  });
  test.afterAll(() => dropThumbs(TH));

  test("F14: with a current thumbnail the pane's box never changes size on Play", async ({ page }) => {
    test.setTimeout(90_000);
    await open(page, TH);
    const sp = spec(TH, 1);
    await expect(page.locator(`[id="r-${sp}"] .mk-iso-ph`)).toBeVisible();
    const sizes: number[][] = [await phBox(page, sp)];
    await playBtn(page, sp).click();
    for (const ms of [300, 1200]) { await page.waitForTimeout(ms); sizes.push(await phBox(page, sp)); }
    await expect(label(page, sp)).toHaveText(AT_END, { timeout: 40_000 });
    sizes.push(await phBox(page, sp));
    for (const s of sizes) expect(s).toEqual(sizes[0]);
  });

  test("F15: first paint of a page with current thumbnails is at the thumbnails' heights, unchanged afterwards", async ({ page }) => {
    await page.goto(url(TH));
    const sps = [spec(TH, 1), spec(TH, 2)];
    for (const sp of sps) await expect(page.locator(`[id="r-${sp}"] .mk-iso-ph`)).toBeVisible();
    const heights = async () => Promise.all(sps.map(async (sp) => (await phBox(page, sp))[1]));
    const first = await heights();
    expect(first).toEqual(sps.map((sp) => thumbJson(sp, "dark").h + 2));
    await page.waitForTimeout(1500);
    expect(await heights()).toEqual(first);
  });

  test("F17: the thumbnail follows the theme; System resolves through prefers-color-scheme", async ({ page }) => {
    const sp = spec(TH, 2);
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page, TH);
    await page.getByRole("button", { name: "System", exact: true }).click();
    await expect.poll(() => bg(page, sp)).toContain(thumbName(sp, "dark"));
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect.poll(() => bg(page, sp)).toContain(thumbName(sp, "light"));
    await page.getByRole("button", { name: "System", exact: true }).click();
    await expect.poll(() => bg(page, sp)).toContain(thumbName(sp, "dark"));
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(() => bg(page, sp)).toContain(thumbName(sp, "light"));
    await page.reload(); await ready(page);
    await expect.poll(() => bg(page, sp)).toContain(thumbName(sp, "light"));
  });

  test("F18: the recorded height equals the live stage height, taller than the first state", async ({ page }) => {
    test.setTimeout(60_000);
    const sp = spec(TH, 1);
    await open(page, TH);
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    const rec = thumbJson(sp, "dark").h;
    expect(rec).toBeGreaterThan(300); // 120 first state + 300 block
    await play(page, sp);
    await staged(page, sp);
    expect(await heightOf(page, sp)).toBe(rec);
  });

  test("F19: the thumbnail command works on a site under a base path (/mocks/)", async () => {
    test.setTimeout(240_000);
    const prep = await prepareMockSite(M().root);
    if (!prep.ok) throw new Error(prep.error);
    const port = 21000 + Math.floor(Math.random() * 15000);
    const child = spawn(process.execPath, [prep.launcher, "--config", prep.generated, "--port", String(port), "--strictPort", "--base", "/mocks/"], { cwd: M().root, stdio: "ignore" });
    try {
      const origin = `http://localhost:${port}/mocks/`;
      await expect.poll(async () => (await fetch(`${origin}__mock/decisions`).then((r) => r.json()).catch(() => null))?.mockSite ?? false, { timeout: 90_000 }).toBe(true);
      dropThumbs(TH);
      const r = await main("thumbs", [TH, "--url", origin], M().root);
      expect({ code: r.code, out: r.out }).toMatchObject({ code: 0 });
      const idx = await fetch(`${origin}__mock/thumbs?mock=${TH}`).then((x) => x.json());
      expect(Object.keys(idx.thumbs).sort()).toEqual([spec(TH, 1), spec(TH, 2)]);
      expect(Object.keys(idx.thumbs[spec(TH, 1)]).sort()).toEqual(["dark", "light"]);
    } finally {
      child.kill("SIGKILL");
    }
  });

  test("F16: touching a file in a pane's dependencies drops its thumbnail: no image, NO THUMBNAIL <spec>", async ({ page }) => {
    test.setTimeout(90_000);
    dropThumbs(TH);
    const r = await main("thumbs", [TH, "--url", M().url], M().root);
    expect(r.code).toBe(0);
    const sp = spec(TH, 2);
    await open(page, TH);
    await expect(page.locator(`[id="r-${sp}"] .mk-iso-ph`)).toBeVisible();
    await expect(page.locator(".mk-problems")).not.toContainText("NO THUMBNAIL");
    expect(await bg(page, sp)).toContain(thumbName(sp, "dark").slice(0, 8));
    expect(thumbJson(sp, "dark").deps.some((d) => d.path.endsWith(`${TH}/mock.tsx`))).toBe(true);
    const file = path.join(M().root, "mockups", TH, "mock.tsx");
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(file, later, later);
    await expect.poll(async () => { await page.reload(); await ready(page); return page.locator(".mk-problems").textContent(); }, { timeout: 40_000 }).toContain(`NO THUMBNAIL ${sp}`);
    expect(await bg(page, sp)).toBe("");
  });
});

test("X3: when the thumbnail index answers 500 the page still renders; panes keep the plain overlay and say NO THUMBNAIL", async ({ page }) => {
  await page.route(/__mock\/thumbs\?/, (r) => r.fulfill({ status: 500, body: "boom" }));
  await open(page, TH);
  await expect(playBtn(page, spec(TH, 1))).toBeVisible();
  expect(await bg(page, spec(TH, 1))).toBe("");
  await expect(page.locator(".mk-problems")).toContainText(`NO THUMBNAIL ${spec(TH, 1)}`);
});

// ── Fixed stage (moved onto Play) ──────────────────────────────────────────────

test("measuring is bounded; loading cover at stored / placeholder height, no caption (stage, no thumbnail)", async ({ browser }) => {
  test.setTimeout(120_000);
  const sp = spec(ST, 3);
  for (const stored of [null, 700]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 1600 } });
    if (stored) await ctx.addInitScript(([k, v]) => sessionStorage.setItem(k, v), [`mk-h:${sp}`, String(stored)]);
    const page = await ctx.newPage();
    await open(page, `${ST}/3`);
    await play(page, sp);
    await expect(iframe(page, sp)).toHaveAttribute("data-mk-stage", "measuring");
    const t0 = Date.now();
    await expect(page.locator(`[id="r-${sp}"] .mk-phone-load`)).toBeVisible();
    await expect((await frameOf(page, sp)).locator(".mk-caption.on")).toHaveCount(0);
    await staged(page, sp, 17_000);
    expect(Date.now() - t0).toBeLessThanOrEqual(16_000);
    await expect(page.locator(`[id="r-${sp}"] .mk-phone-load`)).toHaveCount(0);
    await ctx.close();
  }
});

test("the site does not move while a script expands and collapses (stage)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 1600 });
  const sp = spec(ST, 1);
  await open(page, `${ST}/1`);
  await play(page, sp);
  await staged(page, sp);
  const h0 = await heightOf(page, sp);
  const below = page.locator(`[id="r-${ST}/2"]`);
  const t0 = await topOf(below);
  while (!AT_END.test((await label(page, sp).textContent()) ?? "")) {
    expect(await heightOf(page, sp)).toBe(h0);
    expect(await topOf(below)).toBe(t0);
    await page.waitForTimeout(250);
  }
  await expect(bar(page, sp).locator(".mk-health-err")).toHaveCount(0);
});

test("an edited mock is re-measured when played again (stage)", async ({ page }) => {
  test.setTimeout(150_000);
  const id = "2026-10-04-e2e-edit";
  const dir = path.join(M().root, "mockups", id);
  const src = (h: number) => `import { useState } from "react";
function Tall() { const [o, setO] = useState(false); return <div><button type="button" data-testid="g" onClick={() => setO(true)}>g</button>{o ? <div data-testid="tall" style={{ height: ${h} }}>tall</div> : null}</div>; }
export default { title: "E2E edit", category: "Fixture", frames: [{ title: "Edit", loop: false, proposed: <Tall />, script: [{ say: "grow", target: "g", act: "click", expect: "tall" }] }] };
`;
  const sp = spec(id, 1);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "mock.tsx"), src(900));
  try {
    const load = async () => { await page.goto(url(`${id}/1`)); await page.reload(); await play(page, sp); await staged(page, sp, 25_000); return heightOf(page, sp); };
    let h1 = 0;
    await expect.poll(async () => { h1 = await load(); return h1; }, { timeout: 60_000 }).toBeGreaterThan(900);
    fs.writeFileSync(path.join(dir, "mock.tsx"), src(500));
    await expect.poll(async () => Math.abs(h1 - (await load()) - 400), { timeout: 60_000 }).toBeLessThanOrEqual(2);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  await expect(page.locator(".mk-item", { hasText: "E2E edit" })).toHaveCount(0, { timeout: 15_000 });
});

test("a typed suggestion list is part of the stage (stage)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 2400 });
  const sp = spec(G, 5);
  await open(page, `${G}/5`);
  await play(page, sp);
  await staged(page, sp);
  const h0 = await heightOf(page, sp);
  const f = await frameOf(page, sp);
  await expect(f.getByTestId("sugg")).toHaveCount(1, { timeout: 15_000 });
  const bottom = await f.getByTestId("sugg").evaluate((el) => el.getBoundingClientRect().bottom + scrollY);
  expect(h0).toBeGreaterThanOrEqual(bottom);
});

test("content taller in the live run grows the stage once, never shrinks (stage)", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 2400 });
  const sp = spec(G, 6);
  await open(page, `${G}/6`);
  await play(page, sp);
  await staged(page, sp);
  const h0 = await heightOf(page, sp);
  const seen = [h0];
  const end = Date.now() + 8000;
  while (Date.now() < end) { const h = await heightOf(page, sp); if (h !== seen[seen.length - 1]) seen.push(h); await page.waitForTimeout(100); }
  expect(seen.length).toBeLessThanOrEqual(2);
  expect(Math.max(...seen)).toBeGreaterThanOrEqual(h0);
});

test("a failing step: the failure text is in the bar, counted once", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 2400 });
  const sp = spec(ST, 6);
  await open(page, `${ST}/6`);
  await play(page, sp);
  await expect(bar(page, sp).locator(".mk-health-err")).toBeVisible({ timeout: 40_000 });
  await expect(label(page, sp)).toHaveText(/^1\/2/);
});

// ── Pane scroll guard ──────────────────────────────────────────────────────────

/** Host scrolled so the pane's iframe top sits at `y` in the viewport. */
async function placePane(page: Page, sp: string, y: number) {
  const top = await topOf(iframe(page, sp));
  await page.evaluate((t) => scrollTo(0, t), top - y);
  await page.waitForTimeout(300);
  return hostY(page);
}
/** Load the guard mock at a 600 px viewport; the early-focus pane (frame 1) settled. */
async function guardPage(page: Page, frame: number) {
  await page.setViewportSize({ width: 1280, height: 600 });
  await open(page, `${G}/${frame}`);
  await expect((await frameOf(page, EARLY_FOCUS_PANE)).getByTestId("early")).toHaveCount(1, { timeout: 15_000 });
  await expect(page.locator(`[id="r-${EARLY_FOCUS_PANE}"] .mk-phone-load`)).toHaveCount(0);
}

test("module-level focus in the app module does not scroll the page (guard)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 260 }); // the pane is cut by the fold: a native focus scroll would move the page
  await open(page, G);
  const f = await frameOf(page, EARLY_FOCUS_PANE);
  await expect(f.getByTestId("early")).toHaveCount(1, { timeout: 15_000 });
  expect(await f.evaluate(() => (window as unknown as { __mkEarlyFocused?: boolean }).__mkEarlyFocused)).toBe(true); // focus landed
  await page.waitForTimeout(1000);
  expect(await hostY(page)).toBe(0);
});

test("component focus + scrollIntoView on open never scroll the page while it plays (guard)", async ({ page }) => {
  test.setTimeout(90_000);
  const sp = spec(G, 2);
  await guardPage(page, 2);
  await play(page, sp);
  await staged(page, sp);
  const y0 = await placePane(page, sp, 100);
  const f = await frameOf(page, sp);
  let focused = false;
  while (!AT_END.test((await label(page, sp).textContent()) ?? "")) {
    expect(await hostY(page)).toBe(y0);
    if ((await f.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.testid)) === "focused") focused = true;
    await page.waitForTimeout(150);
  }
  expect(focused).toBe(true);
  expect(await hostY(page)).toBe(y0);
});

test("inner scroll containers still reveal their rows; the page stays put (guard)", async ({ page }) => {
  const sp = spec(G, 4);
  await guardPage(page, 4);
  await play(page, sp);
  await staged(page, sp);
  const y0 = await placePane(page, sp, 100);
  await expect(label(page, sp)).toHaveText(AT_END, { timeout: 30_000 });
  const f = await frameOf(page, sp);
  for (const id of ["list-auto", "list-hidden"]) {
    const r = await f.getByTestId(id).evaluate((l) => {
      const row = l.querySelector<HTMLElement>("[data-row='40']")!.getBoundingClientRect();
      const box = l.getBoundingClientRect();
      return { st: l.scrollTop, inside: row.top >= box.top - 1 && row.bottom <= box.bottom + 1 };
    });
    expect(r.st).toBeGreaterThan(0);
    expect(r.inside).toBe(true);
  }
  expect(await hostY(page)).toBe(y0);
});

test("a top-level pane keeps native scrolling (guard)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 300 });
  await page.goto(`${M().url}/?pane=${encodeURIComponent(`${G}/3/proposed`)}`);
  await expect.poll(() => hostY(page), { timeout: 20_000 }).toBeGreaterThan(0);
});
