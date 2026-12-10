/**
 * Browser E2E — Session cards across Settings and Folder settings.
 * 19.149 (AF16): a folder edit leaves Global unchanged and the "Differs in 1 folder" chip appears without a reload.
 * 19.150 (AF17): "Open" beside a differing folder goes to that folder's Session cards.
 * 19.169 (AF36): the session card ⋮ › Card sections… opens the GLOBAL Session cards page.
 * Replaces card-sections-global-pointer.spec.ts (the "Edit global defaults →" pointer was retired).
 * See change: redesign-settings-ux-and-onboarding (tasks 12.2, 16.1, 16.2).
 */
import path from "node:path";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { ensureGitSession, FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";

const ENC = Buffer.from(FIXTURE_GIT).toString("base64url");
const FOLDER_CARDS = `/folder/${ENC}/settings/session-cards`;
const LEAF = path.basename(FIXTURE_GIT);

test.describe("session cards: Settings and Folder settings", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(180_000);

  /** Client-side navigation (no reload), the way an in-app link would. */
  async function pushRoute(page: Page, to: string) {
    await page.evaluate((url) => {
      window.history.pushState({}, "", url);
      window.dispatchEvent(new PopStateEvent("popstate"));
    }, to);
  }

  async function hideGitInFolder(page: Page) {
    await ensureGitSession(page);
    await gotoDashboard(page, FOLDER_CARDS);
    await expect(page.getByTestId("cards-override-summary")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("card-row-git").getByRole("switch", { name: "Git status" }).click();
    await expect(page.getByTestId("cards-override-summary")).toContainText("1 row set in this folder.");
  }

  test.afterEach(async ({ page }) => {
    // Leave the fixture folder clean for the next scenario.
    await gotoDashboard(page, FOLDER_CARDS);
    const reset = page.getByTestId("cards-reset");
    await expect(reset).toBeVisible({ timeout: 20_000 });
    if (await reset.isEnabled()) {
      await reset.click();
      await page.getByTestId("settings-confirm-dialog-confirm").click();
    }
  });

  test("19.149: a folder edit leaves Global On and the chip shows without a reload", async ({ page }) => {
    await hideGitInFolder(page);
    await pushRoute(page, "/settings/session-cards");
    const row = page.getByTestId("card-row-git");
    await expect(row.getByRole("switch", { name: "Git status" })).toHaveAttribute("aria-checked", "true");
    await expect(row.getByTestId("settings-differs-chip")).toContainText("Differs in 1 folder");
  });

  test("19.150: Open goes to that folder's Session cards", async ({ page }) => {
    await hideGitInFolder(page);
    await pushRoute(page, "/settings/session-cards");
    await page.getByTestId("card-row-git").getByTestId("settings-differs-chip").click();
    const list = page.getByTestId("settings-differs-list");
    await expect(list).toContainText(LEAF);
    await list.getByRole("button", { name: new RegExp(`Open Folder settings for ${LEAF}`) }).click();
    await expect(page).toHaveURL(new RegExp(`/folder/${ENC}/settings/session-cards$`));
    await expect(page.getByRole("heading", { level: 1, name: "Folder settings" })).toBeVisible();
    await expect(page.getByTestId("folder-settings-name")).toHaveText(LEAF);
  });

  test("19.169: Card sections… on a session card opens the global Session cards page", async ({ page }) => {
    await ensureGitSession(page);
    await gotoDashboard(page, "/");
    await page.locator('[data-testid^="session-actions-trigger-"]').first().click();
    await page.getByTestId("session-menu-item-card-sections").click();
    await expect(page).toHaveURL(/\/settings\/session-cards$/);
    await expect(page.getByTestId("cards-page")).toBeVisible();
    await expect(page.getByTestId("cards-preview-label")).toContainText("Global");
  });
});
