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

  // fix-session-cards-layout-width: real widths, tiers and overlap (test-plan E8–E13, F3, F4).
  const FOLDER_PAGES = ["add-ons", "library", "session-cards", "folder-access"];
  const width = (page: Page, testId: string) => page.getByTestId(testId).evaluate((el) => el.getBoundingClientRect().width);

  test("E8/E9: Folder settings pages share one wide column", async ({ page }) => {
    await ensureGitSession(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    const widths: number[] = [];
    for (const p of FOLDER_PAGES) {
      await gotoDashboard(page, `/folder/${ENC}/settings/${p}`);
      const col = page.getByTestId("directory-settings-content").locator("> div").first();
      await expect(col).toBeVisible({ timeout: 20_000 });
      widths.push((await col.boundingBox())!.width);
    }
    for (const w of widths) {
      expect(w).toBeGreaterThan(1000);
      expect(Math.abs(w - widths[0]!)).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize({ width: 1024, height: 800 });
    await gotoDashboard(page, `/folder/${ENC}/settings/folder-access`);
    const content = await width(page, "directory-settings-content");
    const col = (await page.getByTestId("directory-settings-content").locator("> div").first().boundingBox())!.width;
    expect(Math.abs(content - col)).toBeLessThanOrEqual(1);
  });

  test("E10/E11: preview tier follows the page width in both hosts", async ({ page }) => {
    await ensureGitSession(page);
    await page.setViewportSize({ width: 1600, height: 1000 });
    await gotoDashboard(page, FOLDER_CARDS);
    const pv = page.getByTestId("cards-preview-col");
    await expect(pv).toBeVisible({ timeout: 20_000 });
    expect(Math.abs((await pv.boundingBox())!.width - 480)).toBeLessThanOrEqual(1);
    expect(await pv.locator("> div").first().evaluate((el) => getComputedStyle(el).zoom)).toBe("1");
    await gotoDashboard(page, "/settings/session-cards");
    await expect(pv).toBeVisible({ timeout: 20_000 });
    const pb = (await pv.boundingBox())!;
    expect(Math.abs(pb.width - 372)).toBeLessThanOrEqual(1);
    expect(await pv.locator("> div").first().evaluate((el) => getComputedStyle(el).zoom)).toBe("0.78");
    const rb = (await page.getByTestId("card-row-openspec").boundingBox())!;
    expect(pb.x).toBeGreaterThan(rb.x + rb.width - 1);
  });

  test("E12/E13: narrow page stacks the preview and offers the collapse control", async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 800 });
    await gotoDashboard(page, "/settings/session-cards");
    const pv = page.getByTestId("cards-preview-col");
    await expect(pv).toBeVisible({ timeout: 20_000 });
    const pb = (await pv.boundingBox())!;
    const rb = (await page.getByTestId("card-row-openspec").boundingBox())!;
    expect(pb.y + pb.height).toBeLessThanOrEqual(rb.y + 1);
    await expect(page.getByRole("button", { name: /Live preview/ })).toBeVisible();
    await page.setViewportSize({ width: 1600, height: 1000 });
    await gotoDashboard(page, FOLDER_CARDS);
    await page.getByTestId("cards-page").evaluate((el) => { (el as HTMLElement).style.maxWidth = "700px"; });
    await expect(page.getByRole("button", { name: /Live preview/ })).toBeVisible();
  });

  test("F3/F4: sticky preview never covers a switch and stays within the scroller", async ({ page }) => {
    for (const w of [900, 1023, 1024, 1060, 1600]) {
      for (const url of ["/settings/session-cards", FOLDER_CARDS]) {
        await page.setViewportSize({ width: w, height: 800 });
        await gotoDashboard(page, url);
        await expect(page.getByTestId("cards-preview-col")).toBeVisible({ timeout: 20_000 });
        const rows = page.locator('[data-testid^="card-row-"]');
        const n = await rows.count();
        await rows.nth(n - 1).scrollIntoViewIfNeeded();
        const covered = await page.evaluate(() => {
          const pv = document.querySelector('[data-testid="cards-preview-col"]');
          return [...document.querySelectorAll('[data-testid^="card-row-"] [role="switch"]')].some((sw) => {
            const r = sw.getBoundingClientRect();
            if (r.width === 0) return false;
            const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !!hit && !!pv?.contains(hit);
          });
        });
        expect(covered, `${url} @${w}`).toBe(false);
        if (w === 1600) {
          const { h, sh, bg, pos } = await page.evaluate(() => {
            const pv = document.querySelector('[data-testid="cards-preview-col"]') as HTMLElement;
            const sc = pv.closest(".settings-scroll") as HTMLElement;
            const cs = getComputedStyle(pv);
            return { h: pv.getBoundingClientRect().height, sh: sc.clientHeight, bg: cs.backgroundColor, pos: cs.position };
          });
          expect(h).toBeLessThanOrEqual(sh);
          expect(pos).toBe("sticky");
          expect(bg).not.toMatch(/rgba\(.*, 0\)|transparent/);
        }
      }
    }
  });
});
