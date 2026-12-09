import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, pinDirectory } from "./helpers/index.js";

/**
 * L3 — Folder settings › "Add-on settings" (change: redesign-kb-folder-page-and-stale-resolver,
 * test-plan #F7, #F8, #F9). The kb plugin claims `folder-settings-page`; the fixture folder is
 * docker/fixtures/kb-sample (materialised at /fixtures/kb-sample). The harness folder has no drifted AGENTS.md
 * rows, so `/api/kb/stats` is answered with its real body and `staleCount` forced to 37 (the rail pill is the
 * subject, not the triage).
 *
 * NOT RUN until the docker harness is up (`docker/test-up.sh`). Exemplars: plugin-settings-pages.spec.ts (rail),
 * folder-actions-menu.spec.ts (one control, no duplicate).
 */
const KB_FIXTURE = "/fixtures/kb-sample";
const STATS_ROUTE = "**/api/kb/stats*";
const enc = (cwd: string) => Buffer.from(cwd, "utf8").toString("base64url");
const settingsUrl = (suffix = "") => `/folder/${enc(KB_FIXTURE)}/settings${suffix}`;

async function prepareShell(page: Page): Promise<void> {
  await gotoDashboard(page);
  const skip = page.getByRole("button", { name: /^skip$/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(
    page.getByTestId("onboarding-step-2-cta").or(page.getByTestId("dashboard-add-folder-btn")).first(),
  ).toBeVisible({ timeout: 30_000 });
  // Folder settings only opens for a folder in the sidebar.
  if ((await page.getByTestId(`folder-actions-menu-${KB_FIXTURE}`).count()) === 0) await pinDirectory(page, KB_FIXTURE);
}

/** Real stats, `staleCount` forced. */
async function forceStale(page: Page, staleCount: number): Promise<void> {
  await page.route(STATS_ROUTE, async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as Record<string, unknown>;
    await route.fulfill({ response: res, json: { ...body, staleCount } });
  });
}

test.describe("Folder settings — add-on pages", () => {
  test("F7: the rail lists the five core pages, then Add-on settings › Knowledge base with pill 37", async ({ page }) => {
    await prepareShell(page);
    await forceStale(page, 37);
    await page.goto(settingsUrl());

    const nav = page.getByTestId("directory-settings-nav");
    await expect(nav).toBeVisible({ timeout: 20_000 });
    for (const label of ["Add-ons", "Library", "Session cards", "Agent instructions", "Folder access"]) {
      await expect(nav.getByRole("button", { name: label, exact: true })).toBeVisible();
    }
    const group = nav.getByRole("group", { name: "Add-on settings" });
    const kb = group.getByTestId("folder-settings-addon-kb");
    await expect(kb).toContainText("Knowledge base");
    await expect(kb).toContainText("37", { timeout: 20_000 });

    await kb.click();
    await expect(page).toHaveURL(new RegExp(`/folder/${enc(KB_FIXTURE)}/settings/addon/kb$`));
    await expect(page.getByRole("heading", { level: 2, name: "Knowledge base" })).toBeVisible();
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
  });

  test("F8: an unknown add-on page says it isn't available and links to the first folder page", async ({ page }) => {
    await prepareShell(page);
    await page.goto(settingsUrl("/addon/nope"));

    const unavailable = page.getByTestId("folder-addon-unavailable");
    await expect(unavailable).toContainText("This page isn't available for this folder", { timeout: 20_000 });
    await unavailable.getByTestId("folder-addon-unavailable-link").click();
    await expect(page).toHaveURL(new RegExp(`/folder/${enc(KB_FIXTURE)}/settings/add-ons$`));
  });

  test("F9: exactly one kb-reindex-now in Folder settings, and none in the generic maintenance block", async ({ page }) => {
    await prepareShell(page);

    // First page: the generic "Folder" section, which carries the maintenance contributions.
    await page.goto(settingsUrl());
    await expect(page.getByTestId("folder-actions-section")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("folder-maintenance-kb-reindex")).toHaveCount(0);
    await expect(page.getByTestId("folder-row-kb-reindex")).toHaveCount(0);

    // The plugin's own page renders the one control.
    await page.getByTestId("folder-settings-addon-kb").click();
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("kb-reindex-now")).toHaveCount(1);
    await expect(page.getByTestId("folder-maintenance-kb-reindex")).toHaveCount(0);
  });
});
