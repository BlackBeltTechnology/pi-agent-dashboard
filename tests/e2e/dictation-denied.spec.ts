/**
 * L3 — dictation when the user refuses the microphone (change: add-dictation-plugin;
 * test-plan #F8, second half). Apart from dictation.spec.ts: a browser flag decides it.
 */
import { expect, test } from "./fixtures.js";
import { DENIED_MIC, draft, fakeSoniox, mic, strip } from "./helpers/dictation.js";
import { spawnFreshGitSession } from "./helpers/index.js";

test.use(DENIED_MIC);

test("#F8: a denied permission is named and uses up no key", async ({ page }) => {
  test.setTimeout(180_000);
  const soniox = await fakeSoniox(page);
  const card = await spawnFreshGitSession(page);
  await card.click();
  await expect(draft(page)).toBeVisible({ timeout: 30_000 });
  await mic(page).click();
  await expect(strip(page)).toContainText("Microphone access was denied", { timeout: 15_000 });
  expect(soniox.prepares()).toBe(0);
});
