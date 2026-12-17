/**
 * L1 (opt-in Chromium) — the load-budget change seen from a real page: decided mocks are never requested, a decision updates open
 * tabs in place into the closed entry (no reload since fix-mock-site-stability: #F15, #F17, #X9), a reference to a closed mock opens its closed entry, empty states, an archived change drops its mocks,
 * edits of closed mocks never render, and `mock-check` measures each document on its own. Skipped when Playwright's Chromium cannot
 * be launched. See change: mock-site-load-budget (test-plan #F1-#F7, #P1, #P2).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { launchChromium } from "../mock-site/browser.mjs";
import { run as decideRun } from "../mock-site/cli.mjs";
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
afterEach(async () => {
  for (const p of [...sites.keys()]) await stopMockSite(p);
  resetMockSites();
  for (const r of roots.splice(0)) rmFixtureRoot(r);
});

const A = "2026-12-01-a", B = "2026-12-02-b", C = "2026-12-03-c";
const plain = (title: string) => `export default { title: ${JSON.stringify(title)}, category: "C", frames: [{ title: "F", proposed: "x" }] };\n`;
const phone = (title: string) => `export default { title: ${JSON.stringify(title)}, category: "C", frames: [{ title: "P", phone: true, current: "old", proposed: "new" }] };\n`;
/** A servable fixture holding exactly the given mocks (`rel` dir -> source). */
function fixture(mocks: Record<string, string>): string {
  const root = makeServableFixture();
  roots.push(root);
  for (const d of ["mockups/2026-11-03-a", "mockups/2026-11-02-b"]) fs.rmSync(path.join(root, d), { recursive: true });
  fs.mkdirSync(path.join(root, "openspec/changes"), { recursive: true });
  for (const [rel, src] of Object.entries(mocks)) {
    fs.mkdirSync(path.join(root, rel), { recursive: true });
    fs.writeFileSync(path.join(root, rel, "mock.tsx"), src);
  }
  return root;
}
const accept = (root: string, rel: string) =>
  fs.writeFileSync(path.join(root, rel, "decision.json"), JSON.stringify({ status: "accepted", by: "agent", note: "looks right", at: "2026-12-09T00:00:00Z" }));
async function serve(root: string): Promise<string> {
  const port = await freePort();
  const r = await startMockSite({ dir: root, port });
  expect(r.ok, JSON.stringify(r)).toBe(true);
  return `http://localhost:${port}`;
}
/** A page that records every request URL path (all frames) and its main-frame navigations. */
async function open(url: string) {
  const page = await browser.newPage();
  const urls: string[] = [];
  let navs = 0;
  page.on("request", (r: any) => urls.push(new URL(r.url()).pathname));
  page.on("framenavigated", (f: any) => { if (f === page.mainFrame()) navs++; });
  await page.goto(url);
  return { page, urls, navs: () => navs };
}
/** Rendered text (textContent: the status pill is capitalized by CSS only). */
const text = async (page: any) => String(await page.locator("body").textContent());
const until = (page: any, s: string, ms: number) => vi.waitFor(async () => expect(await text(page), `never showed ${s}`).toContain(s), { timeout: ms, interval: 200 });
const requested = (urls: string[], dir: string) => urls.some((u) => u.endsWith(`${dir}/mock.tsx`));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("open-only mock site in a real page", () => {
  it("F1 shell and an open mock's pane never request a decided mock", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: phone("TITLE_A"), [`mockups/${B}`]: plain("TITLE_B") });
    accept(root, `mockups/${B}`);
    const url = await serve(root);
    const shell = await open(url);
    await until(shell.page, "TITLE_A", 30_000);
    const pane = await open(`${url}/?pane=${encodeURIComponent(`${A}/1/proposed`)}`);
    await until(pane.page, "new", 30_000);
    await sleep(1000);
    expect(requested(shell.urls, A)).toBe(true); // the check is not vacuous
    expect(requested([...shell.urls, ...pane.urls], B)).toBe(false);
  });

  it("F2 (F15) a reject from the CLI turns the tab into the closed entry without a reload; the mock is not requested again", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: plain("TITLE_A") });
    const url = await serve(root);
    const { page, urls } = await open(`${url}/#${A}`);
    await until(page, "TITLE_A", 30_000);
    const doc = await page.evaluate(() => performance.timeOrigin);
    urls.length = 0;
    expect(decideRun(["reject", A, "why not"], root).code).toBe(0);
    await until(page, "rejected by agent", 30_000);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(doc);
    expect(await text(page)).toContain("why not");
    expect(await text(page)).toContain(`mock-decide reopen ${A}`);
    await sleep(1000);
    expect(requested(urls, A)).toBe(false);
  });

  it("F3 (X9) a reopen from the CLI lists the mock again without a reload and it renders its frames", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${B}`]: plain("TITLE_B") });
    accept(root, `mockups/${B}`);
    const url = await serve(root);
    const { page } = await open(`${url}/#${B}`);
    await until(page, "accepted by agent", 30_000);
    expect(await text(page)).not.toContain("TITLE_B");
    const doc = await page.evaluate(() => performance.timeOrigin);
    expect(decideRun(["reopen", B], root).code).toBe(0);
    await until(page, "TITLE_B", 15_000);
    expect(await page.locator("article.mk-frame").count()).toBe(1);
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(doc);
  });

  it("F4 a ring reference to a closed mock opens its closed entry with the reopen hint, no other mock", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: plain("TITLE_A"), [`mockups/${B}`]: plain("TITLE_B") });
    accept(root, `mockups/${B}`);
    const url = await serve(root);
    const { page } = await open(`${url}/#${B}/1/proposed/2`);
    await until(page, `mock-decide reopen ${B}`, 30_000);
    const t = await text(page);
    expect(t).toContain("accepted by agent");
    expect(t).toContain("looks right");
    expect(await page.locator("article.mk-frame").count()).toBe(0);
  });

  it("F5 empty states: no mocks -> No mocks yet; all decided -> Nothing open, closed rows behind Show accepted / rejected", async (ctx) => {
    if (!browser) return ctx.skip();
    const none = fixture({});
    const a = await open(await serve(none));
    await until(a.page, "No mocks yet", 30_000);
    const all = fixture({ [`mockups/${A}`]: plain("TITLE_A"), [`mockups/${B}`]: plain("TITLE_B") });
    accept(all, `mockups/${A}`);
    accept(all, `mockups/${B}`);
    const b = await open(await serve(all));
    await until(b.page, "Nothing open", 30_000);
    expect(await text(b.page)).not.toContain("No mocks yet");
    expect(await b.page.locator("[data-mk-closed-row]").count()).toBe(0);
    await b.page.getByLabel("Show accepted / rejected").check();
    await vi.waitFor(async () => expect(await b.page.locator("[data-mk-closed-row]").count()).toBe(2), { timeout: 5000 });
  });

  it("F6 (F17) archiving a change while the site runs drops its mock from the tab without a reload", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: plain("TITLE_A"), [`openspec/changes/bar/mockups/${C}`]: plain("TITLE_C") });
    const url = await serve(root);
    const { page } = await open(`${url}/#${C}`);
    await until(page, "TITLE_C", 30_000);
    const doc = await page.evaluate(() => performance.timeOrigin);
    fs.mkdirSync(path.join(root, "openspec/changes/archive"), { recursive: true });
    fs.renameSync(path.join(root, "openspec/changes/bar"), path.join(root, "openspec/changes/archive/2026-12-09-bar"));
    await vi.waitFor(async () => {
      const t = await text(page);
      expect(t).not.toContain("TITLE_C");
      expect(t).toContain("TITLE_A");
    }, { timeout: 5000, interval: 200 });
    expect(await page.evaluate(() => performance.timeOrigin)).toBe(doc);
  });

  it("F7 an open mock's edit shows within 5 s; a closed mock's edit never renders", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: plain("TITLE_A"), [`mockups/${B}`]: plain("TITLE_B") });
    accept(root, `mockups/${B}`);
    const url = await serve(root);
    const { page, urls } = await open(`${url}/#${A}`);
    await until(page, "TITLE_A", 30_000);
    fs.writeFileSync(path.join(root, `mockups/${A}/mock.tsx`), plain("TITLE_A_EDITED"));
    await until(page, "TITLE_A_EDITED", 5000);
    fs.writeFileSync(path.join(root, `mockups/${B}/mock.tsx`), plain("TITLE_B_EDITED"));
    await sleep(2500);
    expect(await text(page)).not.toContain("TITLE_B");
    expect(requested(urls, B)).toBe(false);
  });
});

describe("mock-check measures each document (P1, P2)", () => {
  const record = (root: string, id: string) => JSON.parse(fs.readFileSync(loadRecordPath(root, id), "utf8"));

  it("P1 a phone frame's two panes are measured as their own documents; the page count excludes their requests", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: phone("TITLE_A") });
    const url = await serve(root);
    const r = await headlessMain("check", [A, "--url", url, "--no-thumbs"], root);
    expect(r.out).toContain(`NO LOCATE ${A}`); // a Locate problem does not stop the load phase
    const rec = record(root, A);
    expect(rec.documents.map((d: { doc: string }) => d.doc)).toEqual([A, `${A}/1/current`, `${A}/1/proposed`]);
    for (const d of rec.documents) expect(d.requests, d.doc).toBeGreaterThan(0);
    // The same page counted across ALL frames (main + pane iframes) is larger than the recorded page count.
    const ctx2 = await browser.newContext();
    const p = await ctx2.newPage();
    let all = 0;
    p.on("request", (q: any) => { if (/^https?:/.test(q.url())) all++; });
    await p.goto(`${url}/#${A}`);
    await until(p, "TITLE_A", 30_000);
    await sleep(1500);
    await ctx2.close();
    expect(rec.documents[0].requests).toBeLessThan(all);
  });

  it("P2 a mock with only inline panes records exactly its page document", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture({ [`mockups/${A}`]: plain("TITLE_A") });
    const url = await serve(root);
    await headlessMain("check", [A, "--url", url, "--no-thumbs"], root);
    const rec = record(root, A);
    expect(rec.documents.map((d: { doc: string }) => d.doc)).toEqual([A]);
    expect(rec.pass).toBe(true);
    expect(rec.budget).toEqual({ requests: 700, ms: 3000 });
  });
});
