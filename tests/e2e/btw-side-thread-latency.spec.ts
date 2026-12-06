import { FIRST_TOKEN_LATENCY_DEFAULT_MS, firstTokenLatencyMs } from "../../qa/fixtures/faux-scenarios.js";
import { expect, type Page, test } from "./fixtures.js";
import {
  askFromMain,
  askInLane,
  btwTurns,
  expectExchangesDone,
  HOLD,
  selectFreshSession,
  startMainStream,
  stopButton,
} from "./helpers/btw-side-thread.js";

/**
 * Side-thread latency budget (test-plan #P1, change: add-btw-side-thread).
 *
 * While a long main turn streams, 20 sequential side-thread questions run
 * against the `first-token-latency` faux scenario, which holds every reply a
 * fixed L ms before its first delta. The metric per question is
 * (send → first side-thread delta painted in the browser lane) − L, measured
 * with in-page timestamps (one clock, no CDP round-trips): a capture-phase
 * `keydown(Enter)` listener stamps the send, a MutationObserver stamps the
 * first non-empty in-flight answer (or a finished answer, if the whole turn
 * landed inside one frame batch). p95 over 20 must stay under 5000 ms.
 *
 * L comes from `firstTokenLatencyMs()` (FAUX_FIRST_TOKEN_MS in the runner env,
 * else the 1000 ms default the container uses); a raw delay below L means the
 * runner and the container disagree about L, which fails the spec instead of
 * silently subtracting the wrong number.
 *
 * The main turn is the 22 s `steer-hold-stream` (`slow-stream` lasts ~2 s, far
 * shorter than 20 questions). A fresh main turn replaces it whenever less than
 * ~8 s of it would remain, so every question starts with the main run live.
 */

const QUESTIONS = 20;
/** Upper bound on questions asked to collect QUESTIONS live samples. */
const MAX_ATTEMPTS = 30;
const BUDGET_MS = 5_000;
/** Replace the main stream once it has run this long (the stream lasts ~22 s). */
const MAIN_MAX_AGE_MS = 12_000;
const QUESTION = "[[faux:first-token-latency]]";

interface Probe {
  sentAt: number | null;
  firstAt: number | null;
  baseline: number;
  mainStreamingAtFirst: boolean | null;
}

/** Install the in-page probe once; `armProbe` resets it per question. */
async function installProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __btwProbe: Probe };
    const probe: Probe = { sentAt: null, firstAt: null, baseline: 0, mainStreamingAtFirst: null };
    w.__btwProbe = probe;
    document.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Enter" || e.shiftKey || probe.sentAt !== null) return;
        if ((e.target as HTMLElement | null)?.tagName !== "TEXTAREA") return;
        probe.sentAt = performance.now();
        probe.baseline = document.querySelectorAll('[data-testid="btw-turn"]').length;
      },
      true,
    );
    const check = () => {
      if (probe.sentAt === null || probe.firstAt !== null) return;
      const inflightAnswer = document.querySelector('[data-testid="btw-inflight"]')?.children[1]?.textContent ?? "";
      const turns = document.querySelectorAll('[data-testid="btw-turn"]');
      const lastAnswer = turns.length > probe.baseline ? (turns[turns.length - 1].children[1]?.textContent ?? "") : "";
      if (inflightAnswer.length === 0 && lastAnswer.length === 0) return;
      probe.firstAt = performance.now();
      probe.mainStreamingAtFirst = document.querySelector('[data-testid="stop-button"]') !== null;
    };
    new MutationObserver(check).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
}

const armProbe = (page: Page) =>
  page.evaluate(() => {
    const probe = (window as unknown as { __btwProbe: Probe }).__btwProbe;
    probe.sentAt = null;
    probe.firstAt = null;
    probe.mainStreamingAtFirst = null;
  });

const readProbe = (page: Page) => page.evaluate(() => (window as unknown as { __btwProbe: Probe }).__btwProbe);

test.describe("side thread latency budget (L3)", () => {
  test("P1: p95 first side-thread delta over 20 questions, minus L, stays under 5000 ms while main streams", async ({
    page,
  }, testInfo) => {
    test.setTimeout(900_000);
    const latencyMs = firstTokenLatencyMs();
    await selectFreshSession(page);
    await installProbe(page);

    let mainStartedAt = 0;
    const ensureMainStreaming = async () => {
      const live = (await stopButton(page).count()) > 0;
      if (live && Date.now() - mainStartedAt < MAIN_MAX_AGE_MS) return;
      if (live) {
        await stopButton(page).click();
        await expect(stopButton(page)).toHaveCount(0, { timeout: 30_000 });
      }
      await startMainStream(page, HOLD);
      mainStartedAt = Date.now();
    };

    const raw: number[] = [];
    const overheads: number[] = [];
    // A sample counts only when the main run was live at its first delta. A main turn can
    // end between `ensureMainStreaming` and the first delta (restart race), so such a
    // sample is re-asked, bounded by MAX_ATTEMPTS; the budget is still p95 over 20 live samples.
    let notLive = 0;
    for (let i = 0; raw.length < QUESTIONS && i < MAX_ATTEMPTS; i++) {
      await ensureMainStreaming();
      await armProbe(page);
      const question = `${QUESTION} p1-q${i}`;
      if (i === 0) await askFromMain(page, question);
      else await askInLane(page, question);

      await expect
        .poll(async () => (await readProbe(page)).firstAt, { timeout: 60_000, intervals: [50, 100, 250] })
        .not.toBeNull();
      const probe = await readProbe(page);
      const delay = (probe.firstAt as number) - (probe.sentAt as number);
      if (probe.mainStreamingAtFirst) {
        raw.push(delay);
        overheads.push(delay - latencyMs);
      } else {
        notLive++;
      }

      // Settle before the next question: its answer is done and the lane composer is free again.
      await expectExchangesDone(page, i + 1, 60_000);
      await expect(btwTurns(page).last()).toContainText("first-token-latency answer");
    }
    const streamingAtFirst = raw.length;

    const sorted = [...overheads].sort((a, b) => a - b);
    const p95 = sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)];
    testInfo.annotations.push({
      type: "perf",
      description: `btw first-delta p95=${Math.round(p95)}ms max=${Math.round(sorted[sorted.length - 1])}ms over ${QUESTIONS} questions (L=${latencyMs}ms, budget ${BUDGET_MS}ms, live samples ${streamingAtFirst}/${QUESTIONS}, re-asked ${notLive})`,
    });

    // The subtracted L must be the one the container really applies.
    expect(Math.min(...raw), `raw delay below L=${latencyMs}ms (default ${FIRST_TOKEN_LATENCY_DEFAULT_MS}): runner/container FAUX_FIRST_TOKEN_MS mismatch`).toBeGreaterThanOrEqual(latencyMs * 0.9);
    // The budget only means something if the main run was live while the side thread answered.
    expect(streamingAtFirst, "main turn live at the first side-thread delta").toBe(QUESTIONS);
    expect(p95).toBeLessThan(BUDGET_MS);
  });
});
