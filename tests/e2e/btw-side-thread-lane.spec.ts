import { PLAIN_TEXT_MARKER } from "../../qa/fixtures/faux-scenarios.js";
import { expect, type Page, test } from "./fixtures.js";
import {
  askFromMain,
  askInLane,
  btwInput,
  btwLane,
  btwTranscript,
  btwTurns,
  closeBtwLane,
  exchangeCount,
  expectExchangesDone,
  expectStaysAbsent,
  HOLD,
  HOLD_LAST,
  mainTranscript,
  openBtwLane,
  PLAIN,
  selectFreshSession,
  startMainStream,
  stopButton,
  submitFromMain,
} from "./helpers/btw-side-thread.js";
import { byTestId, expandQueueLane, gotoDashboard, sendPrompt } from "./helpers/index.js";

/**
 * The Side thread lane in the composer dock (change: add-btw-side-thread).
 *
 * The thread persists as `dashboard.btw` session entries, replays as ONE
 * `btw_state` snapshot (never a chat row), can be cleared, handed to the main
 * agent, and its composer must stay reachable under the dock height cap. Only
 * the LLM is faux.
 *
 * Covers test-plan rows F19, F20, F23, F24. Exemplars:
 * custom-entry-replay-parity.spec.ts (F19), replay-delta-on-reload.spec.ts
 * (F20), followup-settle-drain.spec.ts (F23), split-composer-overflow.spec.ts
 * (F24).
 *
 * F23 holds the main agent busy with the ~22 s `steer-hold-stream` rather than
 * `slow-stream` (~2 s) so the hand-off is confirmed while main is really busy.
 */

/** A main turn first, so the thread's copied context is a real conversation. */
async function sessionWithMainTurn(page: Page): Promise<string> {
  const sessionId = await selectFreshSession(page);
  await sendPrompt(page, `${PLAIN} go`);
  await expect(mainTranscript(page)).toContainText(PLAIN_TEXT_MARKER, { timeout: 60_000 });
  await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
  return sessionId;
}

test.describe("side thread lane", () => {
  test("F19: a reload restores the thread and its copy marker; the main chat gets no custom row", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    const sessionId = await sessionWithMainTurn(page);

    await askFromMain(page, `${PLAIN} q-one`);
    await expectExchangesDone(page, 1);
    await askInLane(page, `${PLAIN} q-two`);
    await expectExchangesDone(page, 2);
    await expect(btwLane(page)).toContainText(exchangeCount(2));
    await expect(byTestId(page, "chatScrollContainer").getByTestId("custom-entry-card")).toHaveCount(0);

    await gotoDashboard(page, `/session/${sessionId}`);
    await expect(mainTranscript(page)).toContainText(PLAIN_TEXT_MARKER, { timeout: 60_000 });

    await openBtwLane(page);
    await expectExchangesDone(page, 2);
    await expect(btwLane(page)).toContainText(exchangeCount(2));
    await expect(btwTurns(page).nth(0)).toContainText("q-one");
    await expect(btwTurns(page).nth(1)).toContainText("q-two");
    await expect(page.getByTestId("btw-copy-marker")).toContainText(/Copied from turn/);
    // `dashboard.btw` entries are never a chat row (live or replayed).
    await expect(page.getByTestId("custom-entry-card")).toHaveCount(0);
  });

  test("F20: a cleared thread leaves no lane, before or after a reload", async ({ page }) => {
    test.setTimeout(240_000);
    const sessionId = await sessionWithMainTurn(page);

    await askFromMain(page, `${PLAIN} q-gone`);
    await expectExchangesDone(page, 1);
    await expect(btwLane(page)).toBeVisible();

    await submitFromMain(page, "/btw:clear");
    await expect(btwLane(page)).toHaveCount(0, { timeout: 15_000 });

    await gotoDashboard(page, `/session/${sessionId}`);
    await expect(mainTranscript(page)).toContainText(PLAIN_TEXT_MARKER, { timeout: 60_000 });
    await expectStaysAbsent(page, btwLane(page));
    await expect(page.locator('[data-dock-toggle="btw"]')).toHaveCount(0);
  });

  test("F23: inject while main is busy queues one follow-up; it lands in main after settle, marked Sent to main", async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await selectFreshSession(page);
    // The exchange's question carries the plain-text sentinel: the injected follow-up (which quotes it) is
    // the last user message of the main turn it triggers, so that turn is a short scripted reply.
    await askFromMain(page, `${PLAIN} q-inject`);
    await expectExchangesDone(page, 1);

    await startMainStream(page, HOLD);

    await page.getByTestId("btw-handoff-open").click();
    await expect(page.getByTestId("btw-handoff")).toBeVisible();
    await expect(page.getByTestId("btw-handoff-delivery")).toContainText(/queued/i);
    const draft = (await page.getByTestId("btw-handoff-text").textContent()) ?? "";
    expect(draft).toContain("q-inject");
    await page.getByTestId("btw-handoff-send").click();

    // Queue lane: exactly one queued follow-up carrying the draft.
    await expandQueueLane(page);
    await expect(byTestId(page, "queueChipFollowup")).toHaveCount(1, { timeout: 15_000 });
    const firstLine = (draft.split("\n")[0] ?? "").trim().slice(0, 40);
    expect(firstLine.length).toBeGreaterThan(0);
    await expect(byTestId(page, "queueChipFollowup").first()).toContainText(firstLine);

    // After main settles the follow-up drains into the main chat as a user message.
    await expect(byTestId(page, "queuePanel")).toHaveCount(0, { timeout: 120_000 });
    await expect(mainTranscript(page)).toContainText(HOLD_LAST, { timeout: 30_000 });
    await expect(mainTranscript(page)).toContainText("q-inject", { timeout: 60_000 });

    // The side lane is still there and its exchange is marked as sent.
    await openBtwLane(page);
    await expect(btwTurns(page)).toHaveCount(1);
    await expect(btwTurns(page).first().getByTestId("btw-sent-to-main")).toHaveText("Sent to main", {
      timeout: 30_000,
    });
  });

  test("F24: with 30 exchanges at 1280×600 the side composer stays in the viewport and one Tab from the transcript reaches it", async ({
    page,
  }) => {
    test.setTimeout(600_000);
    await page.setViewportSize({ width: 1280, height: 600 });
    await selectFreshSession(page);

    await askFromMain(page, `${PLAIN} q1`);
    await expectExchangesDone(page, 1);
    for (let i = 2; i <= 30; i++) {
      await askInLane(page, `${PLAIN} q${i}`);
      await expectExchangesDone(page, i);
    }
    await expect(btwLane(page)).toContainText(exchangeCount(30));

    // Open the lane afresh (close, then open).
    await closeBtwLane(page);
    await openBtwLane(page);

    const composer = page.getByTestId("btw-composer");
    await expect(composer).toBeInViewport({ ratio: 1 });
    const viewport = page.viewportSize();
    const box = await composer.boundingBox();
    expect(viewport).not.toBeNull();
    expect(box).not.toBeNull();
    expect(box?.x).toBeGreaterThanOrEqual(0);
    expect(box?.y).toBeGreaterThanOrEqual(0);
    expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(viewport?.width ?? 0);
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(viewport?.height ?? 0);

    // The transcript is the (only) scrolling region.
    const transcript = btwTranscript(page);
    await expect(transcript).toBeVisible();
    const overflows = await transcript.evaluate((el) => el.scrollHeight > el.clientHeight);
    expect(overflows, "transcript scrolls inside the lane").toBe(true);

    // Keyboard: Tab from the transcript lands on the side-thread composer.
    await transcript.focus();
    await expect(transcript).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(btwInput(page)).toBeFocused();
  });
});
