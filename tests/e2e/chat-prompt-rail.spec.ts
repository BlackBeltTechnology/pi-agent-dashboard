import type { Browser } from "@playwright/test";
import { expect, type Locator, type Page, test } from "./fixtures.js";
import { buttonBoxes, contrastRatio, resolveColor, setThemeMode } from "./helpers/computed-contrast.js";
import { gotoDashboard, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";
import {
  climbToDivider,
  divider,
  loadEarlier,
  type MemoryLimits,
  scroller,
  settledScrollTop,
  teardownWindowedSession,
  WINDOW,
  watchBackfillFrames,
  writeLimits,
} from "./helpers/windowed-session.js";

/**
 * Prompt rail in a real browser: where a jump lands, that it stays put while
 * content moves, and what the rail does around missing history. jsdom has no
 * layout, so only this layer can show the pixels.
 *
 * See change: add-chat-prompt-rail (test-plan F4, F6, F7, F10-F18, X1).
 */

const SHORT = "[[faux:plain-text]]";

const rail = (page: Page) => page.getByTestId("prompt-rail");
const track = (page: Page) => page.getByTestId("prompt-rail-track");
const options = (page: Page) => rail(page).getByRole("option");
const current = (page: Page) => rail(page).locator('[role="option"][aria-selected="true"]');
const bubble = (page: Page, name: string): Locator => page.locator("[data-prompt-bubble]", { hasText: name });
const option = (page: Page, name: string): Locator => rail(page).locator(`[role="option"][aria-label*="${name}"]`);

/** Choose an entry the way assistive tech does: marks are far below a clickable size for a precise pointer. */
const choose = (page: Page, name: string) => option(page, name).dispatchEvent("click");

/** Distance of a prompt from the top of the transcript viewport; null while unmounted. */
async function topOf(page: Page, name: string): Promise<number | null> {
  const box = await bubble(page, name).boundingBox({ timeout: 500 }).catch(() => null);
  const view = await scroller(page).boundingBox();
  return box && view ? box.y - view.y : null;
}
async function expectAtTop(page: Page, name: string): Promise<void> {
  await expect.poll(() => topOf(page, name), { timeout: 15_000 }).toBeLessThanOrEqual(24);
  expect(await topOf(page, name)).toBeGreaterThanOrEqual(0);
}

async function buildSession(browser: Browser, prompts: string[]): Promise<string> {
  const page = await (await browser.newContext()).newPage();
  let id = "";
  try {
    const card = await spawnFreshGitSession(page);
    id = (await card.getAttribute("data-session-id")) ?? "";
    expect(id).toBeTruthy();
    await card.click();
    for (const text of prompts) {
      const name = text.split(" ").pop() ?? "";
      await sendPrompt(page, text);
      // `data-turn` arrives with the turn's usage.
      await expect(page.locator("[data-prompt-bubble][data-turn]", { hasText: name })).toHaveCount(1, { timeout: 240_000 });
      if (text.includes("long-transcript")) await expect(page.getByText(/long-transcript complete/).first()).toBeVisible({ timeout: 240_000 });
      await page.waitForTimeout(text.includes("tool-write") || text.includes("long-transcript") ? 3_000 : 300);
    }
    return id;
  } catch (err) {
    // The caller never learns the id, so nothing else would end this session.
    if (id) await page.request.post(`/api/session/${id}/shutdown`, { timeout: 20_000 }).catch(() => undefined);
    throw err;
  } finally {
    await page.context().close();
  }
}
async function open(page: Page, id: string): Promise<void> {
  await gotoDashboard(page);
  await page.locator(`[data-session-id="${id}"]`).first().click();
  await expect(track(page)).toBeVisible({ timeout: 60_000 });
  await settledScrollTop(page);
}

test.describe("prompt rail", () => {
  test.setTimeout(180_000);
  let id = "";
  const step = (n: number) => `step-${String(n).padStart(2, "0")}`;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(1_500_000);
    // Step 2 edits a file, so its change summary renders above the bubble of step 3.
    id = await buildSession(browser, Array.from({ length: 12 }, (_, i) => {
      const kind = i === 1 ? "[[faux:tool-write-pair]]" : SHORT;
      return `${kind} ${step(i + 1)}`;
    }));
  });
  test.afterAll(async ({ request }) => {
    if (id) await request.post(`/api/session/${id}/shutdown`, { timeout: 20_000 }).catch(() => undefined);
  });

  test("F6: jumps to a prompt that is not mounted, past the change summary above it", async ({ page }) => {
    await open(page, id);
    await expect(options(page)).toHaveCount(12);
    await expect(bubble(page, step(3))).toHaveCount(0);
    await choose(page, step(3));
    await expectAtTop(page, step(3));
    // Not vacuous: the row really does start with the summary.
    const lead = await bubble(page, step(3)).evaluate((el) => el.getBoundingClientRect().top - (el.closest("[data-index]")?.getBoundingClientRect().top ?? 0));
    expect(lead).toBeGreaterThan(24);
    await expect(current(page)).toHaveAttribute("aria-label", new RegExp(step(3)));
  });

  test("F4: the preview stays open while the pointer is on it", async ({ page }) => {
    await open(page, id);
    const box = await track(page).boundingBox();
    if (!box) throw new Error("no track");
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const preview = page.getByTestId("prompt-rail-preview");
    await expect(preview).toBeVisible();
    const card = await preview.boundingBox();
    if (!card) throw new Error("no preview");
    const text = await preview.innerText();
    await page.mouse.move(card.x + 40, card.y + card.height / 2, { steps: 5 });
    await page.waitForTimeout(500);
    expect(await preview.innerText()).toBe(text);
    await page.mouse.move(card.x + card.width + 200, card.y);
    await expect(preview).toHaveCount(0);
  });

  test("F14: a chosen prompt is released by scroll-to-bottom and by the scrollbar", async ({ page }) => {
    await open(page, id);
    await choose(page, step(2));
    await expect(current(page)).toHaveAttribute("aria-label", new RegExp(step(2)));
    await page.getByTestId("scroll-to-bottom").click();
    await expect(current(page)).toHaveAttribute("aria-label", new RegExp(step(12)));

    // Step 11 cannot reach the top, so only the choice makes it current.
    await choose(page, step(11));
    await expect(current(page)).toHaveAttribute("aria-label", new RegExp(step(11)));
    // A scrollbar drag is a scroll with no wheel, touch or key event.
    await page.waitForTimeout(500);
    await scroller(page).evaluate((el) => { el.scrollTop -= 40; });
    await scroller(page).evaluate((el) => { el.scrollTop = el.scrollHeight; });
    await expect(current(page)).toHaveAttribute("aria-label", new RegExp(step(12)));
  });

  test("F15: Select All and copy do not pick up the rail", async ({ page, context }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await open(page, id);
    await page.evaluate(() => document.getSelection()?.selectAllChildren(document.body));
    const copied = await page.evaluate(() => {
      const data = new DataTransfer();
      document.dispatchEvent(new ClipboardEvent("copy", { clipboardData: data, bubbles: true, cancelable: true }));
      return data.getData("text/plain");
    });
    expect(copied.split(step(1)).length - 1).toBe(1);
  });

  test("F16: the wheel over the rail scrolls the transcript", async ({ page }) => {
    await open(page, id);
    await choose(page, step(5));
    await expectAtTop(page, step(5));
    const before = (await settledScrollTop(page)) ?? 0;
    const box = await rail(page).boundingBox();
    if (!box) throw new Error("no rail");
    await page.mouse.move(box.x + box.width / 2, box.y + 4);
    await page.mouse.wheel(0, 300);
    await expect.poll(async () => Math.abs((await scroller(page).evaluate((el) => el.scrollTop)) - before - 300)).toBeLessThanOrEqual(2);
  });

  test("F17: marks do not animate under reduced motion", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await open(page, id);
    await track(page).hover();
    const durations = await page.getByTestId("prompt-rail-mark").evaluateAll((els) => els.map((el) => getComputedStyle(el)).map((s) => (s.transitionProperty === "none" ? "0s" : s.transitionDuration)));
    expect(new Set(durations)).toEqual(new Set(["0s"]));
  });

  for (const mode of ["dark", "light"] as const) {
    test(`F18: marks and buttons are perceivable (${mode})`, async ({ page }) => {
      await open(page, id);
      await setThemeMode(page, mode);
      await expect(page.getByTestId("prompt-rail-mark")).toHaveCount(12, { timeout: 30_000 });
      await expect(current(page)).toHaveCount(1);
      const bg = await resolveColor(page, "var(--bg-primary)");
      // Width and colour are transitioned: measure the marks at rest, not on the first frame.
      await page.getByTestId("prompt-rail-mark").evaluateAll(async (els) => {
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        await Promise.allSettled(els.flatMap((el) => el.getAnimations().map((a) => a.finished)));
      });
      const marks = await page.getByTestId("prompt-rail-mark").evaluateAll((els) =>
        els.map((el) => ({ colour: getComputedStyle(el).borderTopColor, width: el.getBoundingClientRect().width, current: el.hasAttribute("data-current") })));
      expect(marks).toHaveLength(12);
      for (const colour of new Set(marks.map((m) => m.colour))) {
        expect(contrastRatio(await resolveColor(page, colour), bg), colour).toBeGreaterThanOrEqual(3);
      }
      const now = marks.findIndex((m) => m.current);
      expect(marks[now].width).toBeGreaterThan(marks[now - 1].width);
      const small = (await buttonBoxes(rail(page))).filter((b) => b.w < 24 || b.h < 24);
      expect(small).toEqual([]);
    });
  }

  // Last: it adds a prompt to the shared session.
  test("F7: stepping back through short turns while a reply streams stays put", async ({ page }) => {
    await open(page, id);
    await sendPrompt(page, "[[faux:steer-hold-stream]] step-13");
    await expect(option(page, "step-13")).toHaveCount(1, { timeout: 30_000 });
    await expect(current(page)).toHaveAttribute("aria-label", /step-13/);
    const previous = page.getByTestId("prompt-rail-previous");
    await previous.click();
    await expect(current(page)).toHaveAttribute("aria-label", /step-12/);
    await previous.click();
    await expect(current(page)).toHaveAttribute("aria-label", /step-11/);
    await page.waitForTimeout(500);
    const at = await scroller(page).evaluate((el) => ({ top: el.scrollTop, height: el.scrollHeight }));
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollHeight), { timeout: 60_000 }).toBeGreaterThan(at.height + 100);
    expect(Math.abs((await scroller(page).evaluate((el) => el.scrollTop)) - at.top)).toBeLessThanOrEqual(2);
    await expect(current(page)).toHaveAttribute("aria-label", /step-11/);
    await expect(page.getByTestId("scroll-to-bottom")).toBeVisible();
  });
});

test.describe("prompt rail and missing history", () => {
  test.setTimeout(300_000);
  let sessionId = "";
  let originalLimits: MemoryLimits = {};

  test.beforeAll(async ({ browser, request }) => {
    test.setTimeout(1_500_000);
    const cfg = (await (await request.get("/api/config")).json()) as { data?: { memoryLimits?: MemoryLimits } };
    originalLimits = cfg.data?.memoryLimits ?? {};
    sessionId = await buildSession(browser, [
      `${SHORT} head-1`, `${SHORT} head-2`, "[[faux:long-transcript]] middle-1", `${SHORT} middle-2`,
      ...Array.from({ length: 6 }, (_, i) => `${SHORT} tail-${i + 1}`),
    ]);
  });
  test.afterAll(async ({ browser }) => {
    test.setTimeout(300_000);
    await teardownWindowedSession(browser, { sessionId, originalLimits });
  });
  const window = async (page: Page, replayWindowMode: "head-tail" | "tail-only") =>
    writeLimits(page, { ...originalLimits, maxReplayEvents: WINDOW, replayWindowMode });
  const breakOption = (page: Page) => option(page, "Messages not loaded");
  const names = (page: Page) => options(page).evaluateAll((els) => els.map((el) => (el.getAttribute("aria-label") ?? "").split(" ").pop()));

  test("F12: the break sits between the loaded prompts and leads to the load control", async ({ page }) => {
    await window(page, "head-tail");
    const frames = watchBackfillFrames(page);
    await open(page, sessionId);
    const order = await names(page);
    expect(order[0]).toBe("head-1");
    expect(order.indexOf("loaded")).toBeGreaterThan(0);
    expect(order.indexOf("loaded")).toBeLessThan(order.indexOf("tail-6"));
    await breakOption(page).dispatchEvent("click");
    await expect(loadEarlier(page)).toBeInViewport({ timeout: 15_000 });
    await page.waitForTimeout(1_000);
    expect(frames.sent).toHaveLength(0);
  });

  test("X1: after a failed load the break leads to a retry that works", async ({ page }) => {
    let refuse = true;
    let delivered = 0;
    await page.routeWebSocket(/.*/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((raw) => {
        const msg = typeof raw === "string" ? (JSON.parse(raw) as Record<string, unknown>) : null;
        if (refuse && msg?.type === "history_backfill") {
          refuse = false;
          ws.send(JSON.stringify({ ...msg, type: "history_backfill_result", events: [], servedFrom: 0, servedTo: 0, remainingGapCount: 0, error: "in_flight" }));
        } else server.send(raw);
      });
      server.onMessage((raw) => {
        const msg = typeof raw === "string" ? (JSON.parse(raw) as { type?: string; events?: unknown[] }) : null;
        if (msg?.type === "history_backfill_result") delivered += msg.events?.length ?? 0;
        ws.send(raw);
      });
    });
    await window(page, "head-tail");
    await open(page, sessionId);
    await breakOption(page).dispatchEvent("click");
    await loadEarlier(page).click();
    const retry = page.getByTestId("history-gap-retry");
    await expect(retry).toBeVisible({ timeout: 15_000 });
    await choose(page, "tail-6");
    await expect(retry).not.toBeInViewport();
    await breakOption(page).dispatchEvent("click");
    await expect(retry).toBeInViewport({ timeout: 15_000 });
    await retry.click();
    await expect.poll(() => delivered, { timeout: 30_000 }).toBeGreaterThan(0);
    await expect(retry).toHaveCount(0);
    await expect(page.getByTestId("history-gap-loading")).toHaveCount(0);
  });

  test("F13: loaded prompts join next to the break, which goes away when nothing is left", async ({ page }) => {
    await window(page, "head-tail");
    await open(page, sessionId);
    for (let i = 0; i < 6 && (await breakOption(page).count()) > 0; i++) {
      await breakOption(page).dispatchEvent("click");
      if (!(await loadEarlier(page).isVisible().catch(() => false))) await page.waitForTimeout(1_000);
      await loadEarlier(page).click({ timeout: 15_000 }).catch(() => undefined);
      await page.waitForTimeout(2_000);
      const order = (await names(page)).filter((n) => n !== "loaded");
      const all = ["head-1", "head-2", "middle-1", "middle-2", ...Array.from({ length: 6 }, (_, n) => `tail-${n + 1}`)];
      expect(order).toEqual(all.filter((n) => order.includes(n)));
    }
    await expect(breakOption(page)).toHaveCount(0);
    await expect(options(page)).toHaveCount(10);
  });

  test("F11: jumping to the first loaded prompt of an end-only window loads nothing", async ({ page }) => {
    await window(page, "tail-only");
    const frames = watchBackfillFrames(page);
    await open(page, sessionId);
    expect((await names(page))[0]).toBe("loaded");
    const first = (await names(page))[1] ?? "";
    await choose(page, first);
    await page.waitForTimeout(2_000);
    await expect(bubble(page, first)).toBeInViewport();
    expect(frames.sent).toHaveLength(0);
  });

  test("F10: a prompt chosen while older messages load keeps its place when they arrive", async ({ page }) => {
    // Hold the answer until the user has jumped.
    let release: (() => void) | undefined;
    await page.routeWebSocket(/.*/, (ws) => {
      const server = ws.connectToServer();
      ws.onMessage((raw) => server.send(raw));
      server.onMessage((raw) => {
        if (typeof raw === "string" && raw.includes('"history_backfill_result"')) release = () => ws.send(raw);
        else ws.send(raw);
      });
    });
    await window(page, "tail-only");
    await open(page, sessionId);
    await climbToDivider(page);
    await expect(divider(page)).toBeVisible();
    await expect.poll(() => release !== undefined, { timeout: 30_000 }).toBe(true);
    await choose(page, "tail-4");
    await expect(current(page)).toHaveAttribute("aria-label", /tail-4/);
    await settledScrollTop(page);
    const before = await topOf(page, "tail-4");
    const height = await scroller(page).evaluate((el) => el.scrollHeight);
    release?.();
    await expect.poll(() => scroller(page).evaluate((el) => el.scrollHeight), { timeout: 15_000 }).toBeGreaterThan(height + 500);
    await page.waitForTimeout(1_000);
    expect(Math.abs(((await topOf(page, "tail-4")) ?? 9_999) - (before ?? 0))).toBeLessThanOrEqual(2);
  });
});
