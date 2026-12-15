/**
 * E2E: the connection chip follows the server-reported locality, not the URL hostname.
 * The docker harness is the real "container behind localhost" case: the browser opens
 * `localhost:<dashboardPort>`, but the server's socket peer is the port-map gateway.
 * See change: add-client-environment-detection (test-plan #F6, #F7).
 */
import { expect, test } from "./fixtures.js";
import { gotoDashboard, stubClientLocality } from "./helpers/index.js";

const chip = (page: import("@playwright/test").Page) => page.locator('[data-testid="connection-chip"]:visible').first();
const glyph = (page: import("@playwright/test").Page) => chip(page).getByTestId("connection-chip-glyph");

test.describe("client environment locality", () => {
  test("#F6 container behind localhost: server says other-host, chip shows the server glyph and host", async ({ page }) => {
    const health = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/health" && r.status() === 200);
    await gotoDashboard(page);
    const body = (await (await health).json()) as { clientLocality?: { sameHost?: boolean } };
    expect(body.clientLocality?.sameHost).toBe(false);
    await expect(glyph(page)).toHaveAttribute("data-kind", "remote", { timeout: 30_000 });
    await expect(chip(page).locator("span.truncate").first()).toHaveText("localhost");
  });

  test("#F7 same-host verdict: server glyph while unknown, then laptop and 'Local'", async ({ page }) => {
    let release: () => void = () => {};
    const hold = new Promise<void>((r) => {
      release = r;
    });
    await stubClientLocality(page, { sameHost: true, basis: "loopback-peer" }, hold);
    await gotoDashboard(page);
    await expect(glyph(page)).toHaveAttribute("data-kind", "remote");
    release();
    await expect(glyph(page)).toHaveAttribute("data-kind", "local", { timeout: 30_000 });
    await expect(chip(page).locator("span.truncate").first()).toHaveText("Local");
  });
});
