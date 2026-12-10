import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";
import { expandWayIn, openRemoteAccess } from "./helpers/remote-access.js";

/**
 * Browser E2E for changes `add-remote-access-wizard` and `settings-hotfix` (9.18, test-plan #A15) — the Remote access
 * page against the docker harness defaults: the container binds `0.0.0.0` through `PI_DASHBOARD_HOST`
 * (docker/compose.yml), accepts no LAN requests and runs no tunnel. Restart/resume is covered at L1 only: the harness
 * already listens on all interfaces, so the restart path cannot be driven here.
 *
 * Nothing is stubbed — these assert the strip, the cards and the step plan converge on what the REAL server reports.
 */
test.describe("remote access page (harness defaults)", () => {
  // The first-launch display modal opens when the container has no stored
  // display prefs and its backdrop then intercepts every click. Seed prefs once.
  test.beforeAll(async ({ request }) => {
    await request.patch("/api/preferences/display", { data: { debugTools: false } });
  });

  test("A15: the strip, three cards in order, inline expand and collapse, and the Devices section", async ({ page }) => {
    await gotoDashboard(page);
    await openRemoteAccess(page);

    const strip = page.getByTestId("remote-strip");
    await expect(strip).toContainText("Opens from:");
    await expect(strip).toContainText("This computer");
    await expect(strip).toContainText("Public link: off", { timeout: 15_000 });
    await expect(page.getByTestId("remote-link")).toHaveCount(0);

    const order = await page.locator('[data-testid^="remote-access-card-"][data-testid$="wifi"], [data-testid="remote-access-card-mesh"], [data-testid="remote-access-card-public"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid")));
    expect(order).toEqual(["remote-access-card-wifi", "remote-access-card-mesh", "remote-access-card-public"]);

    // Expand "Anyone with the link" in place: no dialog, then collapse.
    await page.getByTestId("remote-access-card-public-toggle").click();
    await expect(page.getByTestId("remote-access-card-public-steps")).toBeVisible();
    // Settings is itself the one dialog; the retired Remote access dialog must not open on top of it.
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(page.getByRole("dialog").getByTestId("remote-access-card-public-steps")).toBeVisible();
    await page.getByTestId("remote-access-card-public-collapse").click();
    await expect(page.getByTestId("remote-access-card-public-steps")).toHaveCount(0);

    await expect(page.getByTestId("remote-devices")).toBeVisible();
  });

  // A server that already binds every interface skips Listen on network.
  test("F2: On my Wi-Fi — Listen on network is already set, Let devices ask is current", async ({ page }) => {
    await gotoDashboard(page);
    await openRemoteAccess(page);
    await expandWayIn(page, "wifi");

    const listen = page.getByTestId("remote-access-card-wifi-step-bind");
    await expect(listen).toContainText("all networks (0.0.0.0)", { timeout: 15_000 });
    await expect(page.getByTestId("remote-access-card-wifi-step-accept")).toHaveAttribute("data-state", "current");
  });
});
