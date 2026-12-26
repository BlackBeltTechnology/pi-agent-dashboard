/**
 * L3 — embed mode and prefix deep links for `/session/:id` URLs.
 *
 * Covers test-plan #F10, #F11, #F12, #F13, #F17, #F20 of change
 * `add-session-ui-deep-links-for-agents` (specs url-routing, app-decomposition).
 *
 * Why L3: "the sidebar is gone" and "the URL converges without a history
 * entry" are statements about the rendered shell and the real History API;
 * jsdom cannot lay out the two shells (`useMobile()` is viewport-driven).
 *
 * Exemplar: `mobile-viewport-bound.spec.ts` (viewport-driven shell checks).
 * Port comes from the running harness; one live session is reused/spawned.
 */
import { expect, type Page, test } from "./fixtures.js";
import { byTestId, ensureGitSession, gotoDashboard } from "./helpers/index.js";

const DESKTOP = { width: 1024, height: 768 } as const;
const NARROW = { width: 400, height: 800 } as const;

async function liveSessionId(page: Page): Promise<string> {
  const card = await ensureGitSession(page);
  const id = await card.getAttribute("data-session-id");
  expect(id).toBeTruthy();
  return id as string;
}

/** No session-list chrome at all: list, resize handle, hamburger, cards. */
async function expectNoSidebar(page: Page): Promise<void> {
  await expect(page.getByTestId("session-list-scroll")).toHaveCount(0);
  await expect(page.getByTestId("drag-handle")).toHaveCount(0);
  await expect(page.getByTestId("hamburger-button")).toHaveCount(0);
  await expect(page.getByTestId("session-card-desktop")).toHaveCount(0);
}

/** One control on screen, next to the visible exit; its panel opens inside the window. */
async function expectControlBesideExit(page: Page): Promise<void> {
  const control = page.locator('[data-testid="question-pill"]:visible');
  await expect(control).toHaveCount(1);
  const pill = (await control.boundingBox())!;
  // On a phone the embed home stays mounted behind the session: take the exit of the control's own row.
  const exit = (await control.locator("xpath=..").getByTestId("embed-exit").boundingBox())!;
  expect(Math.abs(pill.y + pill.height / 2 - (exit.y + exit.height / 2)), "same row").toBeLessThanOrEqual(3);
  expect(exit.x - (pill.x + pill.width), "left of the exit").toBeGreaterThanOrEqual(0);
  expect(exit.x - (pill.x + pill.width), "next to the exit").toBeLessThanOrEqual(16);
  await control.click();
  const panel = page.getByTestId("question-panel");
  await expect(panel).toBeVisible();
  const box = (await panel.boundingBox())!;
  const { width, height } = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
}

test.describe("session deep link: embed mode (L3)", () => {
  test("F10: ?embed=1 shows the chat with no sidebar; overlay routes still work", async ({ page }) => {
    const id = await liveSessionId(page);
    await page.setViewportSize(DESKTOP);
    await page.goto(`/session/${id}?embed=1`);
    await expect(page.getByPlaceholder(/message/i).first()).toBeVisible({ timeout: 30_000 });
    await expectNoSidebar(page);

    await page.goto("/settings");
    await expect(page.getByTestId("settings-header").first()).toBeVisible({ timeout: 30_000 });
    await expectNoSidebar(page);
  });

  test("F11: embed persists across in-app navigation to a query-less URL", async ({ page }) => {
    const id = await liveSessionId(page);
    await page.setViewportSize(DESKTOP);
    await page.goto(`/session/${id}?embed=1`);
    await expect(page.getByPlaceholder(/message/i).first()).toBeVisible({ timeout: 30_000 });

    // In-app (History API) navigation, exactly what wouter's navigate() does.
    await page.evaluate((sid) => window.history.pushState({}, "", `/session/${sid}/diff`), id);
    await expect(page).toHaveURL(new RegExp(`/session/${id}/diff$`));
    await expectNoSidebar(page);
    expect(await page.evaluate(() => window.sessionStorage.getItem("pi-dash-embed"))).toBe("1");
  });

  test("F12: a narrow embed shows the session, and back lands on the embed home (no list)", async ({ page }) => {
    const id = await liveSessionId(page);
    await page.setViewportSize(NARROW);
    await page.goto(`/session/${id}?embed=1`);
    await expect(page.getByTestId("mobile-header-row")).toBeVisible({ timeout: 30_000 });

    await page.getByTestId("back-button").click();
    await expect(page).toHaveURL(/\/(\?.*)?$/);
    await expect(page.getByTestId("embed-home")).toBeVisible();
    await expect(page.getByTestId("session-card-desktop")).toHaveCount(0);
    await expect(page.getByTestId("session-card-mobile")).toHaveCount(0);
  });

  test("F13: a unique prefix converges to the canonical URL without a history entry", async ({ page }) => {
    const id = await liveSessionId(page);
    await page.setViewportSize(DESKTOP);
    await gotoDashboard(page);
    // UUIDv7 ids created within ~65 s share their first 8 characters, and the
    // harness shares one container across specs — so use the SHORTEST prefix
    // (>= 8) that is unique among all listed sessions, exactly what the rule resolves.
    const listed = (await (await page.request.get("/api/sessions")).json()) as { data: Array<{ id: string }> };
    const others = listed.data.map((r) => r.id.toLowerCase()).filter((x) => x !== id.toLowerCase());
    let len = 8;
    while (len < id.length && others.some((o) => o.startsWith(id.slice(0, len).toLowerCase()))) len++;
    const prefix = id.slice(0, len);
    expect(prefix.length).toBeGreaterThanOrEqual(8);

    await page.goto(`/session/${prefix}/diff?embed=1`);
    await expect.poll(() => page.url(), { timeout: 30_000 }).toMatch(new RegExp(`/session/${id}/diff\\?embed=1$`));

    await page.goBack();
    // Back leaves the short URL's predecessor, never the prefix form.
    expect(page.url()).not.toContain(`/session/${prefix}/`);
  });

  test("F17: embed-exit replaces to ?embed=0, shows the sidebar, adds no history entry", async ({ page }) => {
    const id = await liveSessionId(page);
    await page.setViewportSize(DESKTOP);
    await page.goto(`/session/${id}?embed=1`);
    await expect(page.getByTestId("embed-exit")).toBeVisible({ timeout: 30_000 });
    const before = await page.evaluate(() => window.history.length);

    await page.getByTestId("embed-exit").click();
    await expect(page).toHaveURL(/embed=0$/);
    await expect(byTestId(page, "headerAppBar")).toBeVisible();
    await expect(page.getByTestId("session-list-scroll")).toBeVisible({ timeout: 30_000 });
    expect(await page.evaluate(() => window.history.length)).toBe(before);
  });

  test("F20: an independent tab never inherits embed mode", async ({ page, browser }) => {
    const id = await liveSessionId(page);
    await page.setViewportSize(DESKTOP);
    await page.goto(`/session/${id}?embed=1`);
    await expect(page.getByPlaceholder(/message/i).first()).toBeVisible({ timeout: 30_000 });

    const ctxB = await browser.newContext({ viewport: DESKTOP });
    const b = await ctxB.newPage();
    try {
      await gotoDashboard(b);
      await b.goto(`/session/${id}`);
      await expect(b.getByTestId("session-list-scroll")).toBeVisible({ timeout: 30_000 });
      await expectNoSidebar(page);
    } finally {
      await ctxB.close();
    }
  });

  // See change: centralize-notification-center (test-plan #F9).
  for (const size of [{ width: 1280, height: 800 }, { width: 375, height: 760 }]) {
    test(`notification center beside the exit at ${size.width}px; the composer is free once it closes`, async ({ page }) => {
      const id = await liveSessionId(page);
      await page.setViewportSize(size);
      await page.goto(`/session/${id}?embed=1`);
      const composer = page.getByTestId("composer-card");
      await expect(composer).toBeVisible({ timeout: 30_000 });
      await expectControlBesideExit(page);
      await page.keyboard.press("Escape");
      await expect(page.getByTestId("question-panel")).toHaveCount(0);
      await composer.getByRole("button", { name: /attach/i }).first().click({ trial: true });
    });

    test(`notification center on the embed home at ${size.width}px`, async ({ page }) => {
      await page.setViewportSize(size);
      await page.goto("/?embed=1");
      await expect(page.getByTestId("embed-home")).toBeVisible({ timeout: 30_000 });
      await expectControlBesideExit(page);
    });
  }
});
