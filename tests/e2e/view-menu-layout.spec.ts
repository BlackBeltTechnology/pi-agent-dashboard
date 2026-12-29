import { expect, type Locator, type Page, test } from "./fixtures.js";
import { spawnFreshGitSession } from "./helpers/index.js";

/**
 * Geometry of the regrouped View menu (test-plan #F24): the help of every
 * heading is readable inside the menu's scrolling list, the list never scrolls
 * sideways, and phone controls are finger-sized. jsdom has no layout, so only
 * the browser can check this.
 * See change: keep-last-tool-call-open (design D7).
 */

const HEADINGS = ["Messages", "Reasoning", "Tool groups", "Tool types", "Extensions", "Notifications", "Layout"];
const SLACK = 1;

/** Tip edges relative to the list's visible area (negative top / positive bottom = clipped). */
const overflow = (page: Page) =>
  page.evaluate(() => {
    const list = document.querySelector('[data-testid="chat-view-list"]') as HTMLElement;
    const tip = document.querySelector('[data-testid="settings-help-tip"]') as HTMLElement;
    const l = list.getBoundingClientRect();
    const t = tip.getBoundingClientRect();
    return { top: t.top - l.top, bottom: t.bottom - l.bottom, tipHeight: t.height, listHeight: l.height, sideways: list.scrollWidth - list.clientWidth };
  });

async function openMenu(page: Page): Promise<Locator> {
  await page.getByTitle("View options").first().click();
  const menu = page.getByTestId("chat-view-popover");
  await expect(menu).toBeVisible();
  // The extension groups arrive with a fetch; wait for them so the list has its final height.
  await expect(menu.getByRole("checkbox", { name: "Other entries" })).toBeAttached();
  return menu;
}

async function expectEveryHelpReadable(page: Page, menu: Locator, open: (help: Locator) => Promise<void>) {
  for (const heading of HEADINGS) {
    const help = menu.getByRole("button", { name: `About ${heading}`, exact: true });
    await open(help);
    await expect(menu.getByRole("tooltip"), heading).toBeVisible();
    const o = await overflow(page);
    expect(o.sideways, `${heading}: no horizontal scroll`).toBe(0);
    expect(o.top, `${heading}: the help's start is visible`).toBeGreaterThanOrEqual(-SLACK);
    if (o.tipHeight <= o.listHeight) {
      expect(o.bottom, `${heading}: the help's end is visible`).toBeLessThanOrEqual(SLACK);
    } else {
      await page.getByTestId("chat-view-list").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      expect((await overflow(page)).bottom, `${heading}: the help's end can be scrolled into view`).toBeLessThanOrEqual(SLACK);
    }
    await page.keyboard.press("Escape");
    await expect(menu.getByRole("tooltip"), heading).toHaveCount(0);
    await expect(menu, "Escape closes only the help").toBeVisible();
  }
}

test.describe("View menu layout", () => {
  test.setTimeout(120_000);

  for (const height of [800, 420]) {
    test(`#F24 every help is readable at 1280x${height} (keyboard focus)`, async ({ page }) => {
      const card = await spawnFreshGitSession(page);
      await card.click();
      await page.setViewportSize({ width: 1280, height });
      const menu = await openMenu(page);
      await expectEveryHelpReadable(page, menu, async (help) => {
        await help.evaluate((el) => (el as HTMLElement).blur());
        await help.focus();
      });
    });
  }

  test.describe("phone", () => {
    test.use({ hasTouch: true });

    test("#F24 every help opens on one tap and is readable at 375x720; controls are 44 px high", async ({ page }) => {
      const card = await spawnFreshGitSession(page);
      await card.click();
      await page.setViewportSize({ width: 375, height: 720 });
      const menu = await openMenu(page);
      const heights = await menu.evaluate((el) =>
        [...el.querySelectorAll<HTMLElement>('label:has(input[type="checkbox"]), [role="radio"]')].map((c) => c.getBoundingClientRect().height),
      );
      expect(heights.length).toBeGreaterThan(20);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(44);
      await expectEveryHelpReadable(page, menu, (help) => help.tap());
    });
  });
});
