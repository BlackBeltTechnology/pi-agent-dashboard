/**
 * L3 — where the live text sits (change: add-dictation-plugin; test-plan #F1, #F2).
 * Exemplars: composer-dock.spec.ts, canvas-chip-tray-overlay.spec.ts.
 */
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { draft, FAKE_MIC, fakeSoniox, mic, startDictation, strip } from "./helpers/dictation.js";
import { FIXTURE_GIT, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

test.use(FAKE_MIC);

const box = async (l: Locator) => {
  const b = await l.boundingBox();
  expect(b).not.toBeNull();
  return b as { x: number; y: number; width: number; height: number };
};
const bottom = (b: { y: number; height: number }) => b.y + b.height;

async function openSession(page: Page): Promise<void> {
  const card = await spawnFreshGitSession(page);
  await card.click();
  await expect(draft(page)).toBeVisible({ timeout: 30_000 });
}

/** Text field, toolbar and mic lie fully inside the viewport. */
async function expectComposerUsable(page: Page): Promise<void> {
  const { height, width } = page.viewportSize()!;
  for (const part of [draft(page), page.getByTestId("composer-settings-row"), mic(page)]) {
    await expect(part).toBeInViewport({ ratio: 1 });
    const b = await box(part);
    expect(bottom(b)).toBeLessThanOrEqual(height + 0.5);
    expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
  }
}

test.describe("dictation strip (L3)", () => {
  test.afterEach(async ({ page }) => {
    await page.request.delete("/api/access/yolo").catch(() => undefined);
  });

  test("#F1: strip, chip tray, open dock, card, from top to bottom; the dock stays joined to the card", async ({ page }) => {
    test.setTimeout(240_000);
    const soniox = await fakeSoniox(page);
    await openSession(page);
    const yolo = await page.request.post("/api/access/yolo", { data: { durationMinutes: 15, base: FIXTURE_GIT, root: FIXTURE_GIT } });
    expect(yolo.ok(), `YOLO activation: ${yolo.status()}`).toBe(true);
    // Below 600 px of height a written deliverable surfaces as a chip in the tray.
    await page.setViewportSize({ width: 1200, height: 590 });
    await sendPrompt(page, "[[faux:canvas-write-md]] go");
    await expect(page.getByTestId("canvas-file-chip")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("working-status")).toHaveCount(0, { timeout: 60_000 });
    const dock = page.getByTestId("composer-dock");
    const toggle = dock.locator("[data-dock-toggle]").first();
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");

    await startDictation(page, soniox);
    soniox.say("run the tests");
    await expect(strip(page)).toContainText("run the tests");
    const [s, tray, d, card] = [await box(strip(page)), await box(page.getByTestId("canvas-chip-tray")), await box(dock), await box(page.getByTestId("composer-card"))];
    expect(bottom(s)).toBeLessThanOrEqual(tray.y + 0.5);
    expect(bottom(tray)).toBeLessThanOrEqual(d.y + 0.5);
    expect(d.y).toBeLessThan(card.y);
    const gap = async () => (await box(page.getByTestId("composer-card"))).y - bottom(await box(dock));
    const during = await gap();
    await expectComposerUsable(page);
    await page.getByTestId("dictation-close").click();
    await expect(strip(page)).toHaveCount(0);
    expect(Math.abs((await gap()) - during), "dictation does not move the dock off the card").toBeLessThanOrEqual(0.5);
  });

  test("#F2: with a phone keyboard open, 100 words scroll inside the strip", async ({ page }) => {
    test.setTimeout(180_000);
    const soniox = await fakeSoniox(page);
    await openSession(page);
    await page.setViewportSize({ width: 375, height: 400 });
    await expect(mic(page)).toBeVisible();
    await startDictation(page, soniox);
    soniox.say(Array.from({ length: 100 }, (_, i) => `word${i}`).join(" "));
    await expect(page.getByTestId("dictation-text")).toContainText("word99");

    const scrolls = await strip(page).evaluate((el) => {
      const region = el.closest('[data-testid="above-composer"]');
      return [region, el.querySelector('[data-testid="dictation-text"]')].some((e) => e !== null && e.scrollHeight > e.clientHeight + 1);
    });
    expect(scrolls).toBe(true);
    await expectComposerUsable(page);
    const target = await box(mic(page));
    expect(target.width).toBeGreaterThanOrEqual(44);
    expect(target.height).toBeGreaterThanOrEqual(44);
  });
});
