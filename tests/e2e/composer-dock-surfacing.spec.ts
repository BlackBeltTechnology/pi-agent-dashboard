/**
 * L3 — composer dock Preview lane + surfaced rows (change: move-canvas-server-chip-to-dock-lane;
 * test-plan #X13, #F9–#F13).
 *
 * Same synthetic-bridge setup as `composer-dock-collapse.spec.ts`: a session under the pre-trusted
 * `FIXTURE_GIT` reports background processes; `/api/session-diff` and `/api/quota` are stubbed per
 * page. The declared server comes from a bridge `canvas_server_declare` (identity `port:<n>`).
 * Extra plugin surfaces (the "+N more" cases) go through the opt-in test seam
 * `window.__piDockSurfaces.request(pluginId, input)` — the same store path `useDockSurface()` takes.
 * The collapsed bit lives in `localStorage` (`pi-dashboard:composer-dock-collapsed:<sessionId>`).
 * The dashboard port is the fixtures' baseURL — never hardcoded.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import {
  type ComposerBridge,
  connectComposerBridge,
  ensureFixturePinned,
  fakeProcesses,
  openComposerSession,
  stubQuota,
} from "./helpers/composer-bridge.js";
import { gotoDashboard } from "./helpers/index.js";

const PORT = 4620;
const dock = (page: Page) => page.getByTestId("composer-dock");
const bar = (page: Page) => page.getByTestId("composer-dock-bar");
const hide = (page: Page) => page.getByTestId("composer-dock-hide");
const lane = (page: Page) => page.getByTestId("composer-dock-lane-preview");
const surfaced = (page: Page) => page.getByTestId("composer-dock-surface");
const transcript = (page: Page) => page.getByTestId("chat-scroll-container");

type Box = { x: number; y: number; width: number; height: number };
const box = async (l: Locator): Promise<Box> => {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b as Box;
};
const intersects = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const inside = (a: Box, b: Box) =>
  a.x >= b.x - 0.5 && a.y >= b.y - 0.5 && a.x + a.width <= b.x + b.width + 0.5 && a.y + a.height <= b.y + b.height + 0.5;

async function stubDiff(page: Page, paths: string[]): Promise<void> {
  await page.route("**/api/session-diff*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        success: true,
        data: {
          files: paths.map((p) => ({ path: p, changes: [], origin: "edit", sessionOwned: true, previewable: true, additions: 903, deletions: 88 })),
          isGitRepo: true,
          totalAdditions: 903 * paths.length,
          totalDeletions: 88 * paths.length,
        },
      }),
    }),
  );
}

async function open(page: Page, tag: string): Promise<ComposerBridge> {
  await page.addInitScript(() => {
    (window as unknown as { __piDockSurfaceTestHook?: boolean }).__piDockSurfaceTestHook = true;
  });
  await gotoDashboard(page);
  await ensureFixturePinned(page);
  const bridge = await connectComposerBridge(page, tag);
  await openComposerSession(page, bridge.sessionId);
  bridge.setProcesses(fakeProcesses(4));
  await expect(dock(page)).toBeVisible({ timeout: 20_000 });
  return bridge;
}

function declare(bridge: ComposerBridge, title = "KeyConnect admin mock"): void {
  bridge.send({ type: "canvas_server_declare", requestId: `rq-${Date.now()}`, sessionId: bridge.sessionId, port: PORT, title });
}

async function pluginSurface(page: Page, sessionId: string, pluginId: string, title: string): Promise<void> {
  await page.evaluate(
    ([sid, pid, t]) => {
      const w = window as unknown as { __piDockSurfaces: { request: (p: string, i: Record<string, unknown>) => () => void } };
      w.__piDockSurfaces.request(pid, { sessionId: sid, key: `k-${pid}`, title: t, action: { label: "View", onActivate: () => {} } });
    },
    [sessionId, pluginId, title] as const,
  );
}

test.describe("composer dock — Preview lane and surfaced rows (L3)", () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await stubQuota(page);
    await stubDiff(page, ["notes.md"]);
  });

  test("#X13: full-width editor shows no server affordance anywhere; split brings the Preview lane back", async ({ page }) => {
    const bridge = await open(page, "surf-full");
    try {
      declare(bridge);
      await expect(lane(page)).toBeVisible({ timeout: 20_000 });
      await page.getByTestId("layout-mode-split").first().click();
      await page.getByTestId("layout-mode-full").first().click();
      await expect(lane(page)).toBeHidden();
      await expect(page.locator("[data-testid='canvas-server-chip']")).toHaveCount(0);
      await expect(page.getByTestId("canvas-chip-tray")).toHaveCount(0);
      await expect(surfaced(page)).toHaveCount(0);
      await page.getByTestId("layout-mode-split").first().click();
      // The split chat column is under 520 px here, so the dock is compact: lanes are chips and
      // the Preview lane itself opens from its chip.
      const chip = page.getByTestId("composer-dock-chip-preview");
      await expect(chip).toBeVisible();
      await chip.click();
      await expect(page.getByTestId("composer-dock-sheet")).toContainText(String(PORT));
    } finally {
      bridge.close();
    }
  });

  test("#F11: at 375 px the Preview segment stays whole at the bar's end; earlier segments truncate; bar 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    await stubDiff(page, Array.from({ length: 98 }, (_, i) => `src/file-${i}.ts`));
    const bridge = await open(page, "surf-phone");
    try {
      declare(bridge);
      await expect(page.getByTestId("composer-dock-chip-preview")).toBeVisible({ timeout: 20_000 });
      await hide(page).click();
      // Close the surfaced row so only the bar is measured.
      await page.getByTestId("composer-dock-surface-dismiss").first().click();
      await expect(surfaced(page)).toHaveCount(0);
      const barBox = await box(bar(page));
      expect(Math.round(barBox.height)).toBe(44);
      const pinned = await box(page.getByTestId("composer-dock-bar-pinned"));
      expect(inside(pinned, barBox)).toBe(true);
      await expect(page.getByTestId("composer-dock-bar-pinned")).toContainText("1 preview server");
      const truncated = await bar(page).evaluate((el) => {
        const span = el.firstElementChild as HTMLElement;
        return span.scrollWidth > span.clientWidth && getComputedStyle(span).textOverflow === "ellipsis";
      });
      expect(truncated).toBe(true);
    } finally {
      bridge.close();
    }
  });

  test("#F9: the surfaced row sits inside the dock, in flow; it never covers the transcript; chrome stays put", async ({ page }) => {
    const bridge = await open(page, "surf-flow");
    try {
      await hide(page).click();
      await expect(bar(page)).toBeVisible();
      const header = await box(page.getByTestId("header-app-bar").first());
      const root = await box(page.getByTestId("composer-root").first());
      declare(bridge);
      const row = surfaced(page).first();
      await expect(row).toBeVisible({ timeout: 20_000 });
      const rowBox = await box(row);
      expect(inside(rowBox, await box(dock(page)))).toBe(true);
      const scroller = await box(transcript(page));
      expect(intersects(rowBox, scroller), "row ∩ transcript (rows + scrollbar)").toBe(false);
      const lastRow = await transcript(page).evaluate((el) => {
        const rows = el.querySelectorAll("[data-index], [data-testid^='chat-row']");
        const last = rows[rows.length - 1]?.getBoundingClientRect();
        return last ? { x: last.x, y: last.y, width: last.width, height: last.height } : null;
      });
      if (lastRow) expect(intersects(rowBox, lastRow)).toBe(false);
      const headerAfter = await box(page.getByTestId("header-app-bar").first());
      const rootAfter = await box(page.getByTestId("composer-root").first());
      for (const k of ["x", "y", "width", "height"] as const) {
        expect(Math.abs(headerAfter[k] - header[k]), `header.${k}`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(rootAfter[k] - root[k]), `composer.${k}`).toBeLessThanOrEqual(0.5);
      }
    } finally {
      bridge.close();
    }
  });

  test("#F10: a scrolled-up transcript keeps scrollTop when a row appears and when it is closed", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 600 });
    const bridge = await open(page, "surf-scroll");
    try {
      await hide(page).click();
      // Grow the transcript past the viewport, then park 400 px above the bottom.
      await transcript(page).evaluate((el) => {
        const filler = document.createElement("div");
        filler.style.height = "3000px";
        filler.setAttribute("data-e2e-filler", "");
        el.firstElementChild?.prepend(filler);
      });
      await transcript(page).evaluate((el) => el.scrollTo(0, el.scrollHeight - el.clientHeight - 400));
      await page.waitForTimeout(300);
      const parked = await transcript(page).evaluate((el) => el.scrollTop);
      declare(bridge);
      await expect(surfaced(page).first()).toBeVisible({ timeout: 20_000 });
      await page.waitForTimeout(300);
      expect(Math.abs((await transcript(page).evaluate((el) => el.scrollTop)) - parked)).toBeLessThanOrEqual(1);
      await page.getByTestId("composer-dock-surface-dismiss").first().click();
      await expect(surfaced(page)).toHaveCount(0);
      await page.waitForTimeout(300);
      expect(Math.abs((await transcript(page).evaluate((el) => el.scrollTop)) - parked)).toBeLessThanOrEqual(1);
    } finally {
      bridge.close();
    }
  });

  test("#F12: at 375 px Open, close and +1 more are ≥ 44×44 and fully visible", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 800 });
    const bridge = await open(page, "surf-targets");
    try {
      declare(bridge);
      await expect(page.getByTestId("composer-dock-chip-preview")).toBeVisible({ timeout: 20_000 });
      await hide(page).click();
      await pluginSurface(page, bridge.sessionId, "e2e-a", "Subagent review finished");
      await pluginSurface(page, bridge.sessionId, "e2e-b", "Task 4.2 done");
      await expect(surfaced(page)).toHaveCount(2);
      const more = page.getByTestId("composer-dock-surfaces-more");
      await expect(more).toHaveText("+1 more");
      const viewport = page.viewportSize() as { width: number; height: number };
      const view = { x: 0, y: 0, width: viewport.width, height: viewport.height };
      const targets = [
        page.getByTestId("composer-dock-surface-action").first(),
        page.getByTestId("composer-dock-surface-dismiss").first(),
        more,
      ];
      for (const t of targets) {
        const b = await box(t);
        expect(b.width).toBeGreaterThanOrEqual(43.5);
        expect(b.height).toBeGreaterThanOrEqual(43.5);
        expect(inside(b, view)).toBe(true);
      }
    } finally {
      bridge.close();
    }
  });

  test("#F13: on a 375×320 pane with every row revealed the composer stays inside the chat pane; the bar is whole", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 320 });
    const bridge = await open(page, "surf-short");
    try {
      declare(bridge);
      await expect(page.getByTestId("composer-dock-chip-preview")).toBeVisible({ timeout: 20_000 });
      await hide(page).click();
      await pluginSurface(page, bridge.sessionId, "e2e-a", "Subagent review finished");
      await pluginSurface(page, bridge.sessionId, "e2e-b", "Task 4.2 done");
      await page.getByTestId("composer-dock-surfaces-more").click();
      await expect(surfaced(page)).toHaveCount(3);
      await page.waitForTimeout(300);
      const pane = await box(page.getByTestId("split-chat-pane").first());
      expect(inside(await box(page.getByTestId("composer-root").first()), pane)).toBe(true);
      expect(inside(await box(bar(page)), pane)).toBe(true);
      const scrollable = await page.getByTestId("composer-dock-surfaces").evaluate((el) => getComputedStyle(el).overflowY);
      expect(scrollable).toBe("auto");
    } finally {
      bridge.close();
    }
  });
});
