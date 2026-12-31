import { expect, type Page, test } from "./fixtures.js";
import { ringButton } from "./helpers/context-breakdown.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

/**
 * Browser E2E — `/compact` reports its outcome and stops showing the pre-compaction context size (issue #1463).
 *
 * Real pi, bridge, server and client; only the model is faux. pi keeps the most recent ~20k tokens when it
 * compacts, so the second prompt is large enough to push the first one into the summary.
 * Requires the docker harness with PI_E2E_SEED=1.
 */

const BIG_TEXT = "lorem ipsum dolor sit amet ".repeat(4_000);

async function contextTokens(page: Page, sessionId: string): Promise<number | null> {
  return page.evaluate(async (id) => {
    const body = await (await fetch("/api/sessions")).json();
    const sessions = (Array.isArray(body) ? body : (body.data?.sessions ?? body.data ?? body.sessions)) as Array<{
      id: string;
      contextTokens?: number | null;
    }>;
    const session = sessions.find((s) => s.id === id);
    if (!session) throw new Error(`session ${id} not listed`);
    return session.contextTokens ?? null;
  }, sessionId);
}

test("/compact completes, clears the stale context size, and a second /compact shows pi's refusal", async ({ page }) => {
  const card = await spawnFreshGitSession(page);
  const sessionId = (await card.getAttribute("data-session-id")) as string;
  await card.click();

  await sendPrompt(page, "first [[faux:plain-text]]");
  await expect.poll(() => contextTokens(page, sessionId), { timeout: 30_000 }).toBeGreaterThan(0);
  await sendPrompt(page, `${BIG_TEXT} [[faux:plain-text]]`);
  await expect.poll(() => contextTokens(page, sessionId), { timeout: 30_000 }).toBeGreaterThan(20_000);
  await expect(ringButton(page)).toBeVisible();

  await sendPrompt(page, "/compact");
  await expect(page.getByText("Session compacted")).toBeVisible({ timeout: 30_000 });
  const row = page.locator("div.inline-flex", { has: page.locator("code", { hasText: /^\/compact$/ }) });

  // Soft: one run reports every symptom.
  await expect.soft(row).toHaveText(/completed/);
  await expect.soft.poll(() => contextTokens(page, sessionId), { timeout: 5_000 }).toBeNull();
  await expect.soft(ringButton(page)).toHaveCount(0);

  await sendPrompt(page, "/compact");
  await expect(row).toHaveCount(2);
  await expect.soft(row.last()).toHaveText(/failed.*Already compacted/);

  // The cleared size survives a reload (event replay), and the next reply brings a real one back.
  await page.reload();
  await expect(page.getByText("Session compacted")).toBeVisible({ timeout: 30_000 });
  await expect.soft(ringButton(page)).toHaveCount(0);
  await sendPrompt(page, "again [[faux:plain-text]]");
  await expect.poll(() => contextTokens(page, sessionId), { timeout: 30_000 }).toBeGreaterThan(0);
  await expect(ringButton(page)).toBeVisible();
});
