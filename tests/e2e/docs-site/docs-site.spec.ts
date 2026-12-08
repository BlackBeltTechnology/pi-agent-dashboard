/**
 * End-user docs (packages/docs-site) in a real browser, served from the built
 * static dist under /docs/ — no docker harness, hence its own directory (not a
 * top-level tests/e2e spec, which must use the session-reap fixture).
 * Config: playwright.docs-site.config.ts.
 * Seam: docs page in a browser. See change: add-end-user-docs (test-plan F1–F8).
 */
import { expect, type Page, test } from "@playwright/test";

const CATEGORY_LABELS = [
  "Getting Started", "Your Sessions", "Chat & Prompts", "Tools", "Flows & Subagents",
  "Git & Workspaces", "OpenSpec & Packages", "Mobile, Sharing & Settings",
];

/** Record CSP violations from first paint on. */
async function trackCsp(page: Page): Promise<string[]> {
  const violations: string[] = [];
  await page.addInitScript(() => {
    (window as unknown as { __csp: string[] }).__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { __csp: string[] }).__csp.push(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) violations.push(m.text()); });
  return violations;
}

const themeSelect = (page: Page) => page.locator("starlight-theme-select select").first();

test("F1 pi-theme=light from the landing page is applied before first paint", async ({ page }) => {
  await page.addInitScript(() => {
    if (location.pathname.startsWith("/docs")) {
      localStorage.setItem("pi-theme", "light");
      const seen: string[] = [];
      (window as unknown as { __themes: string[] }).__themes = seen;
      // documentElement does not exist yet when init scripts run — watch the document.
      new MutationObserver((records) => {
        for (const r of records) if (r.target === document.documentElement) seen.push(document.documentElement.dataset.theme ?? "");
      }).observe(document, { subtree: true, attributes: true, attributeFilter: ["data-theme"] });
      document.addEventListener("DOMContentLoaded", () => seen.push(`dcl:${document.documentElement.dataset.theme}`));
    }
  });
  await page.goto("/docs/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const seen = await page.evaluate(() => (window as unknown as { __themes: string[] }).__themes);
  expect(seen).toContain("dcl:light");
  expect(seen.filter((s) => s === "dark" || s === "dcl:dark")).toEqual([]);
});

test("F2 the docs theme control writes back to pi-theme", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "dark" });
  const page = await context.newPage();
  await page.goto("/docs/");
  expect(await page.evaluate(() => localStorage.getItem("pi-theme"))).toBeNull();
  await themeSelect(page).selectOption("light");
  expect(await page.evaluate(() => localStorage.getItem("pi-theme"))).toBe("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await themeSelect(page).selectOption("auto");
  expect(await page.evaluate(() => localStorage.getItem("pi-theme"))).toBe("system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await context.close();
});

test("F3 ThemedShot shows only the variant matching the theme, without scripts", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto("/docs/tools/terminal/");
  const shot = page.locator(".themed-shot").first();
  await shot.scrollIntoViewIfNeeded();
  await expect(shot.locator(".shot-dark img")).toBeVisible();
  await expect(shot.locator(".shot-light")).toBeHidden();
  await themeSelect(page).selectOption("light");
  await expect(shot.locator(".shot-light img")).toBeVisible();
  expect(await shot.locator(".shot-dark").evaluate((el) => getComputedStyle(el).display)).toBe("none");
  expect(await shot.locator("script").count()).toBe(0);
  await context.close();
});

test("F4 ThemedShot serves the mobile variant on narrow screens", async ({ browser }) => {
  for (const [width, expected] of [[390, /\/mobile-dark\/cutouts\/tunnel-qr\.png$/], [1440, /\/desktop-dark\/cutouts\/tunnel-qr\.png$/]] as const) {
    const context = await browser.newContext({ colorScheme: "dark", viewport: { width, height: 900 } });
    const page = await context.newPage();
    await page.goto("/docs/mobile-sharing-settings/share-remotely/");
    const img = page.locator(".themed-shot .shot-dark img").first();
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.currentSrc)).toMatch(expected);
    await context.close();
  }
});

test("F5 the landing page links every category and the sidebar keeps the fixed order", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/docs/");
  const main = page.locator("main");
  for (const label of CATEGORY_LABELS) await expect(main.getByRole("link", { name: label, exact: true })).toBeVisible();
  const groups = await page.locator("#starlight__sidebar details > summary").allInnerTexts();
  expect(groups.map((g) => g.trim())).toEqual(CATEGORY_LABELS);
});

test("F6 feature pages have prev/next at the right boundaries and a TOC", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const [path, prev, next] of [
    ["/docs/getting-started/connect/", false, true],
    ["/docs/chat/live-chat/", true, true],
    ["/docs/mobile-sharing-settings/providers-health/", true, false],
  ] as const) {
    await page.goto(path);
    await expect(page.locator(".pagination-links a[rel='prev']"), `${path} prev`).toHaveCount(prev ? 1 : 0);
    await expect(page.locator(".pagination-links a[rel='next']"), `${path} next`).toHaveCount(next ? 1 : 0);
    expect(await page.locator("starlight-toc a").count(), `${path} toc`).toBeGreaterThanOrEqual(1);
  }
});

test("F7 search finds a feature from the static index with no API request", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/docs/");
  const requests: string[] = [];
  await page.locator("button[data-open-modal]").first().click();
  page.on("request", (r) => requests.push(r.url()));
  await page.locator("dialog[open] input[type='search'], dialog[open] input").first().fill("Terminal");
  const result = page.locator("dialog[open] a[href*='/docs/tools/terminal/']").first();
  await expect(result).toBeVisible();
  expect(requests.length).toBeGreaterThan(0);
  for (const url of requests) {
    const u = new URL(url);
    expect(u.pathname.startsWith("/docs/"), url).toBe(true);
    expect(u.pathname, url).not.toMatch(/\/api\//);
  }
});

test("F8 pages run without CSP violations through theme toggle and search", async ({ page }) => {
  const consoleViolations = await trackCsp(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/docs/tools/terminal/");
  await themeSelect(page).selectOption("light");
  await page.locator("button[data-open-modal]").first().click();
  await page.locator("dialog[open] input").first().fill("Editor");
  await expect(page.locator("dialog[open] a[href*='/docs/']").first()).toBeVisible();
  const events = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
  expect([...events, ...consoleViolations]).toEqual([]);
});
