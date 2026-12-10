import { expect, test } from "./fixtures.js";
import { mobileRingButton, spawnSessionAfterOneTurn } from "./helpers/context-breakdown.js";

/**
 * Browser E2E — mobile context breakdown sheet (change: add-context-breakdown-view, test-plan #F18, task 5.44).
 *
 * The full-screen sheet is a layout claim (bbox === viewport) jsdom cannot make. Requires the docker
 * harness with PI_E2E_SEED=1 (faux provider).
 */

const MOBILE = { width: 390, height: 844 } as const;
const DESKTOP = { width: 1280, height: 800 } as const;

test("F18 the sheet fills the viewport with four tables and a Back button", async ({ page }) => {
  // The spawn helper needs desktop onboarding affordances; switch to the phone viewport afterwards.
  await page.setViewportSize(DESKTOP);
  const { sessionId } = await spawnSessionAfterOneTurn(page);
  await page.setViewportSize(MOBILE);
  await page.goto(`/session/${sessionId}`);

  await mobileRingButton(page).click();
  await page.getByRole("button", { name: "Details" }).click();
  const sheet = page.getByRole("dialog", { name: "Context breakdown" });
  await expect(sheet).toBeVisible();

  const box = await sheet.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.abs(box!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(box!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(box!.width - MOBILE.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(box!.height - MOBILE.height)).toBeLessThanOrEqual(1);

  for (const name of ["Tools", "Context files", "Skills", "System prompt blocks"]) {
    await expect(sheet.getByRole("heading", { name: new RegExp(`^${name}`) })).toBeVisible();
  }
  const back = sheet.getByRole("button", { name: "Back" });
  await expect(back).toBeVisible();
  await back.click();
  await expect(page.getByRole("dialog", { name: "Context breakdown" })).toHaveCount(0);
  await expect(mobileRingButton(page)).toBeFocused();
});
