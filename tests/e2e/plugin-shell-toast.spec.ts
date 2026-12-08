import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

/**
 * L3 — the plugin toast tray (`useShellToast`) in BOTH layouts (change:
 * redesign-kb-folder-page-and-stale-resolver, test-plan #F4).
 *
 * The demo-plugin fixture's settings section (`/settings/plugins/demo`) carries a "Show toast" button that calls
 * `useShellToast()` with an Open action (the harness sets PI_DASHBOARD_FIXTURE_PLUGINS=1, so the fixture is built
 * in). Desktop 1440 and phone 375: the toast shows with its action; Open runs the plugin's callback and closes it.
 * The App-level tray is unchanged and not mounted on desktop, so a plugin toast is the ONLY toast there: exactly
 * one toast action, never a duplicate from a second tray.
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
