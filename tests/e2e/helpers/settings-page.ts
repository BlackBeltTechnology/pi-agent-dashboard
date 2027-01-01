/**
 * Shared L3 helpers for the redesigned Settings pages and add-on settings pages.
 * See change: redesign-settings-ux-and-onboarding.
 */
import type { Page } from "@playwright/test";
import { expect } from "../fixtures.js";

/** Open Settings the way a user does (header button) and wait for the rail. */
export async function openSettings(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Settings", exact: true }).first().click();
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

/** Open a built-in page through the rail, in the SAME document. `pageId` is the page registry id (`server`, `pi`, …). */
export async function railGotoPage(page: Page, pageId: string): Promise<void> {
  await page.getByTestId("settings-nav-rail").getByTestId(`nav-${pageId}`).click();
  await expect(page).toHaveURL(new RegExp(`/settings/${pageId}$`));
  await expect(page.getByTestId("settings-page-skeleton")).toHaveCount(0, { timeout: 20_000 });
}

/** Expand the collapsed-by-default "Advanced"-style disclosure titled `label` (its content is not mounted while closed). */
export async function openDisclosure(page: Page, label: string): Promise<void> {
  const toggle = page
    .getByTestId("settings-content")
    .locator(`[data-testid="settings-advanced"][data-block-title="${label}"]`)
    .locator("button[aria-expanded]")
    .first();
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

/**
 * Report every requirement of add-on `id` as MET. The harness installs no third-party pi extension, and an add-on
 * page whose requirement is unmet shows the "Not set up yet" card instead of its fields (spec plugin-settings-consistency
 * "Needs-setup add-on pages show a setup card first"). Only that row of the real `/api/plugins` answer is rewritten;
 * the page, its own routes and every other row stay real. Call it BEFORE the page first loads.
 */
export async function routeRequirementsMet(page: Page, id: string): Promise<void> {
  await page.route("**/api/plugins", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { plugins?: { id: string; status?: unknown }[] };
    for (const row of body.plugins ?? []) {
      if (row.id === id) row.status = { ...(row.status as object), missingRequirements: [] };
    }
    await route.fulfill({ response: res, json: body });
  });
}
