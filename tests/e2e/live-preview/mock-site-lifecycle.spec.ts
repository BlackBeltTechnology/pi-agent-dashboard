import fs from "node:fs";
import path from "node:path";
import { startMockSite } from "../../../packages/mockup-loop/src/mock-site-serve.ts";
import { test as base, expect } from "./fixture.js";
import type { LpMock } from "./mock-site.js";
import { expectPanesReported, makeLpMockProject, reserveBaseVia, startLpMock, startT5Mock, watchForbiddenConsole } from "./mock-site.js";

/**
 * L3 — mock-site LIFECYCLE rows of harden-mock-site-lifecycle, on the host-run isolated dashboard (`dash5.test` = tier 5, Chromium
 * host-resolver rules wired per browser exactly as `mock-site-t5.spec.ts` does):
 *   #MF3  opaque frame: a module import that fails once — no uncaught exception, the boot guard reloads at most once and the page renders;
 *   #MF4  an edited and an added mock (new bare import) under openspec/changes/<c>/mockups reach an open page without a restart;
 *   #MF5  remote viewer on a host base: the guard loads from the base, the viewer sees reduced health, a second bare start is a reuse.
 * See change: harden-mock-site-lifecycle (design D2, D6, D7, D8, D12; test-plan #MF3-#MF5).
 */
const CHROMIUM_RULES = "MAP *.preview.test 127.0.0.1, MAP dash.test 127.0.0.1, MAP dash5.test 127.0.0.1";
const test = base.extend<object, { launchOptions: Record<string, unknown> }>({
  launchOptions: [
    async ({ browserName, launchOptions }: { browserName: string; launchOptions: unknown }, use: (value: unknown) => Promise<void>) => {
      const lo = launchOptions as Record<string, unknown>;
      await use(
        browserName === "firefox"
          ? { ...lo, firefoxUserPrefs: { ...((lo.firefoxUserPrefs as object) ?? {}), "network.dns.localDomains": "dash.test,dash5.test" } }
          : { ...lo, args: [...((lo.args as string[]) ?? []), `--host-resolver-rules=${CHROMIUM_RULES}`] },
      );
    },
    { scope: "worker", option: true },
  ] as never,
});
test.use({ dashHost: "dash5.test" });

let mock: LpMock | undefined;
test.afterEach(async () => {
  await mock?.dispose();
  mock = undefined;
});

const PID_BASE = /^\/preview\/[A-Za-z0-9_-]{22}\/$/;
const mockSrc = (title: string, imports = ""): string => `${imports}export default { title: ${JSON.stringify(title)}, category: "Fixture", frames: [{ title: "F", proposed: "x" }] };\n`;

test("T.MF3 / #MF3 opaque frame: a module import that fails once is healed by at most one guard reload, no uncaught page exception, no forbidden console output", async ({ page, operator, livePreview, isolatedServer, dashOrigin }) => {
  const console_ = watchForbiddenConsole(page);
  const uncaught: string[] = [];
  page.on("pageerror", (e) => uncaught.push(`${e.name}: ${e.message}`));
  const retries: string[] = [];
  page.on("framenavigated", (f) => { if (f.url().includes("__mock_retry=1")) retries.push(f.url()); });

  await operator.gotoDashboard(page, dashOrigin);
  mock = await startT5Mock(isolatedServer);
  expect(mock.base).toMatch(PID_BASE);

  // A stale optimized dependency: the first request for it answers 504 (with the tier-5 CORS header, so the failure is the 504, not CORS) ...
  let failures = 0;
  await page.route(/\/deps\/react-dom_client\.js/, (route) => {
    if (failures++ === 0) return route.fulfill({ status: 504, headers: { "access-control-allow-origin": "null" }, body: "" });
    return route.fallback();
  });
  // ... and the site reports that it saw an outdated dependency (the guard reads this, readable through the tier-5 CORS header).
  await page.route(/__mock\/health$/, (route) =>
    route.fulfill({ status: 200, headers: { "content-type": "application/json", "access-control-allow-origin": "null" }, body: JSON.stringify({ mockSite: true, optimizer: { recentOutdated: true } }) }),
  );

  const viewer = await livePreview.open(page, { target: mock.url });
  expect(await viewer.sandbox()).not.toContain("allow-same-origin"); // opaque: no sessionStorage, no credentialed fetch
  await expect(viewer.frameLocator.locator(".mk-frame").first()).toBeVisible({ timeout: 45_000 });
  expect(failures, "the import was made to fail once").toBeGreaterThanOrEqual(1);
  expect(retries.length, "the guard reloaded at most once").toBeLessThanOrEqual(1);
  expect(retries.length, "...and did reload (the failure was real)").toBe(1);
  expect(uncaught, "uncaught page exceptions").toEqual([]);
  expect(console_.hits, "forbidden console output").toEqual([]);
});

test("T.MF4 / #MF4 an edited and an added mock (new bare import) under openspec/changes/<c>/mockups reach an open page within 5 s, without a site restart", async ({ page }) => {
  const root = makeLpMockProject();
  const dir = (id: string) => path.join(root, "openspec", "changes", "lp-change", "mockups", id);
  const put = (id: string, body: string) => { fs.mkdirSync(dir(id), { recursive: true }); fs.writeFileSync(path.join(dir(id), "mock.tsx"), body); };
  put("2026-12-02-lc-first", mockSrc("LC first v1"));
  try {
    mock = await startLpMock({ root });
    const errors: string[] = [];
    page.on("response", (r) => { if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`); });
    await page.goto(mock.url);
    await expect(page.getByText("LC first v1").first()).toBeVisible({ timeout: 30_000 });
    // step 1: edit the text
    put("2026-12-02-lc-first", mockSrc("LC first v2"));
    await expect(page.getByText("LC first v2").first()).toBeVisible({ timeout: 5_000 });
    // step 2: add a mock importing a bare package no other mock imports
    put("2026-12-02-lc-second", mockSrc("LC second", 'import { z } from "zod";\nvoid z;\n'));
    await expect(page.getByText("LC second").first()).toBeVisible({ timeout: 5_000 });
    expect(await page.locator("#root").innerHTML()).not.toBe("");
    expect(errors, "no unresolved 504 / 5xx").toEqual([]);
  } finally {
    await mock?.stop();
    fs.rmSync(root, { recursive: true, force: true });
    mock = undefined;
  }
});

test("T.MF5 / #MF5 remote viewer on a host base: the guard loads from the base, the viewer sees reduced health, a second bare start is a reuse (same URL, no re-serve)", async ({ page, operator, livePreview, isolatedServer, dashOrigin }) => {
  const guardResponses: { url: string; status: number }[] = [];
  page.on("response", (r) => { if (r.url().endsWith("/__mock/boot-guard.js")) guardResponses.push({ url: r.url(), status: r.status() }); });

  await operator.gotoDashboard(page, dashOrigin);
  mock = await startT5Mock(isolatedServer);
  const base = mock.base as string;
  const viewer = await livePreview.open(page, { target: mock.url });
  await expectPanesReported(viewer);

  // the boot guard came from THIS site's base, not the dashboard root
  expect(guardResponses.length).toBeGreaterThan(0);
  for (const g of guardResponses) { expect(g.status, g.url).toBe(200); expect(new URL(g.url).pathname, g.url).toBe(`${base}__mock/boot-guard.js`); }

  // the dashboard proxy reaches the site from loopback WITH X-Forwarded-For: the viewer gets the reduced health document
  // (fetched from the dashboard page itself: Node cannot resolve the `dash5.test` resolver-rule host)
  const res = await page.evaluate(async (u) => { const r = await fetch(u); return { status: r.status, doc: await r.json() }; }, `${base}__mock/health`);
  expect(res.status).toBe(200);
  const doc = res.doc;
  expect(doc.mockSite).toBe(true);
  expect(doc.pid, "no pid for a remote viewer").toBeUndefined();
  expect(doc.startedAt).toBeUndefined();
  expect(doc.pageErrors).toBeUndefined();

  // a second bare `serve_mock_site{}` from the same session reuses the running site: same URL, no new reservation, the frame is not reloaded
  let probes = 0;
  const events = { emit: (c: string, d: unknown) => { probes++; reserveBaseVia(isolatedServer).emit(c, d); } };
  const navigations: string[] = [];
  page.on("framenavigated", (f) => navigations.push(f.url()));
  const again = await startMockSite({ dir: mock.root, events });
  expect(again.ok, JSON.stringify(again)).toBe(true);
  if (!again.ok) return;
  expect(again.reused).toBe(true);
  expect(again.port).toBe(mock.port);
  expect(again.base).toBe(base);
  expect(again.local).toBe(`http://localhost:${mock.port}${base}`);
  expect(probes, "a reuse asks the host for nothing").toBe(0);
  await page.waitForTimeout(1_500);
  expect(navigations, "the viewer frame was not reloaded or re-served under another base").toEqual([]);
  expect(await viewer.src()).toBe(base);
});
