/**
 * Browser E2E — the Settings shell: renders before its data, dismissal returns to the launcher,
 * deep links + legacy queries, last page used, the desktop overlay container, and the two config
 * fault paths (fails → error + Retry; never answers → no scroll, rail usable).
 * 19.134 (AF1), 19.135 (AF2), 19.136 (AF3), 19.137 (AF4), 19.140 (AF7), 19.141 (AF8),
 * 19.174 (AF41), 19.175 (AX1), 19.176 (AX2).
 * Needs the docker harness (`docker/test-up.sh`); `GET /api/config` is held / failed with `page.route`.
 * See change: redesign-settings-ux-and-onboarding (test-plan AF1-AF4, AF7, AF8, AF41, AX1, AX2).
 */
import type { Page, Route } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { byTestId, ensureGitSession, gotoDashboard } from "./helpers/index.js";

/** Client-side navigation (no reload), the way an in-app link would. */
async function pushRoute(page: Page, to: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, to);
}

/** `GET /api/config` only; every other verb and path passes through. */
const isConfigGet = (route: Route) => route.request().method() === "GET";

/** Open a session view and return its path (`/session/<id>`). */
async function openSession(page: Page): Promise<string> {
  const card = await ensureGitSession(page);
  await card.click();
  await expect(page).toHaveURL(/\/session\/[^/?#]+$/, { timeout: 30_000 });
  await expect(page.getByTestId("composer-card")).toBeVisible({ timeout: 30_000 });
  return new URL(page.url()).pathname;
}

/** Launch Settings the way a user does: the sidebar Settings button. */
async function openSettingsFromSidebar(page: Page) {
  await byTestId(page, "settingsBtn").click();
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

/** Move focus off any field onto the page body, so Esc is pressed "on the page body". */
async function focusPageBody(page: Page) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
}

test.describe("settings shell", () => {
  test.setTimeout(150_000);
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("19.134 AF1: while /api/config is held the shell shows rail, search, breadcrumb and skeleton; release fills the fields", async ({ page }) => {
    await gotoDashboard(page, "/");
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    await page.route("**/api/config", async (route) => {
      if (!isConfigGet(route)) return route.fallback();
      await held;
      return route.fallback();
    });
    await pushRoute(page, "/settings/server");

    await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("settings-search")).toBeVisible();
    await expect(page.getByTestId("settings-breadcrumb")).toHaveText(/›\s*System\s*›\s*Server/);
    await expect(page.getByTestId("settings-page-skeleton")).toBeVisible();
    await expect(page.getByText("Loading settings…")).toHaveCount(0);

    release();
    await expect(page.getByTestId("settings-page-skeleton")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("server-web-port").locator("input").first()).toHaveValue(/\d+/);
    await expect(page.getByText("Loading settings…")).toHaveCount(0);
  });

  test("19.135 AF2: Esc after rail, search-pick and plugin-page moves returns to the launching session in one dismissal", async ({ page }) => {
    const sessionPath = await openSession(page);
    await openSettingsFromSidebar(page);

    await page.getByTestId("settings-nav-rail").getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/settings\/chat$/);

    await page.getByTestId("settings-search").fill("idle shutdown");
    await page.getByTestId("search-hit-auto-shutdown").click();
    await expect(page).toHaveURL(/\/settings\/server/);

    const flows = page.getByTestId("settings-nav-rail").getByTestId("nav-plugin-flows");
    if (!(await flows.isVisible())) await page.getByTestId("nav-plugins-toggle").click();
    await flows.click();
    await expect(page).toHaveURL(/\/settings\/plugins\/flows$/);
    await expect(page.getByTestId("plugin-settings-page-flows")).toBeVisible({ timeout: 20_000 });

    await focusPageBody(page);
    await page.keyboard.press("Escape");
    await expect(page).toHaveURL(new RegExp(`${sessionPath}$`));
    await expect(page).not.toHaveURL(/\/settings\//);
    await expect(page.getByTestId("settings-overlay")).toHaveCount(0);
  });

  test("19.136 AF3: Esc with an unsaved edit → Discard returns to the launching session, never /; the draft is gone on reopen", async ({ page }) => {
    const sessionPath = await openSession(page);
    await openSettingsFromSidebar(page);
    await page.getByTestId("settings-nav-rail").getByTestId("nav-chat").click();
    const input = page.getByTestId("editor-large-file-limit-input");
    await expect(input).toBeVisible({ timeout: 20_000 });
    const original = await input.inputValue();
    await input.fill(original === "37" ? "38" : "37");
    await expect(page.getByTestId("settings-save-bar")).toBeVisible();

    await focusPageBody(page);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("unsaved-changes-dialog")).toBeVisible();
    await page.getByTestId("unsaved-discard").click();

    await expect(page).toHaveURL(new RegExp(`${sessionPath}$`));
    expect(new URL(page.url()).pathname).not.toBe("/");

    await openSettingsFromSidebar(page);
    await expect(page).toHaveURL(/\/settings\/chat$/);
    await expect(page.getByTestId("editor-large-file-limit-input")).toHaveValue(original, { timeout: 20_000 });
    await expect(page.getByTestId("settings-save-bar")).toHaveCount(0);
  });

  test("19.137 AF4: /settings/plugins/flows survives a hard reload with Add-on settings expanded and Flows current", async ({ page }) => {
    await gotoDashboard(page, "/settings/plugins/flows");
    await expect(page.getByTestId("plugin-settings-page-flows")).toBeVisible({ timeout: 30_000 });

    await page.reload();
    await expect(page.getByTestId("plugin-settings-page-flows")).toBeVisible({ timeout: 30_000 });
    await expect(page).toHaveURL(/\/settings\/plugins\/flows$/);
    await expect(page.getByTestId("nav-plugins-toggle")).toHaveAttribute("aria-expanded", "true");
    await expect(page.getByTestId("settings-nav-rail").getByTestId("nav-plugin-flows")).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("settings-nav-rail").locator('[aria-current="page"]')).toHaveCount(1);
  });

  test("19.140 AF7: /settings?tab=security upgrades to /settings/security-overview without a history entry", async ({ page }) => {
    await gotoDashboard(page, "/");
    const before = await page.evaluate(() => window.history.length);

    // One in-app open adds exactly one entry; the canonical rewrite must REPLACE it, not add another.
    await pushRoute(page, "/settings?tab=security");
    await expect(page).toHaveURL(/\/settings\/security-overview$/, { timeout: 20_000 });
    await expect(page.getByTestId("settings-page-header")).toContainText("Overview");
    expect(await page.evaluate(() => window.history.length)).toBe(before + 1);

    // Proof by the back button: one step lands on `/`, not on the legacy URL.
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
  });

  // settings-hotfix 9.26 (test-plan #N3): the retired Devices page lands on its section of Remote access.
  test("N3: /settings/devices redirects to Remote access with the Devices section in view, without a hash or history entry", async ({ page }) => {
    await gotoDashboard(page, "/");
    await page.goto("/settings/devices");
    await expect(page).toHaveURL(/\/settings\/remote-access$/, { timeout: 20_000 });
    expect(new URL(page.url()).hash).toBe("");
    await expect(page.getByTestId("remote-devices")).toBeInViewport({ timeout: 15_000 });
    await page.goBack();
    await expect(page).not.toHaveURL(/\/settings\/devices/);
  });

  test("19.141 AF8: Settings reopens on the last page used; with localStorage cleared it opens Providers", async ({ page }) => {
    await gotoDashboard(page, "/settings/remote-access");
    await expect(page.getByTestId("settings-nav-rail").getByTestId("nav-remote-access")).toHaveAttribute("aria-current", "page", { timeout: 20_000 });
    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/\/settings/);

    await gotoDashboard(page, "/");
    await openSettingsFromSidebar(page);
    await expect(page).toHaveURL(/\/settings\/remote-access$/);
    await expect(page.getByTestId("settings-page-header")).toContainText("Remote access");

    await page.keyboard.press("Escape");
    await expect(page).not.toHaveURL(/\/settings/);
    await page.evaluate(() => window.localStorage.clear());
    await gotoDashboard(page, "/");
    await openSettingsFromSidebar(page);
    await expect(page).toHaveURL(/\/settings\/providers$/);
    await expect(page.getByTestId("settings-page-header")).toContainText("Providers");
  });

  test("19.174 AF41: on desktop Settings is a dialog over the scrim; the underlay is aria-hidden and a click on it does not navigate", async ({ page }) => {
    const sessionPath = await openSession(page);
    await pushRoute(page, "/settings/chat");

    const overlay = page.getByTestId("settings-overlay");
    await expect(overlay).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("dialog")).toHaveCount(1);
    await expect(page.getByRole("dialog")).toContainText("Chat");
    const underlay = page.getByTestId("settings-overlay-underlay");
    await expect(underlay).toHaveAttribute("aria-hidden", "true");
    await expect(underlay.getByTestId("composer-card")).toBeAttached();

    // A real pointer click where a session card sits in the frozen sidebar. Whatever catches it
    // (scrim dismiss or nothing), the session must not change.
    // Falls back to the session's own composer when the frozen underlay has no sidebar card.
    const card = underlay.getByTestId("session-card-desktop").first();
    const behind = (await card.count()) > 0 ? card : underlay.getByTestId("composer-card");
    const box = await behind.boundingBox();
    expect(box, "a session element is laid out behind the scrim").not.toBeNull();
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(500);
    const path = new URL(page.url()).pathname;
    expect([sessionPath, "/settings/chat"]).toContain(path);
  });

  test("19.175 AX1: a failed /api/config keeps the rail; Retry after the fix fills the fields", async ({ page }) => {
    let healthy = false;
    await page.route("**/api/config", (route) => {
      if (!isConfigGet(route) || healthy) return route.fallback();
      return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ success: false, error: "boom" }) });
    });
    await gotoDashboard(page, "/settings/server");

    const notice = page.getByTestId("settings-load-error");
    await expect(notice).toBeVisible({ timeout: 20_000 });
    await expect(notice.getByRole("button", { name: "Retry" })).toBeVisible();
    await expect(page.getByTestId("settings-nav-rail")).toBeVisible();

    await page.getByTestId("settings-nav-rail").getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/settings\/chat$/);
    await expect(page.getByTestId("settings-page-header")).toContainText("Chat");

    healthy = true;
    await page.getByTestId("settings-load-error").getByRole("button", { name: "Retry" }).click();
    await expect(page.getByTestId("settings-load-error")).toHaveCount(0, { timeout: 20_000 });
    await expect(page.getByTestId("editor-large-file-limit-input")).toHaveValue(/\d+/);
  });

  test("19.176 AX2: /api/config never answers — no scroll happens, the rail stays usable, no crash", async ({ page }) => {
    // A short viewport so the target section sits below the fold: a scroll would move the pane.
    await page.setViewportSize({ width: 1280, height: 480 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await gotoDashboard(page, "/");
    await page.route("**/api/config", (route) => {
      if (!isConfigGet(route)) return route.fallback();
      // Never answered: the request stays pending until the page closes.
      return new Promise<void>(() => {});
    });
    await pushRoute(page, "/settings/session-cards?scroll=card-sections-settings");

    await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
    await page.waitForTimeout(1_500);
    // The one-shot scroll waits for the loaded panel: the param is not consumed and nothing scrolled.
    await expect(page).toHaveURL(/[?&]scroll=card-sections-settings/);
    const scrolled = await page.evaluate(() => {
      const target = document.querySelector('[data-testid="card-sections-settings"]');
      let el: HTMLElement | null = target?.parentElement ?? null;
      while (el && !(el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY !== "visible")) el = el.parentElement;
      return el ? el.scrollTop : 0;
    });
    expect(scrolled).toBe(0);

    // Rail usable: a config page opens and waits on its skeleton.
    await page.getByTestId("settings-nav-rail").getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/settings\/chat$/);
    await expect(page.getByTestId("settings-page-skeleton")).toBeVisible();
    await page.waitForTimeout(1_000);
    await expect(page.getByTestId("settings-page-skeleton")).toBeVisible();
    await expect(page.getByTestId("settings-load-error")).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test("N4: a port change + Save shows the header restart pill on every page; Restart now POSTs /api/restart once; no Esc hint", async ({ page }) => {
    await gotoDashboard(page, "/");
    const restarts: string[] = [];
    await page.route("**/api/restart", (route) => {
      restarts.push(route.request().method());
      return route.fulfill({ json: { ok: true } });
    });
    await pushRoute(page, "/settings/server");
    await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("settings-esc-hint")).toHaveCount(0);
    await expect(page.getByTestId("settings-restart-pill")).toHaveCount(0);

    const port = page.getByTestId("server-web-port").locator("input").first();
    const current = Number(await port.inputValue());
    await port.fill(String(current === 18000 ? 18001 : 18000));
    await page.getByTestId("save-btn").click();
    await expect(page.getByTestId("settings-restart-pill")).toBeVisible({ timeout: 20_000 });

    await page.getByTestId("settings-nav-rail").getByTestId("nav-chat").click();
    await expect(page).toHaveURL(/\/settings\/chat$/);
    const pill = page.getByTestId("settings-restart-pill");
    await expect(pill).toContainText("Dashboard restart needed");
    await pill.getByRole("button", { name: "Restart now" }).click();
    await expect.poll(() => restarts.length).toBe(1);
    expect(restarts).toEqual(["POST"]);
    await expect(page.getByTestId("settings-esc-hint")).toHaveCount(0);
  });
});
