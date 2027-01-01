import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, pinDirectory } from "./helpers/index.js";

/**
 * L3 — `SettingsOverflowMenu` keyboard contract on the Knowledge base page's source rows (change:
 * redesign-kb-folder-page-and-stale-resolver, test-plan #F13): Enter opens, ArrowDown moves to the next item,
 * Enter runs the positioned item and focus returns to the ⋮ trigger; Escape on a reopened menu closes it.
 *
 * Fixture: docker/fixtures/kb-sample (one source "."). The spec saves a second source `docs` through the REST
 * route so the second row's menu holds Set priority…, Move up, Remove (position 2 = Move up), and restores the
 * single-source config in `finally` (kb-folder-slot.spec.ts asserts the single "." source).
 *
 * NOT RUN until the docker harness is up (`docker/test-up.sh`). Exemplar: kb-settings-sources-search.spec.ts.
 */
const KB_FIXTURE = "/fixtures/kb-sample";
const CONFIG_URL = `/api/kb/config?cwd=${encodeURIComponent(KB_FIXTURE)}`;
const enc = (cwd: string) => Buffer.from(cwd, "utf8").toString("base64url");

async function openKbPage(page: Page): Promise<void> {
  await gotoDashboard(page);
  const skip = page.getByRole("button", { name: /^skip$/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(
    page.getByTestId("onboarding-step-2-cta").or(page.getByTestId("dashboard-add-folder-btn")).first(),
  ).toBeVisible({ timeout: 30_000 });
  if ((await page.getByTestId(`folder-actions-menu-${KB_FIXTURE}`).count()) === 0) await pinDirectory(page, KB_FIXTURE);
  await page.goto(`/folder/${enc(KB_FIXTURE)}/settings/addon/kb`);
  await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 20_000 });
}

test.describe("SettingsOverflowMenu — keyboard", () => {
  test("F13: Enter, ArrowDown, Enter runs the positioned item and returns focus; Escape closes", async ({ page }) => {
    // The config routes answer for known folders only: opening the page pins the fixture first.
    await openKbPage(page);
    // The route validates `sources` as `{ ref }` objects (a bare string is a 400).
    const put = await page.request.put(CONFIG_URL, { data: { sources: [{ ref: "." }, { ref: "docs" }] } });
    expect(put.ok(), `seed a second source: ${put.status()} ${await put.text()}`).toBe(true);
    try {
      await openKbPage(page);
      const rows = page.getByTestId("kb-source-row");
      await expect(rows).toHaveCount(2, { timeout: 20_000 });
      const firstRefBefore = (await rows.first().textContent()) ?? "";

      const trigger = rows.nth(1).getByRole("button", { name: /^More actions for / });
      await trigger.focus();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("menuitem").first()).toBeFocused();

      await page.keyboard.press("ArrowDown");
      await expect(menu.getByRole("menuitem", { name: "Move up" })).toBeFocused();
      await page.keyboard.press("Enter");

      // "Move up" ran: the second source is now first, the menu is closed, focus is back on a ⋮ trigger.
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(rows.first()).not.toHaveText(firstRefBefore);
      await expect(rows.first().getByRole("button", { name: /^More actions for / })).toBeFocused();

      // Escape on a reopened menu closes it and keeps focus on the trigger.
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menu")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(rows.first().getByRole("button", { name: /^More actions for / })).toBeFocused();
    } finally {
      const back = await page.request.put(CONFIG_URL, { data: { sources: [{ ref: "." }] } });
      expect(back.ok(), "restore the single-source fixture config").toBe(true);
    }
  });
});
