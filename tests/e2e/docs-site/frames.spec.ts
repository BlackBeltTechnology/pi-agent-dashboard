/**
 * Recorded still frames / cutouts in the built docs (seam: docs-site Playwright lane).
 * Runs against the FIXTURE site (tests/e2e/docs-site/fixtures, built by
 * packages/docs-site/scripts/build-fixture-site.mjs) — the real docs have no
 * fixture frames. Config: playwright.docs-site.config.ts, project docs-site-fixture.
 * Cases: test-plan F6 (no JS), F9 (inert, Tab skips), F10 (scale not reflow),
 * F11 (cutout without JS), F13 (still theme swap).
 * See change: add-public-docs-animated-tutorials (tasks 4.4).
 */
import { expect, type Locator, type Page, test } from "@playwright/test";

// Playwright defaults to a light system theme; pin dark so first frames are the dark ones.
test.use({ colorScheme: "dark" });

const STILL = "/docs/frames-fixture/still/";
const CUTOUT = "/docs/frames-fixture/cutout/";
const WALK = "/docs/frames-fixture/walk/";
const LINK_FRAME_LINK = "/docs/frames-fixture/link-frame-link/";

const themeSelect = (page: Page) => page.locator("starlight-theme-select select").first();
const visibleFrames = (page: Page) => page.locator("iframe:visible");
const frameDocLoaded = (iframe: Locator) =>
  expect.poll(() => iframe.evaluate((el: HTMLIFrameElement) => el.contentDocument?.readyState ?? "none")).toBe("complete");

test("F13 a still shows only the frame of the active theme and follows the theme control", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(STILL);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(visibleFrames(page)).toHaveCount(1);
  await expect(visibleFrames(page)).toHaveAttribute("src", /\/docs\/frames\/still-a\/desktop-dark-1\.html$/);
  await themeSelect(page).selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(visibleFrames(page)).toHaveCount(1);
  await expect(visibleFrames(page)).toHaveAttribute("src", /\/docs\/frames\/still-a\/desktop-light-1\.html$/);
  expect(await page.locator(".frame-th-dark").first().evaluate((el) => getComputedStyle(el).display)).toBe("none");
  await context.close();
});

test("F6 without JS and with a light system theme, stills and walks show the light first frame and every caption", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: "light", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();

  await page.goto(STILL);
  await expect(visibleFrames(page)).toHaveCount(1);
  await expect(visibleFrames(page)).toHaveAttribute("src", /still-a\/desktop-light-1\.html$/);
  expect(await page.locator(".frame-th-dark").first().evaluate((el) => getComputedStyle(el).display)).toBe("none");

  await page.goto(WALK);
  await expect(visibleFrames(page)).toHaveCount(1);
  await expect(visibleFrames(page)).toHaveAttribute("src", /walk-a\/desktop-light-1\.html$/);
  const items = page.locator("ol.walk-captions > li");
  await expect(items).toHaveText(["Open the project", "Type Summarize into the prompt", "Press send", "The reply appears"]);
  for (const li of await items.all()) await expect(li).toBeVisible();
  expect(await page.locator("ol.walk-captions").evaluate((el) => el.tagName)).toBe("OL");
  await context.close();
});

test("F9 frames are inert: Tab skips them and a click inside never navigates or takes focus", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(LINK_FRAME_LINK);
  const iframe = visibleFrames(page);
  await expect(iframe).toHaveCount(1);
  await frameDocLoaded(iframe);

  await page.locator("#link-before").focus();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("link-after");

  const framePath = await iframe.evaluate((el: HTMLIFrameElement) => el.contentWindow?.location.pathname);
  const pageUrl = page.url();
  await iframe.scrollIntoViewIfNeeded();
  const box = (await iframe.boundingBox())!;
  // The recorded layout has a link at (40,100); click where it is drawn (scaled), then centre.
  const s = box.width / 1440;
  await page.mouse.click(box.x + 60 * s, box.y + 112 * s);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await iframe.evaluate((el: HTMLIFrameElement) => el.contentWindow?.location.pathname)).toBe(framePath);
  expect(page.url()).toBe(pageUrl);
  expect(await iframe.evaluate((el: HTMLIFrameElement) => el.contentDocument?.activeElement?.id ?? "")).not.toBe("frame-link");

  await page.locator("#link-before").focus();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement?.id)).toBe("link-after");
});

test("F10 a still keeps its 1440 px layout and is scaled into the 720 px column", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(STILL);
  const iframe = visibleFrames(page);
  await expect(iframe).toHaveCount(1);
  await frameDocLoaded(iframe);
  expect(await iframe.evaluate((el: HTMLIFrameElement) => el.contentDocument?.documentElement.clientWidth)).toBe(1440);
  const wrapper = (await page.locator(".frame-box:visible").first().boundingBox())!;
  expect(wrapper.width).toBeGreaterThan(300);
  expect(wrapper.width).toBeLessThanOrEqual(720);
  // Scaled, not reflowed: the iframe box is as wide as the layout x the scale, i.e. the wrapper.
  const rect = (await iframe.boundingBox())!;
  expect(rect.width).toBeLessThanOrEqual(wrapper.width + 0.5);
});

test("F11 without JS a cutout wider than the column shows only its crop, scaled to fit", async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false, colorScheme: "dark", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(CUTOUT);
  const iframe = visibleFrames(page);
  await expect(iframe).toHaveCount(1);
  const crop = { x: 300, y: 150, w: 900, h: 500 };
  const column = (await page.locator("figure.frame-fig").first().boundingBox())!;
  const wrapper = (await page.locator(".frame-box:visible").first().boundingBox())!;
  expect(crop.w).toBeGreaterThan(column.width); // the crop really is wider than the column
  expect(wrapper.width).toBeLessThanOrEqual(column.width + 0.5);
  expect(wrapper.width / wrapper.height).toBeCloseTo(crop.w / crop.h, 1);

  // The iframe is translated by -crop and scaled; the wrapper clips everything outside the crop.
  const rect = (await iframe.boundingBox())!;
  const s = rect.width / 1440;
  expect(s).toBeGreaterThan(0.3);
  expect(Math.abs(rect.x - (wrapper.x - crop.x * s))).toBeLessThan(1.5);
  expect(Math.abs(rect.y - (wrapper.y - crop.y * s))).toBeLessThan(1.5);
  const at = (x: number, y: number) => ({ x: rect.x + x * s, y: rect.y + y * s });
  const inside = at(320, 170); // "INSIDE" marker, in the crop
  const outside = at(1300, 800); // "OUTSIDE" marker, beyond the crop
  expect(inside.x).toBeGreaterThan(wrapper.x);
  expect(inside.x).toBeLessThan(wrapper.x + wrapper.width);
  expect(inside.y).toBeLessThan(wrapper.y + wrapper.height);
  expect(outside.x > wrapper.x + wrapper.width || outside.y > wrapper.y + wrapper.height).toBe(true);
  expect(await page.locator(".frame-box:visible").first().evaluate((el) => getComputedStyle(el).overflow)).toBe("hidden");
  await context.close();
});
