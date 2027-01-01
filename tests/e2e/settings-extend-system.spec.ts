import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

/**
 * Extend + System settings pages, rendered-UI behaviour against the docker harness
 * (change: redesign-settings-ux-and-onboarding; tasks 11, 14).
 *
 *  - test-plan AF18  — switching a plugin off on Add-ons updates the rail with no navigation.
 *  - test-plan AF40  — Default model & roles shows the model NAME on a fresh install.
 *  - test-plan (pase) — the pi JSON editor fills the content height (≥ 480 px) and takes focus on a click.
 *
 * The dashboard port comes from the Playwright baseURL (docker/test-up.sh → .pi-test-harness.json).
 */

async function openSettingsAt(page: import("@playwright/test").Page, path: string) {
  await gotoDashboard(page);
  await page.goto(path);
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

/** Settings › pi on a phone (no rail there), JSON tab, editor mounted. */
async function openPhonePiJson(page: import("@playwright/test").Page) {
  await page.goto("/settings/pi");
  await expect(page.getByTestId("settings-phone-bar")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("pi-settings-mode-json").click();
  await expect(page.getByTestId("pi-json-frame").locator(".monaco-editor").first()).toBeVisible({ timeout: 30_000 });
}

test.describe("Extend + System settings", () => {
  // test-plan AF18 / tasks 19.151
  test("AF18: switching Flows off on Add-ons removes it from the rail with no navigation event", async ({ page }) => {
    await openSettingsAt(page, "/settings/add-ons");
    const sw = page.getByTestId("addon-switch-plugin:flows");
    await expect(sw).toBeVisible({ timeout: 30_000 });
    // The Add-on settings group starts collapsed; open it to watch Flows leave it.
    const group = page.getByTestId("nav-plugins-toggle");
    if ((await group.getAttribute("aria-expanded")) !== "true") await group.click();
    await expect(page.getByTestId("nav-plugin-flows")).toBeVisible();

    let navigations = 0;
    page.on("framenavigated", () => { navigations += 1; });
    if ((await sw.getAttribute("aria-checked")) !== "true") await sw.click(); // start from On
    await expect(sw).toHaveAttribute("aria-checked", "true");
    navigations = 0;
    await sw.click();
    // A dependency confirm may ask first; accept it when it does.
    const confirm = page.getByRole("button", { name: /^(Turn off|Disable|Confirm)/ });
    if (await confirm.first().isVisible({ timeout: 1_000 }).catch(() => false)) await confirm.first().click();

    await expect(page.getByTestId("nav-plugin-flows")).toHaveCount(0, { timeout: 15_000 });
    expect(navigations).toBe(0);

    // Restore the harness state.
    await sw.click();
    await expect(page.getByTestId("nav-plugin-flows")).toBeVisible({ timeout: 15_000 });
  });

  // test-plan AF40 / tasks 19.173
  test("AF40: the closed Default model picker shows the model name, with provider/id as its title", async ({ page }) => {
    await openSettingsAt(page, "/settings/default-model");
    const row = page.getByTestId("default-model");
    await expect(row).toBeVisible({ timeout: 20_000 });

    const cfg = await (await page.request.get("/api/config")).json();
    const selected: string | undefined = cfg?.data?.defaultModel;
    test.skip(!selected, "harness has no default model saved");
    const models = (await (await page.request.get("/api/models")).json()).data as Array<{ provider: string; id: string; name?: string }>;
    const m = models.find((x) => `${x.provider}/${x.id}` === selected);
    test.skip(!m, "selected model is not in the catalogue");

    const trigger = row.locator("button[title]").first();
    await expect(trigger).toHaveAttribute("title", selected!);
    await expect(trigger).toHaveText(m!.name ?? selected!);
  });

  // test-plan (pase) / tasks 19.167
  test("pi › JSON: the editor fills the content height (≥ 480 px) and holds focus after a click", async ({ page }) => {
    // A tall desktop viewport: at 720 px the 480 px minimum alone is taller than the space under the page header,
    // so the frame can only scroll into view; here the height is the fill rule, not the minimum.
    await page.setViewportSize({ width: 1280, height: 1000 });
    await openSettingsAt(page, "/settings/pi");
    await page.getByTestId("pi-settings-mode-json").click();
    const frame = page.getByTestId("pi-json-frame");
    await expect(frame).toBeVisible({ timeout: 30_000 });
    await expect(frame.locator(".monaco-editor").first()).toBeVisible({ timeout: 30_000 }); // lazy chunk: click only once mounted

    const box = await frame.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(480);
    const content = await page.getByTestId("settings-content").boundingBox();
    // Desktop: the editor's bottom sits at the content bottom (within a toolbar-free tolerance of the error line).
    expect(box!.y + box!.height).toBeLessThanOrEqual(content!.y + content!.height + 2);

    await frame.click({ position: { x: 20, y: box!.height - 20 } });
    // Monaco's input element (a textarea, or an EditContext element since Monaco 0.53): the editor's textbox either way.
    await expect(frame.getByRole("textbox").first()).toBeFocused();

    // Phone: the editor keeps 480 px and the toolbar wraps onto more than one row.
    // Opened fresh at phone width: crossing the breakpoint swaps the desktop window for the phone page.
    await page.setViewportSize({ width: 375, height: 700 });
    await openPhonePiJson(page);
    const phone = await frame.boundingBox();
    expect(phone!.height).toBeGreaterThanOrEqual(480);
    const bar = await page.getByRole("toolbar", { name: "JSON editor" }).boundingBox();
    expect(bar!.height).toBeGreaterThan(36);
  });
});
