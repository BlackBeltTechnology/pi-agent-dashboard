/**
 * L3 — the notification center in a real browser.
 *
 * Covers test-plan #F1, #F2, #F3, #F5, #F7, #F8, #F9, #F11 of change `centralize-notification-center`
 * (#F4 and #F10 are in `sidebar-header-fit.spec.ts`, #F6 in `sudo-credential.spec.ts`).
 *
 * Why L3: which mounts exist depends on the layout (`useMobile()` is viewport-driven), and "one control on
 * screen", "inside the window" and "the corners are free" are statements about laid-out pixels.
 *
 * Server → client frames are injected into the page's own shell socket, so no spec needs a real failure.
 * Exemplar: `review-rows.spec.ts`.
 */
import { expect, type Page, test } from "./fixtures.js";
import { type FrameInjector, gotoDashboard, installFrameInjector, spawnFreshGitSession, stubActiveInits } from "./helpers/index.js";

const DESKTOP = { width: 1280, height: 800 } as const;
const PHONE = { width: 375, height: 760 } as const;
const COLLAPSED_KEY = "dashboard:sidebar-collapsed";

const pill = (page: Page) => page.locator('[data-testid="question-pill"]:visible');
const panel = (page: Page) => page.getByTestId("question-panel");
const banner = (page: Page, text: string) => page.getByTestId("notification-stack").getByText(text);

const cardOf = (page: Page, id: string) => page.locator(`[data-session-id="${id}"]`).first();

/**
 * Spawn a session and read its id from the address the app opens for it. Waiting for that also means
 * no late auto-navigation can follow. `known` = ids spawned earlier in the same test.
 */
async function spawnId(page: Page, ...known: string[]): Promise<string> {
  await spawnFreshGitSession(page);
  let id = "";
  await expect
    .poll(() => (id = /\/session\/([\w-]+)/.exec(page.url())?.[1] ?? ""), { timeout: 60_000 })
    .not.toBe("");
  expect(known).not.toContain(id);
  return id;
}

const question = (n: number, sessionId: string) => ({
  id: `e2e-q${n}`,
  sessionId,
  sessionLabel: `Session ${n}`,
  preview: "Proceed?",
  type: "confirm",
  askedAt: Date.now() - n * 1000,
  briefStatus: "none",
});
/** Shows `rows` as the open questions. Repeated until it holds: the server's own first frame may still come. */
async function ask(page: Page, frames: FrameInjector, ...rows: ReturnType<typeof question>[]): Promise<void> {
  const name = new RegExp(`\\b${rows.length} open question`);
  await expect(async () => {
    frames.send({ type: "questions_update", questions: rows });
    await expect(pill(page)).toHaveAttribute("aria-label", name, { timeout: 500 });
    await page.waitForTimeout(300);
    await expect(pill(page)).toHaveAttribute("aria-label", name, { timeout: 100 });
  }).toPass({ timeout: 20_000 });
}
/** An error toast of the app itself (`App`'s own toast list). */
const appToast = (frames: FrameInjector, text: string) => frames.send({ type: "archive_session_error", sessionId: "none", error: text });

async function expectInsideWindow(page: Page): Promise<void> {
  const box = (await panel(page).boundingBox())!;
  const size = page.viewportSize()!;
  expect(box.x, "left").toBeGreaterThanOrEqual(0);
  expect(box.y, "top").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "right").toBeLessThanOrEqual(size.width);
  expect(box.y + box.height, "bottom").toBeLessThanOrEqual(size.height);
}

test.describe("app banners in both layouts", () => {
  test("#F1 an app toast shows on desktop", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const frames = await installFrameInjector(page);
    await gotoDashboard(page);
    appToast(frames, "e2e: the app says no");
    await expect(banner(page, "e2e: the app says no")).toBeVisible({ timeout: 2_500 });
  });

  test("#F2 a sticky spawn error survives a layout change as exactly one banner and one record", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    const frames = await installFrameInjector(page);
    await gotoDashboard(page);
    frames.send({ type: "spawn_error", cwd: "/nowhere/off-screen", strategy: "headless", message: "e2e: no such folder" });
    const error = banner(page, "e2e: no such folder");
    await expect(error).toHaveCount(1);
    for (const size of [PHONE, DESKTOP]) {
      await page.setViewportSize(size);
      await expect(page.getByTestId("mobile-shell")).toHaveCount(size === PHONE ? 1 : 0);
      await expect(error).toHaveCount(1);
      await expect(error).toBeVisible();
    }
    await pill(page).click();
    await expect(page.getByTestId("recent-text").filter({ hasText: "e2e: no such folder" })).toHaveCount(1);
  });

  test("#F3 a sticky plugin toast stays one banner when another session opens", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(DESKTOP);
    const frames = await installFrameInjector(page);
    const idB = await spawnId(page);
    const idA = await spawnId(page, idB);
    frames.send({
      type: "ext_ui_decorator",
      sessionId: idA,
      descriptor: { kind: "toast", namespace: "e2e", id: "build", payload: { level: "info", message: "e2e: build finished", durationMs: 0 } },
    });
    const toast = banner(page, "e2e: build finished");
    await expect(toast).toHaveCount(1);
    await cardOf(page, idB).click();
    await expect(page).toHaveURL(new RegExp(idB));
    await expect(toast).toHaveCount(1);
    await expect(toast).toBeVisible();
  });
});

test.describe("the control", () => {
  test("#F5 at rest on a phone: at least 44 x 44 px, named Notifications", async ({ page }) => {
    await page.setViewportSize(PHONE);
    await stubActiveInits(page, []);
    await gotoDashboard(page);
    const control = pill(page);
    await expect(control).toHaveCount(1);
    const box = (await control.boundingBox())!;
    expect(Math.round(box.width)).toBeGreaterThanOrEqual(44);
    expect(Math.round(box.height)).toBeGreaterThanOrEqual(44);
    // Sessions other specs left unread may be listed; the name always starts the same.
    await expect(control).toHaveAttribute("aria-label", /^Notifications/);
  });

  test("#F7 a question opened from the rail stays open when the sidebar expands", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(DESKTOP);
    const frames = await installFrameInjector(page);
    const idA = await spawnId(page);
    const idB = await spawnId(page, idA);
    await ask(page, frames, question(1, idA), question(2, idB));

    // A is revealed through the list first: that request must not come back later.
    await pill(page).click();
    await page.getByTestId("question-row-e2e-q1").click();
    await expect(page).toHaveURL(new RegExp(idA));

    await page.getByTestId("sidebar-collapse").click();
    await expect(pill(page)).toHaveCount(1);
    await expect(pill(page)).toHaveAttribute("data-placement", "rail");
    await pill(page).click();
    await page.getByTestId("question-row-e2e-q2").click();
    await expect(page).toHaveURL(new RegExp(idB));

    await page.getByTestId("sidebar-expand").click();
    await expect(page.getByTestId("header-app-bar")).toBeVisible();
    await expect(pill(page)).toHaveCount(1);
    await page.waitForTimeout(1_000); // a late reveal would select A here
    await expect(page).toHaveURL(new RegExp(idB));
  });

  // 600 px is the lowest desktop height: below it the phone layout has no rail (`useMobile`).
  test("#F8 on the rail of an 800 x 600 window the panel fits and the Sessions tab stays centred", async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await page.addInitScript(([k]) => localStorage.setItem(k, "true"), [COLLAPSED_KEY]);
    const frames = await installFrameInjector(page);
    await page.goto("/");
    await expect(pill(page)).toBeVisible({ timeout: 30_000 });
    await ask(page, frames, ...Array.from({ length: 8 }, (_, i) => question(i + 1, `s${i}`)));
    await pill(page).click();
    await expect(panel(page)).toBeVisible();
    expect((await panel(page).boundingBox())!.width).toBeGreaterThanOrEqual(320);
    await page.getByTestId("question-more").click();
    await expectInsideWindow(page);
    await page.keyboard.press("Escape");

    const tab = page.getByTestId("sidebar-expand");
    const box = (await tab.boundingBox())!;
    expect(Math.abs(box.y + box.height / 2 - 300), "tab centre").toBeLessThanOrEqual(1);
    expect(box.height).toBe(600);
    await tab.click();
    await expect(page.getByTestId("header-app-bar")).toBeVisible();
  });
});

test.describe("all sections", () => {
  test("#F11 five sections in order, and free corners", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize(DESKTOP);
    await stubActiveInits(page, [{ cwd: "/fixtures/sample-git", phase: "running", startedAt: Date.now(), lastLine: "installing" }]);
    const frames = await installFrameInjector(page);
    const idB = await spawnId(page);
    await spawnId(page, idB); // B is no longer the open session
    await ask(page, frames, question(1, "elsewhere"));
    frames.send({ type: "session_updated", sessionId: idB, updates: { status: "idle", unread: true, unreadReason: "turn_end", unreadAt: Date.now() } });
    frames.send({ type: "sudo_credential_cache", sessionId: idB, expiresAt: Date.now() + 600_000 });
    appToast(frames, "e2e: recorded");

    await expect(page.getByTestId("bell-setup")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("bell-key")).toBeVisible();
    // Nothing fixed lies over either lower corner.
    const covered = await page.evaluate(() =>
      [24, window.innerWidth - 24].flatMap((x) =>
        document.elementsFromPoint(x, window.innerHeight - 24).filter((el) => {
          for (let n: Element | null = el; n; n = n.parentElement) if (getComputedStyle(n).position === "fixed") return true;
          return false;
        }).map((el) => el.outerHTML.slice(0, 120)),
      ),
    );
    expect(covered).toEqual([]);

    await pill(page).click();
    const headings = panel(page).getByRole("heading");
    await expect(headings).toHaveCount(5);
    await expect(headings).toHaveText([/^Needs you/, /^To review/, /^In progress/, /^Active access/, /^Recent/]);
  });
});
