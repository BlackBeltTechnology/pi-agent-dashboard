/**
 * Walk player in the built docs (seam: docs-site Playwright lane), against fixture
 * walks (tests/e2e/docs-site/fixtures; built by packages/docs-site/scripts/build-fixture-site.mjs).
 * Config: playwright.docs-site.config.ts, project docs-site-fixture.
 * Cases: test-plan F1 advance, F2 pause+step, F3 keyboard, F4 theme follow,
 * F5 reduced motion, F7 narrow screen, F8 pointer placement, F12 caption search.
 * See change: add-public-docs-animated-tutorials (tasks 5.3).
 */
import { expect, type Page, test } from "@playwright/test";

// Playwright defaults to a light system theme; pin dark so first frames are the dark ones.
test.use({ colorScheme: "dark" });

const WALK = "/docs/frames-fixture/walk/"; // walk-a: 3 steps + outcome, desktop only
const WALK_MOBILE = "/docs/frames-fixture/walk-mobile/"; // walk-m: has a mobile still

const themeSelect = (page: Page) => page.locator("starlight-theme-select select").first();
const caption = (page: Page) => page.locator(".walk-caption");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const visibleFrames = (page: Page) => page.locator("iframe:visible");

async function openWalk(page: Page, path = WALK): Promise<void> {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(path);
  await expect(caption(page)).toContainText("1/3");
}

test("F1 the player advances step by step (2.5 s) and holds the outcome (4 s), then loops", async ({ page }) => {
  const cspConsole: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) cspConsole.push(m.text()); });
  await openWalk(page);
  const seen = await page.evaluate(
    () =>
      new Promise<{ t: number; text: string }[]>((resolve) => {
        const el = document.querySelector(".walk-caption") as HTMLElement;
        const out: { t: number; text: string }[] = [];
        new MutationObserver(() => out.push({ t: performance.now(), text: el.textContent ?? "" })).observe(el, {
          childList: true, subtree: true, characterData: true,
        });
        setTimeout(() => resolve(out), 15_500);
      }),
  );
  const key = (text: string) => text.match(/^(\d\/3)/)?.[1] ?? "outcome";
  expect(seen.map((s) => key(s.text))).toEqual(["2/3", "3/3", "outcome", "1/3", "2/3"]);
  expect(seen[2].text).toContain("The reply appears");
  const gaps = seen.slice(1).map((s, i) => (s.t - seen[i].t) / 1000);
  expect(gaps[0]).toBeCloseTo(2.5, 0); // 2/3 -> 3/3
  for (const [got, want] of [[gaps[0], 2.5], [gaps[1], 2.5], [gaps[2], 4], [gaps[3], 2.5]] as const) {
    expect(Math.abs(got - want), `gap ${got}s vs ${want}s`).toBeLessThanOrEqual(0.3);
  }
  expect(cspConsole, "the player and frames run under the page CSP without violations").toEqual([]);
});

test("F2 Pause stops the clock, Next step advances exactly one step, Previous step goes back", async ({ page }) => {
  await openWalk(page);
  await button(page, "Pause").click();
  await button(page, "Next step").click();
  await expect(caption(page)).toContainText("2/3");
  await expect(visibleFrames(page)).toHaveAttribute("src", /walk-a\/desktop-dark-2\.html$/);
  await page.waitForTimeout(6000);
  await expect(caption(page)).toContainText("2/3");
  await button(page, "Previous step").click();
  await expect(caption(page)).toContainText("1/3");
  await expect(visibleFrames(page)).toHaveAttribute("src", /walk-a\/desktop-dark-1\.html$/);
});

test("F3 controls are named buttons in the tab order and activate with Enter and Space", async ({ page }) => {
  await openWalk(page);
  const pause = button(page, "Pause");
  await pause.focus();
  await expect(pause).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(page, "Previous step")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(button(page, "Next step")).toBeFocused();

  await pause.focus();
  await page.keyboard.press("Enter"); // Pause
  await expect(button(page, "Play")).toBeFocused();
  await expect(button(page, "Pause")).toHaveCount(0);
  await button(page, "Next step").focus();
  await page.keyboard.press("Space");
  await expect(caption(page)).toContainText("2/3");
  await button(page, "Previous step").focus();
  await page.keyboard.press("Enter");
  await expect(caption(page)).toContainText("1/3");
  await button(page, "Play").focus();
  await page.keyboard.press("Space"); // Play
  await expect(button(page, "Pause")).toHaveCount(1);
});

test("F4 switching the docs theme at step 2 keeps the step and shows the light frame", async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: "dark", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(WALK);
  await expect(caption(page)).toContainText("1/3");
  await button(page, "Pause").click();
  await button(page, "Next step").click();
  await expect(caption(page)).toContainText("2/3");
  await expect(visibleFrames(page)).toHaveAttribute("src", /walk-a\/desktop-dark-2\.html$/);
  await themeSelect(page).selectOption("light");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(visibleFrames(page)).toHaveCount(1);
  await expect(visibleFrames(page)).toHaveAttribute("src", /walk-a\/desktop-light-2\.html$/);
  await expect(caption(page)).toContainText("2/3");
  await context.close();
});

test("F5 under reduced motion the player starts paused, without pointer travel", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(WALK);
  await expect(caption(page)).toContainText("1/3");
  await page.waitForTimeout(6000);
  await expect(caption(page)).toContainText("1/3");
  await expect(button(page, "Play")).toHaveCount(1);
  expect(await page.locator(".walk-pointer").evaluate((el) => getComputedStyle(el).transitionDuration)).toBe("0s");
  await button(page, "Next step").click();
  await expect(caption(page)).toContainText("2/3");
  await page.waitForTimeout(500);
  await expect(caption(page)).toContainText("2/3"); // changes only on the controls
  await context.close();
});

test("F7 on a 375 px screen a walk with a mobile still shows the still; a desktop-only walk shows scaled desktop frames", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });

  await page.goto(WALK_MOBILE);
  await expect(visibleFrames(page)).toHaveCount(1);
  await expect(visibleFrames(page)).toHaveAttribute("src", /walk-m\/mobile-dark-1\.html$/);
  await expect(page.locator("ol.walk-captions > li")).toHaveText(["Pick a folder", "Start a session", "The session opens"]);
  await expect(page.locator("ol.walk-captions > li").first()).toBeVisible();
  await expect(page.locator(".walk-controls")).toHaveCount(0);
  await expect(page.locator(".frame-vp-desktop")).toBeHidden();

  await page.goto(WALK);
  const iframe = visibleFrames(page);
  await expect(iframe).toHaveCount(1);
  await expect(iframe).toHaveAttribute("src", /walk-a\/desktop-dark-\d\.html$/);
  await expect.poll(() => iframe.evaluate((el: HTMLIFrameElement) => el.contentDocument?.readyState ?? "none")).toBe("complete");
  expect(await iframe.evaluate((el: HTMLIFrameElement) => el.contentDocument?.documentElement.clientWidth)).toBe(1440);
  const wrapper = (await page.locator(".frame-box:visible").first().boundingBox())!;
  expect(wrapper.width).toBeLessThanOrEqual(375);
  await expect(page.locator("ol.walk-captions > li").first()).toBeVisible();
});

for (const column of [1280, 820]) {
  test(`F8 pointer tip and ring land on the scaled target box in a ${column} px column`, async ({ page }) => {
    await page.setViewportSize({ width: 1700, height: 1000 });
    await page.goto(WALK);
    await page.addStyleTag({ content: `.walk-fig{width:${column}px !important;max-width:none !important}` });
    await expect(caption(page)).toContainText("1/3");
    await button(page, "Pause").click();
    await button(page, "Next step").click();
    await expect(caption(page)).toContainText("2/3");
    await page.waitForTimeout(1200); // pointer/ring transitions (0.7 s) have ended

    const m = await page.evaluate(() => {
      const r = (sel: string) => {
        const b = document.querySelector(sel)!.getBoundingClientRect();
        return { x: b.left, y: b.top, w: b.width, h: b.height };
      };
      return { stage: r(".walk-stage"), ring: r(".walk-ring"), pointer: r(".walk-pointer") };
    });
    const focus = { x: 600, y: 400, w: 300, h: 80 }; // step 2 of walk-a in fixtures/frames/manifest.json
    const s = m.stage.w / 1440;
    expect(m.stage.w).toBeGreaterThan(column - 2);
    const want = { x: m.stage.x + focus.x * s, y: m.stage.y + focus.y * s, w: focus.w * s, h: focus.h * s };
    for (const [k, got, exp] of [
      ["ring left", m.ring.x, want.x], ["ring top", m.ring.y, want.y],
      ["ring right", m.ring.x + m.ring.w, want.x + want.w], ["ring bottom", m.ring.y + m.ring.h, want.y + want.h],
      ["pointer tip x", m.pointer.x, want.x + want.w / 2], ["pointer tip y", m.pointer.y, want.y + want.h / 2],
    ] as const) {
      expect(Math.abs(got - exp), `${k}: ${got} vs ${exp}`).toBeLessThanOrEqual(2);
    }
  });
}

test("F12 a word that appears only in a walk caption finds the walk page and no frame document", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/docs/");
  await page.locator("button[data-open-modal]").first().click();
  await page.locator("dialog[open] input").first().fill("Summarize");
  await expect(page.locator("dialog[open] a[href*='/docs/frames-fixture/walk/']").first()).toBeVisible();
  const hrefs = await page.locator("dialog[open] a[href]").evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).getAttribute("href") ?? ""));
  expect(hrefs.length).toBeGreaterThan(0);
  expect(hrefs.filter((h) => h.includes("/docs/frames/"))).toEqual([]);
});
