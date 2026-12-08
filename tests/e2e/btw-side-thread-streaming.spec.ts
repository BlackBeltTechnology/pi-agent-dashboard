import { PLAIN_TEXT_MARKER, STEER_HOLD_LAST } from "../../qa/fixtures/faux-scenarios.js";
import { expect, type Page, test } from "./fixtures.js";
import {
  askFromMain,
  btwTurns,
  expectExchangesDone,
  expectPartialStreamed,
  HOLD,
  HOLD_LAST,
  mainTranscript,
  PLAIN,
  selectFreshSession,
  startMainStream,
  stopButton,
} from "./helpers/btw-side-thread.js";

/**
 * The side thread runs beside the main agent (change: add-btw-side-thread).
 *
 * A side-thread call is a separate, no-tools completion on the bridge; it never
 * enters the main run's queue, abort or transcript. These specs drive a live
 * main turn and a side answer at the same time and check that each one's
 * lifecycle (done / stopped / aborted) leaves the other alone. Only the LLM is
 * faux.
 *
 * Covers test-plan rows F17, F21, F22. Exemplars: optimistic-prompt.spec.ts
 * (F17), steer-cancel.spec.ts (F21), subagent-queue-stop.spec.ts (F22).
 *
 * The long turn is `steer-hold-stream` (~22 s) rather than `slow-stream`
 * (~2 s): both runs must overlap long enough to act on the other.
 */

const HOLD_TEXT = Array.from({ length: 500 }, (_unused, i) => `hold-${i}`).join(" ");

/** The streamed main answer as rendered (whitespace-collapsed), or "" while it is not complete. */
async function mainAnswer(page: Page): Promise<string> {
  const text = (await mainTranscript(page).innerText()).replace(/\s+/g, " ");
  const start = text.indexOf("hold-0 ");
  const end = text.indexOf(HOLD_LAST);
  return start >= 0 && end >= 0 ? text.slice(start, end + HOLD_LAST.length) : "";
}

/** Both streaming: a live main turn plus a side answer that already streamed a few words. */
async function bothStreaming(page: Page, question: string): Promise<void> {
  await selectFreshSession(page);
  await startMainStream(page, HOLD);
  await askFromMain(page, question);
  await expectPartialStreamed(page);
  await expect(stopButton(page)).toBeVisible();
}

test.describe("side thread beside a running main turn", () => {
  test("F17: a side answer completes while main is still streaming; main's final text is unaffected", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    expect(HOLD_LAST).toBe(STEER_HOLD_LAST);

    await selectFreshSession(page);
    await startMainStream(page, HOLD);
    await askFromMain(page, `${PLAIN} q`);

    // The side answer is done while the main turn is still live and unfinished.
    await expectExchangesDone(page, 1, 60_000);
    await expect(btwTurns(page).first()).toContainText(PLAIN_TEXT_MARKER);
    await expect(stopButton(page)).toBeVisible();
    await expect(mainTranscript(page)).not.toContainText(HOLD_LAST);

    await expect(mainTranscript(page)).toContainText(HOLD_LAST, { timeout: 120_000 });
    await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
    const withSide = await mainAnswer(page);
    expect(withSide).toBe(HOLD_TEXT);
    // Side-thread text never leaks into the main transcript.
    await expect(mainTranscript(page)).not.toContainText(PLAIN_TEXT_MARKER);

    // Control run: the same main turn in a fresh session, no side question.
    await selectFreshSession(page);
    await startMainStream(page, HOLD);
    await expect(mainTranscript(page)).toContainText(HOLD_LAST, { timeout: 120_000 });
    await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
    expect(await mainAnswer(page)).toBe(withSide);
  });

  test("F21: Stop answer stops only the side answer and keeps its partial text; main runs to its end", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await bothStreaming(page, `${HOLD} q-stop`);

    await page.getByTestId("btw-stop").click();

    // Side exchange: stopped, with the text streamed so far kept.
    const turn = btwTurns(page).first();
    await expect(turn).toContainText("Stopped", { timeout: 30_000 });
    await expect(page.getByTestId("btw-inflight")).toHaveCount(0);
    const answer = turn.locator(":scope > div").nth(1);
    await expect(answer).toContainText(/hold-\d+/);
    await expect(answer).not.toContainText(HOLD_LAST);

    // Main was never touched: still live right after the stop, then it finishes in full.
    await expect(stopButton(page)).toBeVisible();
    await expect(mainTranscript(page)).toContainText(HOLD_LAST, { timeout: 120_000 });
    await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
    expect(await mainAnswer(page)).toBe(HOLD_TEXT);
  });

  test("F22: aborting the main turn leaves the side answer running to its full text", async ({ page }) => {
    test.setTimeout(300_000);
    await bothStreaming(page, `${HOLD} q-keep`);

    await stopButton(page).click();
    await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
    // Main ended early (aborted): its answer never reached the last word.
    await expect(mainTranscript(page)).not.toContainText(HOLD_LAST);

    // The side answer is still going, then completes with the whole scripted text.
    await expect(page.getByTestId("btw-inflight")).toBeVisible();
    await expectExchangesDone(page, 1, 120_000);
    const turn = btwTurns(page).first();
    await expect(turn).toContainText(HOLD_LAST);
    await expect(turn).not.toContainText("Stopped");
    await expect(mainTranscript(page)).not.toContainText(HOLD_LAST);
  });
});
