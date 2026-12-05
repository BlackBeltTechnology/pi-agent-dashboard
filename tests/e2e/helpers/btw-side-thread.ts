import { type Browser, expect, type Locator, type Page } from "@playwright/test";
import { byTestId, gotoDashboard, sendPrompt, spawnFreshGitSession } from "./index.js";

/**
 * Shared glue for the `btw-side-thread*.spec.ts` L3 specs (change: add-btw-side-thread).
 *
 * Selectors are the lane's own `data-testid`s (`BtwLane.tsx`) plus the dock
 * toggle (`data-dock-toggle="btw"`); the main composer is found by its
 * placeholder like every other spec. The side-thread question is the LAST user
 * message of the side request, so a `[[faux:<id>]]` sentinel in the question
 * picks the scripted answer (same convention as the main composer).
 */

/** Long (~22 s at the harness FAUX_TPS) single text turn; `slow-stream` is only ~2 s. */
export const HOLD = "[[faux:steer-hold-stream]]";
/** Last streamed word of `steer-hold-stream` (mirrors `STEER_HOLD_LAST` in qa/fixtures). */
export const HOLD_LAST = "hold-499";
/** First streamed word of `steer-hold-stream`. */
export const HOLD_FIRST = "hold-0";
export const SLOW = "[[faux:slow-stream]]";
export const SLOW_LAST = "slow-chunk-39";
export const PLAIN = "[[faux:plain-text]]";

export const mainComposer = (page: Page): Locator => page.getByPlaceholder(/message/i).first();
export const mainTranscript = (page: Page): Locator => byTestId(page, "chatScrollContainer");
export const stopButton = (page: Page): Locator => page.getByTestId("stop-button");

/** The Side thread dock lane (rows layout; the specs run at the 1280 px default width). */
export const btwLane = (page: Page): Locator => page.getByTestId("composer-btw-container");
export const btwTurns = (page: Page): Locator => page.getByTestId("btw-turn");
export const btwInput = (page: Page): Locator => page.getByTestId("btw-input");
export const btwTranscript = (page: Page): Locator => page.getByTestId("btw-transcript");

/** Spawn a fresh session, select it, return its id. */
export async function selectFreshSession(page: Page): Promise<string> {
  const card = await spawnFreshGitSession(page);
  const sessionId = (await card.getAttribute("data-session-id")) ?? "";
  expect(sessionId).toBeTruthy();
  await card.click();
  await page.keyboard.press("Escape").catch(() => {});
  return sessionId;
}

/** Drive the session into a streaming main turn, gated on the live Stop button. */
export async function startMainStream(page: Page, scenario = HOLD): Promise<void> {
  await sendPrompt(page, `${scenario} go`);
  await expect(stopButton(page)).toBeVisible({ timeout: 30_000 });
}

/**
 * Submit text from the MAIN composer with Enter (works idle and mid-stream: the
 * send button turns into Stop while a run is live). `/btw…` is intercepted by
 * the composer and never reaches the main agent.
 */
export async function submitFromMain(page: Page, text: string): Promise<void> {
  const composer = mainComposer(page);
  await composer.waitFor({ state: "visible", timeout: 30_000 });
  await composer.fill(text);
  await composer.press("Enter");
  await expect(composer).toHaveValue("", { timeout: 10_000 });
}

/** `/btw <question>` from the main composer. */
export const askFromMain = (page: Page, question: string): Promise<void> => submitFromMain(page, `/btw ${question}`);

/** Ask in the lane's own composer (waits until it is enabled, i.e. no answer in flight). */
export async function askInLane(page: Page, question: string): Promise<void> {
  const input = btwInput(page);
  await expect(input).toBeEnabled({ timeout: 60_000 });
  await input.fill(question);
  await input.press("Enter");
}

/** Open the Side thread lane if it is collapsed (the dock is an accordion). Idempotent. */
export async function openBtwLane(page: Page): Promise<void> {
  const toggle = page.locator('[data-dock-toggle="btw"]').first();
  await toggle.waitFor({ state: "visible", timeout: 30_000 });
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click({ timeout: 2_000 });
    await expect(toggle).toHaveAttribute("aria-expanded", "true", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** Collapse the Side thread lane if open. Idempotent. */
export async function closeBtwLane(page: Page): Promise<void> {
  const toggle = page.locator('[data-dock-toggle="btw"]').first();
  await expect(async () => {
    if ((await toggle.getAttribute("aria-expanded")) === "true") await toggle.click({ timeout: 2_000 });
    await expect(toggle).toHaveAttribute("aria-expanded", "false", { timeout: 1_000 });
  }).toPass({ timeout: 15_000 });
}

/** `n` finished exchanges and nothing in flight. */
export async function expectExchangesDone(page: Page, n: number, timeout = 60_000): Promise<void> {
  await expect(btwTurns(page)).toHaveCount(n, { timeout });
  await expect(page.getByTestId("btw-inflight")).toHaveCount(0, { timeout });
}

/** Header text of the lane ("1 exchange" / "N exchanges"), exact count (never "11 exchanges" for 1). */
export const exchangeCount = (n: number): RegExp =>
  n === 1 ? /(?:^|\D)1 exchange(?!s)/ : new RegExp(`(?:^|\\D)${n} exchanges`);

/** Wait until the in-flight answer has streamed some text (the answer is "half way"). */
export async function expectPartialStreamed(page: Page, firstWord = HOLD_FIRST): Promise<void> {
  await expect(page.getByTestId("btw-inflight")).toContainText(firstWord, { timeout: 60_000 });
}

/** Open a second browser (own context ⇒ own replay cache) on the same session. */
export async function openSecondBrowser(
  browser: Browser,
  baseURL: string,
  sessionId: string,
): Promise<{ page: Page; close: () => Promise<void> }> {
  const context = await browser.newContext({ baseURL });
  const page = await context.newPage();
  await gotoDashboard(page, `/session/${sessionId}`);
  return { page, close: () => context.close() };
}

/**
 * Negative assertion window: the locator stays at 0 for `ms`. Absence cannot be
 * awaited with a web-first assertion, so the window is the observation period —
 * callers anchor it on a positive signal (the replayed main transcript) first.
 */
export async function expectStaysAbsent(page: Page, locator: Locator, ms = 2_000): Promise<void> {
  await expect(locator).toHaveCount(0);
  await page.waitForTimeout(ms);
  await expect(locator).toHaveCount(0);
}
