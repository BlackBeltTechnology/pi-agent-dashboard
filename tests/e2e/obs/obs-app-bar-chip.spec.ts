import { expect, type Page, test } from "../fixtures.js";
import { type ObsStub, stubObsLive } from "../helpers/app-bar-chips.js";
import { gotoDashboard } from "../helpers/index.js";

/**
 * L3 — the OBS app-bar chip with the plugin REST routes stubbed (the harness has
 * no OBS); the slot, the shell, the popover primitive and the poller are REAL.
 * See change: add-app-bar-status-slot (test-plan #F1, #F6, #F7).
 */

const chip = (page: Page) => page.getByTestId("header-app-bar").getByTestId("obs-app-bar-chip");

/** Replace the server's session list with `count` idle sessions. */
async function stubSessions(page: Page, count: number): Promise<void> {
  const sessions = Array.from({ length: count }, (_, i) => ({
    id: `obs-chip-${i + 1}`,
    cwd: "/fixtures/sample-git",
    name: `Session ${i + 1}`,
    source: "tui",
    status: "idle",
    startedAt: Date.now() - 60_000 * (i + 1),
    tokensIn: 0,
    tokensOut: 0,
    cost: 0,
  }));
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (!String(m).includes('"sessions_snapshot"')) return ws.send(m);
      const frame = JSON.parse(String(m)) as { type: string; sessions?: unknown };
      if (frame.type === "sessions_snapshot") frame.sessions = sessions;
      ws.send(JSON.stringify(frame));
    });
  });
}

test.describe("OBS app-bar chip", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  for (const count of [0, 5]) {
    test(`#F1 ${count} sessions: exactly one OBS chip, in the app bar, none on cards, with and without a selection`, async ({ page }) => {
      await stubObsLive(page, { recording: true });
      await stubSessions(page, count);
      await gotoDashboard(page);
      await expect(chip(page)).toHaveAccessibleName(/recording/, { timeout: 20_000 });
      await expect(page.getByTestId("obs-app-bar-chip")).toHaveCount(1);
      if (count === 0) return;
      const cards = page.getByTestId("session-card-desktop");
      await expect(cards).toHaveCount(count, { timeout: 20_000 });
      await expect(cards.getByTestId("obs-app-bar-chip")).toHaveCount(0);
      await cards.first().click();
      await expect(page).toHaveURL(/\/session\//);
      await expect(page.getByTestId("obs-app-bar-chip")).toHaveCount(1);
      await expect(chip(page)).toHaveAccessibleName(/recording/);
    });
  }

  test("#F6 keyboard: Enter opens the popover on its first control, Escape closes it and returns focus to the chip", async ({ page }) => {
    await stubObsLive(page);
    await gotoDashboard(page);
    await expect(chip(page)).toHaveAccessibleName(/connected/, { timeout: 20_000 });
    await chip(page).focus();
    await page.keyboard.press("Enter");
    const popover = page.getByTestId("obs-app-bar-popover");
    await expect(popover).toBeVisible();
    await expect(popover.getByLabel("Scene")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(popover).toHaveCount(0);
    await expect(chip(page)).toBeFocused();
  });

  test("#F7 a scene switch sends one POST and the popover converges to the new scene", async ({ page }) => {
    const obs: ObsStub = await stubObsLive(page);
    await gotoDashboard(page);
    await expect(chip(page)).toHaveAccessibleName(/connected/, { timeout: 20_000 });
    await chip(page).click();
    const scene = page.getByTestId("obs-app-bar-popover").getByLabel("Scene");
    await expect(scene).toHaveValue("Webcam");
    await scene.selectOption("Desktop");
    await expect(scene).toHaveValue("Desktop");
    await expect(scene).toBeEnabled();
    expect(obs.posts).toEqual([{ path: "obs/scene", body: { sceneName: "Desktop" } }]);
  });
});
