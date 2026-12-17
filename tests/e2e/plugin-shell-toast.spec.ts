import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, installFrameInjector, spawnFreshGitSession } from "./helpers/index.js";

/**
 * L3 — the plugin toast tray (`useShellToast`) in BOTH layouts (change:
 * redesign-kb-folder-page-and-stale-resolver, test-plan #F4).
 *
 * The demo-plugin fixture's settings section (`/settings/plugins/demo`) carries a "Show toast" button that calls
 * `useShellToast()` with an Open action (the harness sets PI_DASHBOARD_FIXTURE_PLUGINS=1, so the fixture is built
 * in). Desktop 1440 and phone 375: the toast shows with its action; Open runs the plugin's callback and closes it.
 * Every banner renders through the ONE notification stack (change: addons-queue-strip-and-result-banners): a plugin
 * toast is the ONLY toast there — exactly one toast action, never a duplicate from a second tray. Settings is open
 * on `/settings/plugins/demo`, so the toast shows as a docked line (same text, `toast-action` and ×).
 *
 * NOT RUN until the docker harness is up (`docker/test-up.sh`). Exemplar: plugin-settings-pages.spec.ts.
 */

async function openDemoSettings(page: Page): Promise<void> {
  await gotoDashboard(page);
  await page.goto("/settings/plugins/demo");
  await page.getByTestId("demo-toast").waitFor({ state: "visible", timeout: 30_000 });
}

for (const viewport of [
  { name: "desktop 1440", width: 1440, height: 900 },
  { name: "phone 375", width: 375, height: 812 },
]) {
  test.describe(`plugin shell toast — ${viewport.name}`, () => {
    test.use({ viewport: { width: viewport.width, height: viewport.height } });

    test("F4: a plugin toast with an action is visible; Open runs its callback and closes it", async ({ page }) => {
      await openDemoSettings(page);
      await page.getByTestId("demo-toast").click();

      const action = page.getByTestId("toast-action");
      await expect(page.getByText("Demo plugin toast")).toBeVisible();
      await expect(action).toBeVisible();
      await expect(action).toHaveCount(1);
      await expect(action).toHaveText("Open");

      await action.click();
      await expect(page.getByTestId("demo-toast-opened")).toBeVisible();
      await expect(page.getByText("Demo plugin toast")).toHaveCount(0, { timeout: 5_000 });
    });
  });
}

// See change: addons-queue-strip-and-result-banners (test-plan #F14): a plugin `toast` decorator floats top-right
// while Settings is closed and docks as a line at the bottom of Settings while it is open.
test.describe("plugin toast decorator: floating vs docked", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("F14: floats while Settings is closed, docks while it is open", async ({ page }) => {
    const inject = await installFrameInjector(page);
    await gotoDashboard(page);
    const card = await spawnFreshGitSession(page);
    const sessionId = (await card.getAttribute("data-session-id")) ?? "";
    expect(sessionId).not.toBe("");

    inject.send({
      type: "ext_ui_decorator",
      sessionId,
      descriptor: { kind: "toast", namespace: "e2e", id: "docked", payload: { level: "info", message: "E2E plugin toast", durationMs: 0 } },
    });
    const floating = page.getByTestId("notification-stack").getByText("E2E plugin toast");
    await expect(floating).toBeVisible({ timeout: 15_000 });
    const vp = page.viewportSize();
    const fb = await floating.boundingBox();
    expect(fb && vp ? fb.x + fb.width : 0).toBeGreaterThan((vp?.width ?? 0) / 2); // top-right column
    expect(fb?.y ?? 9999).toBeLessThan(120);

    await page.getByTestId("settings-btn").click();
    await page.getByTestId("settings-content").waitFor({ state: "visible", timeout: 15_000 });
    const dock = page.getByTestId("notification-dock");
    await expect(dock.getByText("E2E plugin toast")).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId("notification-stack")).toHaveCount(0);
  });
});
