import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, spawnFreshGitSession } from "./helpers/index.js";
import { BASE_URL } from "./lifecycle.js";

// Notification center — "To review" rows (change: add-review-rows-to-question-stack).
//
// A faux session finishes a turn while NO browser views it: the server stamps
// `unread` + `unreadReason` + `unreadAt`, so every browser lists it under "To review".
// Session B finishes unviewed; session A is the one page 1 keeps on screen. The
// turn is driven through the REST prompt endpoint (same road as
// `background-stream-selection.spec.ts`) so B stays unselected throughout.
//
// Test-plan: #F10 (viewed elsewhere clears the row on every browser),
// #X3 (a crash shows as "Crashed" on a browser that never opened the session).

/** Spawn B (the unviewed session) then A (kept on screen by page 1). Returns B's id and card. */
async function spawnUnviewed(page: Page) {
  const cardB = await spawnFreshGitSession(page);
  const idB = (await cardB.getAttribute("data-session-id")) ?? "";
  expect(idB).not.toBe("");
  const cardA = await spawnFreshGitSession(page);
  await cardA.click();
  return { idB, cardB };
}

async function openPanelOf(page: Page) {
  await page.getByTestId("question-pill").click();
  await expect(page.getByTestId("question-panel")).toBeVisible();
}

test.describe("notification center — To review", () => {
  test("#F10 opening the session on one browser clears its row on the other", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const { idB, cardB } = await spawnUnviewed(page);

    const res = await page.request.post(`/api/session/${idB}/prompt`, { data: { text: "[[faux:plain-text]] go" } });
    expect(res.ok(), `prompt rejected: ${res.status()}`).toBeTruthy();
    // B settled while unviewed → page 1's pill carries a review segment, and B's own
    // row is listed (other unread sessions left on the shared harness must not satisfy this).
    await expect(page.getByTestId("pill-review")).toBeVisible({ timeout: 90_000 });
    await openPanelOf(page);
    await expect(page.getByTestId(`review-row-${idB}`)).toBeVisible({ timeout: 90_000 });
    await page.keyboard.press("Escape");

    const ctx2 = await browser.newContext({ baseURL: BASE_URL });
    const page2 = await ctx2.newPage();
    try {
      await gotoDashboard(page2);
      await expect(page2.getByTestId("pill-review")).toBeVisible({ timeout: 30_000 });
      await openPanelOf(page2);
      const row = page2.getByTestId(`review-row-${idB}`);
      await expect(row).toBeVisible({ timeout: 15_000 });

      // Browser 1 opens B from its card → `session_view` clears `unread` for everyone.
      await cardB.click();
      await expect(row).toHaveCount(0, { timeout: 5_000 });
    } finally {
      await ctx2.close();
    }
  });

  test("#X3 a crash is shown as Crashed on a browser that never opened the session", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const { idB } = await spawnUnviewed(page);

    const res = await page.request.post(`/api/session/${idB}/prompt`, { data: { text: "[[faux:model-error]] go" } });
    expect(res.ok(), `prompt rejected: ${res.status()}`).toBeTruthy();
    await expect(page.getByTestId("pill-review")).toBeVisible({ timeout: 90_000 });
    await openPanelOf(page);
    await expect(page.getByTestId(`review-row-${idB}`)).toBeVisible({ timeout: 90_000 });
    await page.keyboard.press("Escape");

    // A fresh browser: it only ever sees B through session fields, never its chat.
    const ctx2 = await browser.newContext({ baseURL: BASE_URL });
    const page2 = await ctx2.newPage();
    try {
      await gotoDashboard(page2);
      await expect(page2.getByTestId("pill-review")).toBeVisible({ timeout: 30_000 });
      await openPanelOf(page2);
      await expect(page2.getByTestId(`review-row-${idB}`)).toContainText("Crashed", { timeout: 15_000 });
    } finally {
      await ctx2.close();
    }
  });
});
