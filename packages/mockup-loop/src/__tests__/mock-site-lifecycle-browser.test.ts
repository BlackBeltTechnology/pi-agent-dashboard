/**
 * L1 (opt-in Chromium) — the lifecycle fixes seen from a real page: two roots sharing one `node_modules` no longer break each other's
 * optimizer cache, edited / added mocks reach an open page without a restart, a start over an on-disk-stale cache heals itself, and
 * the boot guard reloads once on a load failure. Skipped when Playwright's Chromium cannot be launched.
 * See change: harden-mock-site-lifecycle (tasks 1.1, 1.2, 1.4, 4.6; test-plan #MX7, #MF1; regression guards for design D6/D8).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { launchChromium } from "../mock-site/browser.mjs";
import { cacheDirOf } from "../mock-site/root-id.mjs";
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

const mockSrc = (title: string, extra = "") => `${extra}export default { title: ${JSON.stringify(title)}, category: "C", frames: [{ title: "F", proposed: "x" }] };\n`;
function fixture(tag: string): string {
  const root = makeServableFixture();
  roots.push(root);
  fs.rmSync(path.join(root, "mockups/2026-11-03-a"), { recursive: true });
  fs.rmSync(path.join(root, "mockups/2026-11-02-b"), { recursive: true });
  fs.mkdirSync(path.join(root, "mockups/2026-11-03-a"), { recursive: true });
  fs.mkdirSync(path.join(root, "openspec/changes"), { recursive: true }); // a project with OpenSpec has this dir (the watcher adds existing roots only)
  fs.writeFileSync(path.join(root, "mockups/2026-11-03-a/mock.tsx"), mockSrc(`TITLE_${tag}_ONE`));
  return root;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function open(url: string) {
  const page = await browser.newPage();
  const bad: string[] = [];
  page.on("response", (r: any) => { if (r.status() >= 500) bad.push(`${r.status()} ${r.statusText()} ${r.url().split("/").pop()}`); });
  await page.goto(url);
  return { page, bad };
}
const has = async (page: any, text: string) => (await page.content()).includes(text);
const until = (page: any, text: string, ms: number) => vi.waitFor(async () => expect(await has(page, text), `the page never showed ${text}`).toBe(true), { timeout: ms, interval: 200 });

describe("lifecycle in a real page", () => {
  it("1.1 two roots sharing one symlinked node_modules serve side by side with no `Outdated Optimize Dep` (per-root cache dir)", async (ctx) => {
    if (!browser) return ctx.skip();
    const a = fixture("A"), b = fixture("B");
    const [pa, pb] = [await freePort(), await freePort()];
    const [ra, rb] = await Promise.all([startMockSite({ dir: a, port: pa }), startMockSite({ dir: b, port: pb })]);
    expect(ra.ok && rb.ok, JSON.stringify([ra, rb])).toBe(true);
    expect(cacheDirOf(a)).not.toBe(cacheDirOf(b));
    const A = await open(`http://localhost:${pa}`);
    const B = await open(`http://localhost:${pb}`);
    await until(A.page, "TITLE_A_ONE", 30_000);
    await until(B.page, "TITLE_B_ONE", 30_000);
    await A.page.reload();
    await until(A.page, "TITLE_A_ONE", 30_000);
    await sleep(1500);
    expect([...A.bad, ...B.bad]).toEqual([]);
  });

  it("1.2 an edited and an added mock (new bare import, also under openspec/changes/*/mockups) reach an open page within 5 s, no restart", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture("E");
    const port = await freePort();
    const r = await startMockSite({ dir: root, port });
    expect(r.ok).toBe(true);
    const pid = r.ok ? r.pid : null;
    const { page, bad } = await open(`http://localhost:${port}`);
    await until(page, "TITLE_E_ONE", 30_000);
    fs.writeFileSync(path.join(root, "mockups/2026-11-03-a/mock.tsx"), mockSrc("TITLE_E_EDITED"));
    await until(page, "TITLE_E_EDITED", 5000);
    fs.mkdirSync(path.join(root, "mockups/2026-11-04-new"), { recursive: true });
    fs.writeFileSync(path.join(root, "mockups/2026-11-04-new/mock.tsx"), mockSrc("TITLE_E_NEWIMPORT", 'import { z } from "zod";\nvoid z;\n'));
    await until(page, "TITLE_E_NEWIMPORT", 5000);
    fs.mkdirSync(path.join(root, "openspec/changes/c/mockups/2026-11-05-os"), { recursive: true });
    fs.writeFileSync(path.join(root, "openspec/changes/c/mockups/2026-11-05-os/mock.tsx"), mockSrc("TITLE_E_OPENSPEC"));
    await until(page, "TITLE_E_OPENSPEC", 5000);
    fs.writeFileSync(path.join(root, "openspec/changes/c/mockups/2026-11-05-os/mock.tsx"), mockSrc("TITLE_E_OPENSPEC_EDITED"));
    await until(page, "TITLE_E_OPENSPEC_EDITED", 5000);
    expect((await page.locator("#root").innerHTML()).length).toBeGreaterThan(100);
    expect(bad).toEqual([]);
    expect(sites.get(port)?.pid).toBe(pid); // the site process was not restarted
  });

  it("MX7 a start over a cache that is stale on disk (deleted dep, metadata intact) is healed by one forced re-optimize before any URL is handed out", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture("S");
    const port = await freePort();
    expect((await startMockSite({ dir: root, port })).ok).toBe(true);
    const { page } = await open(`http://localhost:${port}`);
    await until(page, "TITLE_S_ONE", 30_000);
    await page.close();
    await stopMockSite(port);
    const deps = path.join(cacheDirOf(root), "deps");
    expect(fs.existsSync(path.join(deps, "_metadata.json"))).toBe(true);
    fs.rmSync(path.join(deps, "react-dom_client.js"));
    const stages: string[] = [];
    const again = await startMockSite({ dir: root, port, onStage: (s) => stages.push(s) });
    expect(again.ok, JSON.stringify(again)).toBe(true);
    expect(stages).toContain("warm");
    expect(sites.get(port)?.warm).toBe("recovered");
    const { page: p2, bad } = await open(`http://localhost:${port}`);
    await until(p2, "TITLE_S_ONE", 30_000);
    expect(bad).toEqual([]);
  });

  it("MF1 the boot guard reloads ONCE when a module fails and the site reports a recent outdated dependency; the retry renders", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture("G");
    const port = await freePort();
    expect((await startMockSite({ dir: root, port })).ok).toBe(true);
    const page = await browser.newPage();
    let failedOnce = false;
    const navigations: string[] = [];
    // Document loads only: the shell's default pin (`history.replaceState`) is a same-document URL change, not a reload.
    page.on("request", (r: any) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) navigations.push(r.url()); });
    // The first optimized-dependency request fails like a stale hash would, and the site says it saw an outdated dependency.
    await page.route(/\/deps\/react-dom_client\.js/, (route: any) => { if (!failedOnce) { failedOnce = true; return route.abort("failed"); } return route.continue(); });
    await page.route(/__mock\/health$/, async (route: any) => {
      const res = await route.fetch();
      const j = await res.json();
      await route.fulfill({ response: res, json: { ...j, optimizer: { ...j.optimizer, recentOutdated: true } } });
    });
    await page.goto(`http://localhost:${port}`);
    await until(page, "TITLE_G_ONE", 30_000);
    expect(failedOnce).toBe(true);
    const retries = navigations.filter((u) => u.includes("__mock_retry=1"));
    expect(retries).toHaveLength(1);
    expect(await page.locator("#__mock_boot_panel").count()).toBe(0);
  });

  it("MF1 on a persistent failure the guard shows the copyable panel instead of reloading forever", async (ctx) => {
    if (!browser) return ctx.skip();
    const root = fixture("P");
    const port = await freePort();
    expect((await startMockSite({ dir: root, port })).ok).toBe(true);
    const page = await browser.newPage();
    const navigations: string[] = [];
    page.on("framenavigated", (f: any) => { if (f === page.mainFrame()) navigations.push(f.url()); });
    await page.route(/\/deps\/react-dom_client\.js/, (route: any) => route.abort("failed"));
    await page.goto(`http://localhost:${port}`);
    await vi.waitFor(async () => expect(await page.locator("#__mock_boot_panel").count()).toBe(1), { timeout: 30_000, interval: 200 });
    expect(navigations.filter((u) => u.includes("__mock_retry=1")).length).toBeLessThanOrEqual(1);
    expect(await page.locator("#__mock_boot_panel button").count()).toBe(2);
    expect(await page.locator("#__mock_boot_panel").innerText()).toMatch(/failed/i);
  });
});
