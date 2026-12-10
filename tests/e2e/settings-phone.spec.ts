/**
 * Browser E2E — Settings on a phone (375×812) plus the rail / list row heights.
 * 19.142 (AF9): `/settings` is a grouped list (search, Get started first, Models…Add-on settings, no
 *   tab strip); a row drills into a full-width page with group + title in the bar and the Save bar
 *   at the bottom; "Back to Settings" returns to the list.
 * 19.143 (AF10): every registry page keeps `scrollWidth ≤ 375` and a non-empty body.
 * 19.145 (AF12): desktop rail items ≥ 36 px; phone list rows and search result rows ≥ 44 px.
 * Needs the docker harness (`docker/test-up.sh`).
 * See change: redesign-settings-ux-and-onboarding (test-plan AF9, AF10, AF12).
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { gotoDashboard, routeProviderData } from "./helpers/index.js";

const PHONE = { width: 375, height: 812 };

/** Registry pages in rail order (`packages/client/src/components/settings/pages/registry.ts` SETTINGS_PAGES). */
const REGISTRY_PAGES = [
  "providers", "default-model", "model-proxy",
  "add-ons", "library", "services", "openspec",
  "appearance", "chat", "session-cards", "sessions", "agent-instructions",
  "security-overview", "remote-access", "devices", "folder-access", "secrets",
  "pi", "server", "other-dashboards", "developer",
] as const;

const GROUP_ORDER = ["models", "extend", "workspace", "security", "system", "addons"] as const;

/** Setup unfinished: no provider connected, no models, no Default model — so "Get started" shows. */
async function setupUnfinished(page: Page) {
  routeProviderData(page, { statuses: [] });
  await page.route("**/api/models", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: [] }) })
      : route.fallback(),
  );
  await page.route("**/api/config", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    try {
      const res = await route.fetch();
      const json = await res.json();
      if (json?.data) json.data.defaultModel = "";
      await route.fulfill({ response: res, body: JSON.stringify(json) });
    } catch {
      // The page navigated away mid-request (the response body is disposed): nothing left to answer.
    }
  });
}

async function heightsBelow(rows: Locator, floor: number): Promise<string[]> {
  const out: string[] = [];
  for (const row of await rows.all()) {
    if (!(await row.isVisible())) continue;
    const h = (await row.boundingBox())?.height ?? 0;
    if (h < floor) out.push(`${(await row.getAttribute("data-testid")) ?? (await row.textContent())}: ${Math.round(h)}px`);
  }
  return out;
}

test.describe("settings on a phone", () => {
  test.setTimeout(180_000);

  test("19.142 AF9: the list drills down to a full-width page and Back to Settings returns to the list", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await setupUnfinished(page);
    await gotoDashboard(page, "/settings");

    const list = page.getByTestId("settings-phone-list");
    await expect(list).toBeVisible({ timeout: 20_000 });
    await expect(list.getByTestId("settings-search")).toBeVisible();
    await expect(list.getByRole("tablist")).toHaveCount(0);
    await expect(page.getByTestId("settings-page-tabs")).toHaveCount(0);

    // "Get started" is the first row, above every group.
    const rows = list.locator('[data-testid^="phone-settings-row-"]');
    await expect(rows.first()).toHaveAttribute("data-testid", "phone-settings-row-get-started");
    await expect(rows.first()).toContainText("Get started");

    // Group headings in order: Models … Add-on settings.
    const tops: number[] = [];
    for (const id of GROUP_ORDER) {
      const group = list.getByTestId(`phone-settings-group-${id}`);
      await expect(group).toBeVisible();
      tops.push((await group.boundingBox())?.y ?? -1);
    }
    expect(tops).toEqual([...tops].sort((a, b) => a - b));
    await expect(list.getByTestId("phone-settings-group-models")).toContainText("Models");
    await expect(list.getByTestId("phone-settings-group-addons")).toContainText("Add-on settings");

    await list.getByTestId("phone-settings-row-chat").click();
    await expect(page).toHaveURL(/\/settings\/chat$/);
    await expect(list).toHaveCount(0);
    const bar = page.getByTestId("settings-phone-bar");
    await expect(bar).toContainText("Workspace");
    await expect(bar).toContainText("Chat");
    await expect(page.getByTestId("settings-nav-rail")).toHaveCount(0);
    const body = page.getByTestId("settings-content");
    const bodyBox = await body.boundingBox();
    expect(bodyBox?.width ?? 0).toBeGreaterThanOrEqual(PHONE.width - 1);

    // The Save bar slot sits at the bottom of the page once there is something to save.
    const input = page.getByTestId("editor-large-file-limit-input");
    await expect(input).toBeVisible({ timeout: 20_000 });
    const original = await input.inputValue();
    await input.fill(original === "37" ? "38" : "37");
    const saveBar = page.getByTestId("settings-save-bar");
    await expect(saveBar).toBeVisible();
    const saveBox = await saveBar.boundingBox();
    expect(Math.round((saveBox?.y ?? 0) + (saveBox?.height ?? 0))).toBeGreaterThanOrEqual(PHONE.height - 2);
    await input.fill(original);

    await page.getByTestId("settings-phone-back").click();
    await expect(page.getByTestId("settings-phone-list")).toBeVisible();
    await expect(page.getByTestId("phone-settings-row-chat")).toBeVisible();
  });

  test("19.143 AF10: every registry page fits 375 px with a non-empty body", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await gotoDashboard(page, "/settings");
    await expect(page.getByTestId("settings-phone-list")).toBeVisible({ timeout: 20_000 });

    const failures: string[] = [];
    for (const id of REGISTRY_PAGES) {
      await page.goto(`/settings/${id}`);
      const body = page.getByTestId("settings-content");
      await expect(body, id).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(300);
      const scrollWidth = await page.evaluate(() => document.scrollingElement?.scrollWidth ?? 0);
      if (scrollWidth > PHONE.width) failures.push(`${id}: scrollWidth ${scrollWidth}`);
      const box = await body.boundingBox();
      if (!box || box.width === 0 || box.height === 0) failures.push(`${id}: page body ${box?.width ?? 0}x${box?.height ?? 0}`);
    }
    expect(failures).toEqual([]);
  });

  test("19.145 AF12: desktop rail items ≥ 36 px; phone list rows and search result rows ≥ 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoDashboard(page, "/settings/services");
    const rail = page.getByTestId("settings-nav-rail");
    await expect(rail).toBeVisible({ timeout: 20_000 });
    if ((await page.getByTestId("nav-plugins-toggle").getAttribute("aria-expanded")) !== "true") {
      await page.getByTestId("nav-plugins-toggle").click();
    }
    const railItems = rail.locator(
      'button[data-testid^="nav-"]:not([data-testid^="nav-plugin-status-"]):not([data-testid^="nav-dirty-"]):not([data-testid^="nav-promoted-off-"])',
    );
    expect(await railItems.count()).toBeGreaterThan(20);
    expect(await heightsBelow(railItems, 36)).toEqual([]);

    await page.setViewportSize(PHONE);
    await page.goto("/settings");
    const list = page.getByTestId("settings-phone-list");
    await expect(list).toBeVisible({ timeout: 20_000 });
    const listRows = list.locator('[data-testid^="phone-settings-row-"], [data-testid="phone-settings-show-all"]');
    // 20 rows since settings-hotfix retired the Devices page (merged into Remote access).
    expect(await listRows.count()).toBeGreaterThanOrEqual(20);
    expect(await heightsBelow(listRows, 44)).toEqual([]);

    await list.getByTestId("settings-search").fill("port");
    const results = page.getByTestId("settings-search-results");
    await expect(results).toBeVisible();
    const options = results.getByRole("option");
    expect(await options.count()).toBeGreaterThan(0);
    expect(await heightsBelow(options, 44)).toEqual([]);
  });
});
