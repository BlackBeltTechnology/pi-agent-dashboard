import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";
import {
  askFromMain,
  btwLane,
  btwTurns,
  exchangeCount,
  expectExchangesDone,
  expectPartialStreamed,
  HOLD,
  HOLD_LAST,
  openBtwLane,
  openSecondBrowser,
  SLOW,
  SLOW_LAST,
  selectFreshSession,
} from "./helpers/btw-side-thread.js";
import { BASE_URL } from "./lifecycle.js";

/**
 * Side thread across browsers (change: add-btw-side-thread).
 *
 * The thread is session-scoped: the bridge owns it, the server fans
 * `btw_state` / `btw_delta` out to every subscriber and replays the cached
 * state to a late one. Two browser contexts (own IndexedDB replay cache each)
 * observe the same session; only the faux LLM is scripted.
 *
 * Covers test-plan rows F16 and F18. Exemplar: coalesced-streaming.spec.ts.
 */

test.describe("side thread — one thread per session (two browsers)", () => {
  test("F16: B2's Side thread lane converges to B1's question and final answer", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const sessionId = await selectFreshSession(page);
    const b2 = await openSecondBrowser(browser, BASE_URL, sessionId);
    try {
      await askFromMain(page, `${SLOW} q1`);
      await expectExchangesDone(page, 1, 90_000);
      await expect(btwTurns(page).first()).toContainText(SLOW_LAST);

      await openBtwLane(b2.page);
      await expectExchangesDone(b2.page, 1, 90_000);

      const b1Text = (await btwTurns(page).first().textContent()) ?? "";
      await expect(btwTurns(b2.page).first()).toHaveText(b1Text);
      await expect(btwTurns(b2.page).first()).toContainText("q1");
      await expect(btwTurns(b2.page).first()).toContainText(SLOW_LAST);

      // Both headers show the same single exchange.
      await expect(btwLane(page)).toContainText(exchangeCount(1));
      await expect(btwLane(b2.page)).toContainText(exchangeCount(1));
    } finally {
      await b2.close();
    }
  });

  test("F18: a browser reloaded mid-answer ends with the identical answer and one question", async ({
    page,
    browser,
  }) => {
    // The side answer is the ~22 s `steer-hold-stream`, not `slow-stream` (~2 s):
    // the reload has to land while the answer is genuinely half streamed.
    test.setTimeout(300_000);
    const sessionId = await selectFreshSession(page);
    const b2 = await openSecondBrowser(browser, BASE_URL, sessionId);
    try {
      await askFromMain(page, `${HOLD} q-late`);

      // B2 watches the answer stream, then reloads half way through it.
      await openBtwLane(b2.page);
      await expectPartialStreamed(b2.page);
      await expect(b2.page.getByTestId("btw-inflight")).not.toContainText(HOLD_LAST);
      await gotoDashboard(b2.page, `/session/${sessionId}`);

      // After done both browsers hold the exact same exchange.
      await expectExchangesDone(page, 1, 120_000);
      await expect(btwTurns(page).first()).toContainText(HOLD_LAST);
      await openBtwLane(b2.page);
      await expectExchangesDone(b2.page, 1, 120_000);
      const b1Text = (await btwTurns(page).first().textContent()) ?? "";
      await expect(btwTurns(b2.page).first()).toHaveText(b1Text);

      // The question shows once in B2's lane (no duplicated in-flight + done copies).
      await expect(btwLane(b2.page).getByText("q-late")).toHaveCount(1);
    } finally {
      await b2.close();
    }
  });
});
