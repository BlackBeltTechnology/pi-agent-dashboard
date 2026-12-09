import { expect, type Locator, type Page } from "@playwright/test";
import { sendPrompt, spawnFreshGitSession } from "./index.js";

/**
 * Shared L3 glue for the context-breakdown specs (change: add-context-breakdown-view).
 * Drives the faux provider (no LLM credential): one `[[faux:plain-text]]` turn makes the bridge
 * report context usage (the ring appears) and measure + emit the breakdown.
 */

/** The desktop header ring button (accessible name ends `— show breakdown`). */
export const ringButton = (page: Page): Locator => page.getByRole("button", { name: /show breakdown/ });

/** The mobile ring button (44 px arc-only). */
export const mobileRingButton = (page: Page): Locator => page.getByTestId("context-ring-button");

/** Spawn a fresh faux git session, select it and finish one turn; returns the card + session id. */
export async function spawnSessionAfterOneTurn(page: Page): Promise<{ card: Locator; sessionId: string }> {
  const card = await spawnFreshGitSession(page);
  const sessionId = (await card.getAttribute("data-session-id")) as string;
  expect(sessionId).toBeTruthy();
  await card.click();
  await sendPrompt(page, "[[faux:plain-text]] go");
  return { card, sessionId };
}

/** Wait until the popover shows the six category rows (the breakdown arrived). */
export async function expectCategoryRows(popover: Locator): Promise<void> {
  for (const label of ["System prompt", "Tools", "Project context", "Skills catalogue", "Messages", "Free"]) {
    await expect(popover.getByText(label, { exact: true })).toBeVisible({ timeout: 30_000 });
  }
}
