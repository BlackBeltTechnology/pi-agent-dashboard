import { expect, type Locator, type Page, test } from "./fixtures.js";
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

/**
 * Spawn a session the server did not list before. `spawnFreshGitSession` alone
 * can return an older card that the reloaded page lists late, and an older
 * session may already hold this scenario's text.
 */
async function spawnUnseenSession(page: Page): Promise<{ id: string; card: Locator }> {
  const res = await page.request.get("/api/sessions");
  const known = new Set(((await res.json()) as { data: Array<{ id: string }> }).data.map((s) => s.id));
  await spawnFreshGitSession(page);
  const cards = page.getByTestId("session-card-desktop");
  let id = "";
  await expect
    .poll(
      async () => {
        const ids = await cards.evaluateAll((els) => els.map((el) => el.getAttribute("data-session-id") ?? ""));
        id = ids.find((candidate) => candidate && !known.has(candidate)) ?? "";
        return id;
      },
      { timeout: 60_000 },
    )
    .not.toBe("");
  return { id, card: page.locator(`[data-testid="session-card-desktop"][data-session-id="${id}"]`) };
}

async function expectWholeTranscript(page: Page): Promise<void> {
  // Scoped to the transcript: cards of other sessions can show the same text.
  const transcript = page.getByTestId("chat-scroll-container");
  await expect(transcript.getByText(STREAM_TAIL).first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator(".chat-stream-live")).toHaveCount(0);
  const text = await transcript.innerText();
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

  const hidden = await spawnUnseenSession(page);
  hiddenId = hidden.id;
  // Spawning reloads the page, so open the hidden session only afterwards: this
  // page must be subscribed to it, and then navigate away without a reload.
  const shown = await spawnUnseenSession(page);
  await hidden.card.click();
  await expect(page).toHaveURL(new RegExp(hiddenId));
  await shown.card.click();
  await sendPrompt(page, "[[faux:plain-text]] go");

  const res = await page.request.post(`/api/session/${hiddenId}/prompt`, {
    data: { text: "[[faux:coalesce-multiparagraph]] go" },
  });
  expect(res.ok(), `background prompt rejected: ${res.status()}`).toBeTruthy();

  // Load-bearing guard: snapshots really were omitted while it was hidden.
  await expect.poll(() => omittingFrames, { timeout: 60_000 }).toBeGreaterThan(0);

  // Open it mid-stream: streamed text is there, and the turn settles whole.
  await hidden.card.click();
  await expect(page.getByTestId("chat-scroll-container").getByText(PARAGRAPH_MARKERS[0]).first()).toBeVisible({
    timeout: 15_000,
  });
  await expectWholeTranscript(page);

  await page.reload();
  await expectWholeTranscript(page);
});
