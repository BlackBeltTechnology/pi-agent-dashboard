import { expect, type Page, test } from "./fixtures.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

// L3 (docker harness) row for change: reduce-live-stream-bandwidth.
//
// The server holds superseded streaming snapshots of a transcript the page does
// not show. The unit tests prove the frames; only a real browser proves that the
// client declares what it shows, that opening the session mid-stream shows the
// text, and that the reload cursor survives the declared omissions.
//
// Markers duplicated verbatim from `qa/fixtures/faux-scenarios.ts`
// (`coalesce-multiparagraph`, ~10 s of streaming), as in
// `coalesced-streaming.spec.ts`.

const PARAGRAPH_MARKERS = Array.from({ length: 8 }, (_unused, i) => `Coalesce paragraph ${i + 1}.`);
const STREAM_TAIL = "coalesce stream complete";

async function expectWholeTranscript(page: Page): Promise<void> {
  await expect(page.getByText(STREAM_TAIL).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".chat-stream-live")).toHaveCount(0);
  const text = await page.getByTestId("chat-scroll-container").innerText();
  for (const marker of [...PARAGRAPH_MARKERS, STREAM_TAIL]) {
    expect(text.split(marker).length - 1, `"${marker}" must appear once`).toBe(1);
  }
}

test("a session that streamed while hidden shows its full transcript when opened, and after a reload", async ({ page }) => {
  test.setTimeout(240_000);

  // Registered before the first navigation, so it sees the app's socket.
  let hiddenId = "";
  let omittingFrames = 0;
  page.on("websocket", (ws) => {
    ws.on("framereceived", ({ payload }) => {
      const text = typeof payload === "string" ? payload : payload.toString("utf8");
      if (hiddenId && text.includes(hiddenId) && text.includes('"coalescedFrom"')) omittingFrames++;
    });
  });

  const hidden = await spawnFreshGitSession(page);
  hiddenId = (await hidden.getAttribute("data-session-id")) ?? "";
  expect(hiddenId).not.toBe("");
  // Spawning reloads the page, so open the hidden session only afterwards: this
  // page must be subscribed to it, and then navigate away without a reload.
  // The helper may return a known card that the reloaded page lists late, so
  // wait for an id not seen before.
  const cardIds = () =>
    page.getByTestId("session-card-desktop").evaluateAll((els) => els.map((el) => el.getAttribute("data-session-id") ?? ""));
  const known = new Set([...(await cardIds()), hiddenId]);
  await spawnFreshGitSession(page);
  let shownId = "";
  await expect
    .poll(async () => (shownId = (await cardIds()).find((id) => id && !known.has(id)) ?? ""), { timeout: 60_000 })
    .not.toBe("");
  const shown = page.locator(`[data-testid="session-card-desktop"][data-session-id="${shownId}"]`);
  await hidden.click();
  await expect(page).toHaveURL(new RegExp(hiddenId));
  await shown.click();
  await sendPrompt(page, "[[faux:plain-text]] go");

  const res = await page.request.post(`/api/session/${hiddenId}/prompt`, {
    data: { text: "[[faux:coalesce-multiparagraph]] go" },
  });
  expect(res.ok(), `background prompt rejected: ${res.status()}`).toBeTruthy();

  // Load-bearing guard: snapshots really were omitted while it was hidden.
  await expect.poll(() => omittingFrames, { timeout: 60_000 }).toBeGreaterThan(0);

  // Open it mid-stream: streamed text is there, and the turn settles whole.
  await hidden.click();
  await expect(page.getByText(PARAGRAPH_MARKERS[0]).first()).toBeVisible({ timeout: 5_000 });
  await expectWholeTranscript(page);

  await page.reload();
  await expectWholeTranscript(page);
});
