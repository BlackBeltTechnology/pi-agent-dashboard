/**
 * Browser E2E — the desktop Settings window is sized from the viewport: width
 * min(1360px, max(85vw, 1040px)) (inside the 16 px side gaps), height min(88vh, 900px); the page
 * column is 880 px; every built-in rail page fits the window; phone Settings is unchanged.
 * Needs the docker harness (`docker/test-up.sh`).
 * Folder settings opens in the same window (settings-fixes-r2 D13, E42).
 * See changes: settings-window-viewport-size (test-plan E3-E7, F1-F3), settings-fixes-r2.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { byTestId, ensureGitSession, FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";

/** Every built-in rail entry, rail order (packages/client/src/components/settings/pages/registry.ts). */
const PAGES = [
  "providers", "default-model", "model-proxy",
  "add-ons", "library", "services", "openspec",
  "appearance", "chat", "session-cards", "sessions", "agent-instructions",
  "security-overview", "remote-access", "folder-access", "secrets",
  "pi", "server", "other-dashboards", "developer",
] as const;

/** Open `/settings/chat` at the given viewport and return the window's bounding box. */
async function openChatAt(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await gotoDashboard(page, "/settings/chat");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 30_000 });
  const box = await dialog.boundingBox();
  expect(box, "the Settings window is laid out").not.toBeNull();
  return box!;
}

function expectSize(box: { width: number; height: number }, w: number, h: number) {
  expect(Math.abs(box.width - w), `width ${box.width} ≈ ${w}`).toBeLessThanOrEqual(1);
  expect(Math.abs(box.height - h), `height ${box.height} ≈ ${h}`).toBeLessThanOrEqual(1);
}

function expectCentred(box: { x: number; width: number }, viewportWidth: number) {
  const left = box.x;
  const right = viewportWidth - (box.x + box.width);
  expect(Math.abs(left - right), `left gap ${left} ≈ right gap ${right}`).toBeLessThanOrEqual(1);
}

test.describe("settings window size", () => {
  test.setTimeout(240_000);

  test("E3: 1024 × 768 keeps the earlier 992 × 676 window, centred", async ({ page }) => {
    const box = await openChatAt(page, 1024, 768);
    expectSize(box, 992, 676);
    expectCentred(box, 1024);
  });

  test("E4: 1100 × 800 — the 1040 px floor binds", async ({ page }) => {
    expectSize(await openChatAt(page, 1100, 800), 1040, 704);
  });

  test("E5: 1440 × 900 — the window follows the viewport (85vw × 88vh)", async ({ page }) => {
    expectSize(await openChatAt(page, 1440, 900), 1224, 792);
  });

  test("E6: 1920 × 1080 and 2560 × 1440 — the window caps at 1360 × 900, centred", async ({ page }) => {
    for (const [w, h] of [[1920, 1080], [2560, 1440]] as const) {
      const box = await openChatAt(page, w, h);
      expectSize(box, 1360, 900);
      expectCentred(box, w);
    }
  });

  test("E7: at 1920 × 1080 the page column is 880 px wide", async ({ page }) => {
    await openChatAt(page, 1920, 1080);
    await expect(page.getByTestId("settings-page-header")).toContainText("Chat", { timeout: 20_000 });
    const colWidth = await page.evaluate(() => {
      const col = document.querySelector('[data-testid="settings-content"] > .overflow-y-auto > div');
      return col ? col.getBoundingClientRect().width : -1;
    });
    expect(Math.abs(colWidth - 880), `column ${colWidth} ≈ 880`).toBeLessThanOrEqual(1);
  });

  test("F1: every built-in rail page fits the window at 1024, 1440 and 1920 px", async ({ page }) => {
    for (const [w, h] of [[1024, 768], [1440, 900], [1920, 1080]] as const) {
      await openChatAt(page, w, h);
      const dialog = page.getByRole("dialog");
      const rail = dialog.getByTestId("settings-nav-rail");
      for (const id of PAGES) {
        const entry = rail.getByTestId(`nav-${id}`);
        await entry.scrollIntoViewIfNeeded();
        await entry.click();
        await expect(entry).toHaveAttribute("aria-current", "page", { timeout: 20_000 });
        await expect(dialog.getByTestId("settings-page-skeleton")).toHaveCount(0, { timeout: 20_000 });
        const overflow = await page.evaluate(() => {
          const win = document.querySelector('[role="dialog"]');
          if (!win) return ["no window"];
          const right = win.getBoundingClientRect().right + 1;
          const out: string[] = [];
          for (const el of win.querySelectorAll("*")) {
            const b = el.getBoundingClientRect();
            if (b.width > 0 && b.right > right) out.push(`${el.tagName}.${(el as HTMLElement).dataset.testid ?? ""} right=${b.right}`);
          }
          const content = win.querySelector('[data-testid="settings-content"]');
          const panes = content ? [content, ...content.children] : [];
          for (const p of panes) if (p.scrollWidth > p.clientWidth) out.push(`pane scrolls sideways ${p.scrollWidth}>${p.clientWidth}`);
          return out;
        });
        expect(overflow, `${w}px · ${id}`).toEqual([]);
      }
    }
  });

  test("F2: at 1920 × 1080 Settings opens over the visible dashboard; Esc returns to the session", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    const card = await ensureGitSession(page);
    await card.click();
    await expect(page).toHaveURL(/\/session\/[^/?#]+$/, { timeout: 30_000 });
    await expect(page.getByTestId("composer-card")).toBeVisible({ timeout: 30_000 });
    const sessionPath = new URL(page.url()).pathname;

    await byTestId(page, "settingsBtn").click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("settings-overlay-underlay")).toBeVisible();
    const box = await dialog.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(280);
    // settings-hotfix: no Esc hint in the header any more (Esc still closes, below).
    await expect(dialog.getByTestId("settings-esc-hint")).toHaveCount(0);

    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(new RegExp(`${sessionPath}$`));
  });

  test("F3: phone Settings (390 × 844) is the grouped list and never scrolls sideways", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoDashboard(page, "/settings");
    await expect(page.getByTestId("settings-phone-list")).toBeVisible({ timeout: 30_000 });
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
    expect(fits).toBe(true);
  });
  // settings-fixes-r2 D13 (E42): Folder settings is the same window as Settings, not a full-screen opaque panel.
  test("E42: at 1920 × 1080 Folder settings is the 1360 × 900 window, centred, over the visible dashboard", async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await ensureGitSession(page); // pins the fixture folder
    await gotoDashboard(page, `/folder/${Buffer.from(FIXTURE_GIT).toString("base64url")}/settings/session-cards`);
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByTestId("directory-settings")).toBeVisible({ timeout: 30_000 });
    const box = await dialog.boundingBox();
    expect(box, "the Folder settings window is laid out").not.toBeNull();
    expectSize(box!, 1360, 900);
    expectCentred(box!, 1920);
    await expect(page.getByTestId("folder-settings-overlay-underlay")).toBeVisible();
  });
});
