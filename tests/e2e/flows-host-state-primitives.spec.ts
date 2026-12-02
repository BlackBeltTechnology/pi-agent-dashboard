import { expect, test } from "./fixtures.js";
import { ensureCanaryState } from "./helpers/runtime-canary.js";
import { openIdleGrid } from "./helpers/flow-card-grid.js";
import { spawnFreshGitSession } from "./helpers/index.js";
import { flowMenuItem, openSessionMenu, sessionMenuPanel } from "./helpers/session-actions-menu.js";

/**
 * L3 — the runtime-delivered, trusted flows plugin reads host state through the UI primitive registry
 * (change: externalize-flows-and-subagents; test-plan #F4, #F5).
 *
 * NEEDS the runtime-delivered plugin lane (phase 6: the flows plugin staged as a runtime bundle and trusted in the
 * harness). Authored ahead of that lane and NOT yet run; `ensureCanaryState` is the lane's placeholder trust gate and
 * must be swapped for the flows plugin's own trust helper once phase 6 lands. Exemplar: runtime-plugin-app.spec.ts.
 */

test.describe("runtime flows plugin host-state primitives (L3)", () => {
  test("F4: the flows menu item renders in menu mode via ui:use-action-list-menu and closes the host menu on activation", async ({ page, request }) => {
    test.setTimeout(180_000);
    await ensureCanaryState(request, "trusted"); // TODO(phase 6): trust the runtime-delivered flows plugin instead.
    await page.setViewportSize({ width: 1440, height: 900 });
    const card = await spawnFreshGitSession(page);
    await card.click();
    const panel = await openSessionMenu(page, card);
    // Menu mode = a vertical list of role="menuitem" buttons (the standalone ui:action-list is a horizontal chip row).
    const item = flowMenuItem(page, /new flow|edit mode for this project/i);
    test.skip((await item.count()) === 0, "the harness project lists flows, so the flows menu entry (flowless sessions only) is absent");
    await expect(item.first()).toBeVisible();
    await expect(panel.getByRole("menuitem").first()).toBeVisible();
    await item.first().click();
    // After activation the host menu is closed.
    await expect(sessionMenuPanel(page)).toHaveCount(0, { timeout: 10_000 });
  });

  test("F5: at 390×844 the flow dashboard renders its mobile layout (ui:use-is-mobile), not the desktop one", async ({ page, request }) => {
    test.setTimeout(180_000);
    await ensureCanaryState(request, "trusted"); // TODO(phase 6): trust the runtime-delivered flows plugin instead.
    await page.setViewportSize({ width: 1440, height: 900 });
    await openIdleGrid(page, { openCards: false }); // attaches the idle flow (persisted per session in localStorage)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByTestId("flow-dashboard-mobile-bar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("flow-dashboard")).toHaveCount(0);
  });
});
