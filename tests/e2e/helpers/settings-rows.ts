/**
 * Settings kit gestures shared by specs (change: redesign-settings-ux-and-onboarding): the collapsed "Advanced"
 * block, the ⋮ menu of a row (secondary and destructive actions) and the confirm dialog destructive ones open.
 */
import { expect, type Locator, type Page } from "@playwright/test";

/** Expand a page's Advanced block (a no-op when it is open). `label` picks one when a page has several. */
export async function openAdvanced(page: Page, label: RegExp = /^Advanced/): Promise<void> {
  const toggle = page.getByTestId("settings-advanced").getByRole("button", { name: label, expanded: false });
  const open = page.getByTestId("settings-advanced").getByRole("button", { name: label, expanded: true });
  await expect(toggle.or(open).first()).toBeVisible({ timeout: 20_000 });
  if ((await open.count()) === 0) await toggle.first().click();
  await expect(open.first()).toBeVisible();
}

/** Choose an entry of the row's ⋮ menu. */
export async function rowMenu(row: Locator, action: string): Promise<void> {
  await row.getByTestId("settings-overflow-menu").click();
  await row.getByRole("menuitem", { name: action, exact: true }).click();
}

/** ⋮ → `action`, then the confirm dialog's button of the same name. */
export async function rowMenuConfirmed(page: Page, row: Locator, action: string): Promise<void> {
  await rowMenu(row, action);
  const confirm = page.getByTestId("settings-confirm-dialog-confirm");
  await expect(confirm).toHaveText(action);
  await confirm.click();
}

/** Save the whole Settings draft and wait for the Save bar to confirm it (`saved`, or `restart` when one is needed). */
export async function saveSettings(page: Page): Promise<void> {
  await page.getByTestId("save-btn").click();
  await expect(page.getByTestId("settings-save-bar")).toHaveAttribute("data-state", /^(saved|restart)$/, { timeout: 30_000 });
}
