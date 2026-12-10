/**
 * Browser E2E — Settings search (the rail combobox).
 * 19.138 (AF5): picking a result pulses the field; reduced motion keeps the outline but not the animation.
 * 19.139 (AF6): Esc with text clears the box and keeps Settings open; Esc in the empty box closes Settings.
 * 19.172 (AF39): on a phone the results replace the list; the page opens with a back arrow and a pulsed field.
 * See change: redesign-settings-ux-and-onboarding (tasks 9.1, 9.2).
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

const SEARCH = "settings-search";

/** Client-side navigation (no reload), the way an in-app link would. */
async function pushRoute(page: Page, to: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, to);
}

async function pickTunnel(page: Page) {
  const box = page.getByTestId(SEARCH);
  await box.fill("tunnel");
  await expect(page.getByTestId("search-hit-tunnel")).toBeVisible();
  await page.getByTestId("search-hit-tunnel").click();
}

test.describe("settings search", () => {
  test.setTimeout(120_000);

  test("19.138: the picked field pulses (default motion) and the pulse is gone after 4 s", async ({ page }) => {
    await gotoDashboard(page, "/settings/server");
    await expect(page.getByTestId(SEARCH)).toBeVisible({ timeout: 20_000 });
    await pickTunnel(page);
    await expect(page).toHaveURL(/\/settings\/remote-access/);
    const flash = page.locator('[data-flash="true"]');
    await expect(flash).toHaveCount(1);
    await expect(flash).toContainText("Reachable by link");
    await page.waitForTimeout(500);
    expect(await flash.evaluate((el) => getComputedStyle(el).animationName)).not.toBe("none");
    await page.waitForTimeout(3500);
    await expect(page.locator('[data-flash="true"]')).toHaveCount(0);
  });

  test("19.138: with reduced motion the outline stays and nothing animates", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await gotoDashboard(page, "/settings/server");
    await expect(page.getByTestId(SEARCH)).toBeVisible({ timeout: 20_000 });
    await pickTunnel(page);
    const flash = page.locator('[data-flash="true"]');
    await expect(flash).toHaveCount(1);
    const style = await flash.evaluate((el) => {
      const s = getComputedStyle(el);
      return { animationName: s.animationName, outlineStyle: s.outlineStyle, outlineWidth: s.outlineWidth };
    });
    expect(style.animationName).toBe("none");
    expect(style.outlineStyle).not.toBe("none");
    expect(Number.parseFloat(style.outlineWidth)).toBeGreaterThan(0);
  });

  test("19.139: Esc clears the box and keeps Settings open; Esc in the empty box closes Settings", async ({ page }) => {
    await gotoDashboard(page, "/");
    await pushRoute(page, "/settings/server");
    const box = page.getByTestId(SEARCH);
    await expect(box).toBeVisible({ timeout: 20_000 });
    await box.fill("heap");
    await expect(page.getByTestId("settings-search-results")).toBeVisible();
    await box.press("Escape");
    await expect(page.getByTestId("settings-search-results")).toHaveCount(0);
    await expect(box).toHaveValue("");
    await expect(page.getByTestId("settings-nav-rail")).toBeVisible();
    await expect(page).toHaveURL(/\/settings\/server$/);
    await box.press("Escape");
    await expect(page.getByTestId("settings-nav-rail")).toHaveCount(0);
    await expect(page).not.toHaveURL(/\/settings\//);
  });

  test("19.172: phone — results replace the list; the page opens with a back arrow and a pulsed field", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoDashboard(page, "/settings");
    const list = page.getByTestId("settings-phone-list");
    await expect(list).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("phone-settings-group-models")).toBeVisible();
    await page.getByTestId(SEARCH).fill("tunnel");
    await expect(page.getByTestId("phone-settings-group-models")).toHaveCount(0);
    const results = page.getByTestId("settings-search-results");
    await expect(results).toBeVisible();
    const first = results.getByRole("option").first();
    expect((await first.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await first.click();
    await expect(page.getByTestId("settings-phone-back")).toBeVisible();
    await expect(list).toHaveCount(0);
    await expect(page.locator('[data-flash="true"]')).toHaveCount(1);
  });

  // See change: settings-hotfix (test-plan #S11): a plugin's search entry jumps to its field.
  test("S11: a Subagents plugin entry opens its page and pulses the keyed field", async ({ page }) => {
    await gotoDashboard(page, "/settings/server");
    const box = page.getByTestId(SEARCH);
    await expect(box).toBeVisible({ timeout: 20_000 });
    await box.fill("inherit context");
    await expect(page.getByRole("option", { name: /Share the parent conversation/ })).toBeVisible();
    await box.press("ArrowDown");
    await box.press("Enter");
    await expect(page).toHaveURL(/\/settings\/plugins\/subagents/);
    const field = page.locator('[data-config-key="inheritContext"]');
    await expect(field).toBeInViewport();
    await expect(field).toHaveAttribute("data-flash", "true");
    await expect(box).toHaveValue("");
    await expect(page.getByTestId("settings-nav-group-label-system")).toBeVisible();
  });
});
