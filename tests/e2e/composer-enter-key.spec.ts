import { expect, type Page, test } from "./fixtures.js";
import { byTestId, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

/**
 * Browser E2E for change: mobile-enter-newline.
 *
 * Return in the main composer follows the primary pointer: desktop (fine) sends as
 * today, touch (coarse) inserts a newline and the Send button sends. While the agent
 * works and the draft has text, a Send button renders beside Stop on every device.
 * Drives the real composer against the docker harness; only the LLM is faux.
 *
 * Covers test-plan rows F6, F7, F8. Exemplars: session-actions-menu.spec.ts
 * (`hasTouch` context), steer-cancel.spec.ts (streaming session, held steer cards).
 */

/** ~22 s single text turn (same faux script as steer-cancel.spec.ts). */
const SLOW_STREAM = "[[faux:steer-hold-stream]] go";

const composer = (page: Page) => page.getByPlaceholder(/message/i).first();

async function freshSession(page: Page): Promise<void> {
  const card = await spawnFreshGitSession(page);
  await card.click();
  await page.keyboard.press("Escape").catch(() => {});
  await composer(page).waitFor({ state: "visible", timeout: 30_000 });
}

async function streamingSession(page: Page): Promise<void> {
  await freshSession(page);
  await sendPrompt(page, SLOW_STREAM);
  await expect(page.getByTestId("stop-button")).toBeVisible({ timeout: 30_000 });
}

test.describe("touch device (coarse pointer)", () => {
  // Chromium reports `(pointer: coarse)` only with mobile emulation (isMobile + hasTouch).
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 1280, height: 800 } });

  test("F6: Return inserts a newline; the Send button sends one two-line prompt", async ({ page }) => {
    test.setTimeout(180_000);
    await freshSession(page);
    expect(await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)).toBe(true);

    const box = composer(page);
    await box.click();
    await box.pressSequentially("line one");
    await box.press("Enter");
    await box.pressSequentially("line two");
    await expect(box).toHaveValue("line one\nline two");
    // Nothing sent: the text exists only as the composer's own value (getByText also matches a textarea).
    await expect(page.getByText("line two").and(page.locator(":not(textarea)"))).toHaveCount(0);

    await byTestId(page, "sendButton").tap();
    await expect(box).toHaveValue("", { timeout: 10_000 });
    await expect(page.getByText(/line one\s*line two/).first()).toBeVisible({ timeout: 30_000 });
  });

  test("F8 (touch): tapping Send beside Stop steers mid-turn and keeps Stop", async ({ page }) => {
    test.setTimeout(180_000);
    await streamingSession(page);
    await composer(page).fill("Then run quality:changed");
    const midSend = byTestId(page, "sendWhileWorking");
    await expect(midSend).toBeVisible();
    await midSend.tap();
    await expect(composer(page)).toHaveValue("", { timeout: 10_000 });
    await expect(byTestId(page, "pendingSteerCard").filter({ hasText: "Then run quality:changed" })).toHaveCount(1, { timeout: 15_000 });
    await expect(page.getByTestId("stop-button")).toBeVisible();
  });
});

test.describe("desktop (fine pointer)", () => {
  test("F7: Return sends at once, also in a narrow window", async ({ page }) => {
    test.setTimeout(180_000);
    // Spawn at desktop width (spawnFreshGitSession polls the desktop session cards), then narrow.
    await freshSession(page);
    await page.setViewportSize({ width: 400, height: 800 });
    await composer(page).waitFor({ state: "visible", timeout: 30_000 });
    expect(await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches)).toBe(false);

    const box = composer(page);
    await box.fill("hello");
    await box.press("Enter");
    await expect(box).toHaveValue("", { timeout: 10_000 });
    await expect(page.getByText("hello", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  });

  test("F8 (desktop): Send beside Stop appears only with text; click and Return both steer", async ({ page }) => {
    test.setTimeout(180_000);
    await streamingSession(page);
    const midSend = byTestId(page, "sendWhileWorking");
    await expect(midSend).toHaveCount(0);

    await composer(page).fill("Then run quality:changed");
    await expect(midSend).toBeVisible();
    await midSend.click();
    await expect(composer(page)).toHaveValue("", { timeout: 10_000 });
    await expect(byTestId(page, "pendingSteerCard").filter({ hasText: "Then run quality:changed" })).toHaveCount(1, { timeout: 15_000 });
    await expect(midSend).toHaveCount(0);

    await composer(page).fill("and the docs");
    await composer(page).press("Enter");
    await expect(composer(page)).toHaveValue("", { timeout: 10_000 });
    await expect(byTestId(page, "pendingSteerCard").filter({ hasText: "and the docs" })).toHaveCount(1, { timeout: 15_000 });
    await expect(page.getByTestId("stop-button")).toBeVisible();
  });
});
