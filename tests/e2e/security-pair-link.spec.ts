/**
 * E2E: Security & access › Remote access › Devices holds the pairing card itself (redesign-settings-ux-and-onboarding, 13.3;
 * replaces the retired "Pair a device links to Gateway" journey of collapse-pairing-into-gateway F3).
 *
 * WHAT ONLY THIS LEVEL CAN PROVE
 * ------------------------------
 * That the Devices route renders the real pairing card (QR + code) inside the page in a real browser, and that
 * the old `/settings/gateway` deep link still lands somewhere that explains remote access (Remote access page).
 */
import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

test.describe("Remote access Devices holds the pairing card", () => {
  test("the Pair a device section is on /settings/remote-access and the old pair link is gone", async ({ page }) => {
    await gotoDashboard(page);
    await page.goto("/settings/remote-access");

    const section = page.getByTestId("pair-a-device");
    await expect(section).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("security-pair-link")).toHaveCount(0);
    await expect(page.getByTestId("paired-devices")).toBeVisible();
  });

  test("the legacy /settings/gateway deep link resolves to Remote access", async ({ page }) => {
    await gotoDashboard(page);
    await page.goto("/settings/gateway");
    await page.waitForURL(/\/settings\/remote-access$/, { timeout: 15_000 });
  });
});
