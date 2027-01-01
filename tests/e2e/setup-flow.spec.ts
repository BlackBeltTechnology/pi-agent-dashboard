/**
 * E2E: first-run setup on the start page (change: redesign-settings-ux-and-onboarding, tasks 17.1-17.4;
 * test-plan #AF24-#AF30; scenarios 19.157-19.163).
 *
 * WHAT ONLY THIS LEVEL CAN PROVE
 * ------------------------------
 * L2 pins each step against a fake server. Only a real server + browser proves the start page is the
 * setup INSIDE the live shell (real sidebar, real route, reload): setup resumes from derived state at the
 * right step, "Skip setup" holds across reloads until "Run setup again", the Settings rail count follows a real save, and
 * the phone layout is one column with 44 px targets.
 *
 * Derived state is steered with route fixtures on the three reads the setup derives from (stored
 * credentials, the model catalogue, `GET /api/config`'s defaultModel). The seeded harness already pins a
 * folder, so rows that need Project folder NOT done hide it from the browser: `withoutFolders` rewrites
 * the server's `pinned_dirs_updated` / `workspaces_updated` frames on this page's socket only.
 *
 * Authored WITHOUT a runnable docker harness: first run happens in CI / ship-it.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { assertHitAreas, FIXTURE_GIT, gotoDashboard, pinDirectory, providerStatusRow, routeProviderData } from "./helpers/index.js";

const MODELS = Array.from({ length: 14 }, (_, i) => ({ provider: "anthropic", id: i === 0 ? "claude-sonnet-5-5" : `claude-m${i}`, name: `Claude ${i}` }));

/** Serve a connected Anthropic (14 models) and a controllable `defaultModel` without touching the real config. */
async function steerState(page: Page, opts: { connected: boolean; defaultModel?: string }) {
  const provider = routeProviderData(page, { statuses: opts.connected ? [providerStatusRow({ id: "anthropic", name: "Anthropic", flowType: "api_key", authenticated: true, configured: true })] : [] });
  let defaultModel = opts.defaultModel ?? "";
  await page.route("**/api/models", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true, data: opts.connected ? MODELS : [] }) })
      : route.fallback(),
  );
  await page.route("**/api/config", async (route) => {
    const req = route.request();
    if (req.method() === "PUT") {
      const body = req.postDataJSON() as { defaultModel?: string };
      if (body.defaultModel !== undefined) {
        defaultModel = body.defaultModel;
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ success: true }) });
      }
      return route.fallback();
    }
    const res = await route.fetch();
    const json = await res.json();
    if (json?.data) json.data.defaultModel = defaultModel;
    return route.fulfill({ response: res, body: JSON.stringify(json) });
  });
  return provider;
}

/** Make this browser see no pinned and no workspace folders (setup's Project folder starts not-done). */
async function withoutFolders(page: Page) {
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => {
      if (typeof m !== "string") return ws.send(m);
      try {
        const msg = JSON.parse(m) as { type?: string; paths?: string[]; workspaces?: { folders?: string[] }[] };
        if (msg.type === "pinned_dirs_updated") return ws.send(JSON.stringify({ ...msg, paths: [] }));
        if (msg.type === "workspaces_updated") {
          return ws.send(JSON.stringify({ ...msg, workspaces: (msg.workspaces ?? []).map((w) => ({ ...w, folders: [] })) }));
        }
      } catch {
        /* not JSON: pass through */
      }
      ws.send(m);
    });
  });
}

const indicator = (page: Page) => page.getByTestId("setup-indicator-title");

test.describe("setup flow on the start page", () => {
  test("19.157 AF24: setup is resumable: reload opens at Default model with two bars done", async ({ page }) => {
    await steerState(page, { connected: true });
    await gotoDashboard(page);
    await expect(indicator(page)).toHaveText("Get started 2 of 3 · Default model");
    await page.reload();
    await expect(indicator(page)).toHaveText("Get started 2 of 3 · Default model");
    const bar = page.getByRole("progressbar", { name: "Setup progress" });
    await expect(bar.locator("span").nth(0)).toHaveClass(/severity-success/);
    await expect(bar.locator("span").nth(1)).toHaveClass(/severity-success/);
  });

  test("19.158 AF25: the Settings Get started count follows a saved Default model without a reload", async ({ page }) => {
    await steerState(page, { connected: true });
    await withoutFolders(page);
    await gotoDashboard(page);
    await page.goto("/settings/default-model");
    const count = page.getByTestId("nav-get-started-count");
    await expect(count).toHaveText("1 of 3");
    // No recommended model: pick one from the Default model picker (change: settings-plugin-page-placement-seam).
    await page.getByTestId("default-model").getByTestId("model-selector-button").click();
    await page.getByTestId("model-row").first().click();
    await page.getByTestId("save-btn").click();
    await expect(count).toHaveText("2 of 3");
  });

  test("19.159 AF26: the start page shows the greeting and the Welcome step beside the sidebar, no old checklist", async ({ page }) => {
    await steerState(page, { connected: false });
    await withoutFolders(page);
    await gotoDashboard(page);
    await expect(page.getByTestId("dashboard-add-folder-btn")).toBeVisible();
    await expect(page.getByText("Welcome to pi-dashboard")).toBeVisible();
    await expect(page.getByText("A few quick steps to get your first session running.")).toBeVisible();
    await expect(page.getByTestId("setup-welcome")).toBeVisible();
    await expect(page.getByTestId("setup-indicator")).toBeVisible();
    for (const old of ["Connect a model provider", "Needs a model provider", "Needs a project folder"]) {
      await expect(page.getByText(old)).toHaveCount(0);
    }
  });

  // Spec landing-page-onboarding "Skip setup is remembered on this device" (change: settings-fixes-r2).
  test("19.160 AF27: Skip setup holds across a reload; Settings offers Run setup again, which brings the setup back", async ({ page }) => {
    await steerState(page, { connected: false });
    await withoutFolders(page);
    await gotoDashboard(page);
    await page.getByTestId("setup-skip-all").click();
    await expect(page.getByTestId("setup-page")).toHaveCount(0);
    await expect(page.getByTestId("setup-indicator")).toHaveCount(0);

    // A reload does not bring it back: wait for the start page's own content before asserting absence.
    await page.reload();
    await expect(page.getByTestId("dashboard-add-folder-btn")).toBeVisible({ timeout: 20_000 });
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("setup-page")).toHaveCount(0);

    await page.getByTestId("settings-btn").click();
    const entry = page.getByTestId("nav-get-started");
    await expect(entry).toHaveText("Run setup again");
    await expect(page.getByTestId("nav-get-started-count")).toHaveCount(0);

    // It clears the stored skip and opens the setup at the next unfinished step (none is done here).
    await entry.click();
    await expect(page.getByTestId("setup-page")).toBeVisible();
    await page.goto("/");
    await expect(page.getByText("Welcome to pi-dashboard")).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByTestId("setup-provider")).toBeVisible();
  });

  test("19.161 AF28: coming back from a session opens the same start page at the next step", async ({ page }) => {
    await steerState(page, { connected: true });
    await gotoDashboard(page);
    await expect(indicator(page)).toHaveText("Get started 2 of 3 · Default model");
    await page.goto("/settings");
    await page.goto("/");
    await expect(page.getByText("Welcome to pi-dashboard")).toBeVisible();
    await expect(indicator(page)).toHaveText("Get started 2 of 3 · Default model");
    await expect(page.getByText(/Continue setup/)).toHaveCount(0);
  });

  test("19.162 AF29: nothing of the setup shows once all three counted steps are done", async ({ page }) => {
    await steerState(page, { connected: true, defaultModel: "anthropic/claude-sonnet-5-5" });
    await gotoDashboard(page);
    // Project folder done through the same affordance the sidebar offers.
    // The shared container may already have it pinned (then the dialog only says "Already added").
    // isVisible() does not wait: give the folder list time to render before deciding.
    const alreadyPinned = await page.getByText("sample-git").first().waitFor({ timeout: 10_000 }).then(() => true, () => false);
    if (!alreadyPinned) await pinDirectory(page, FIXTURE_GIT);
    await page.goto("/");
    await expect(page.getByText("Welcome to pi-dashboard")).toHaveCount(0);
    await expect(page.getByTestId("setup-indicator")).toHaveCount(0);
    await expect(page.getByTestId("setup-skip-all")).toHaveCount(0);
  });

  test("19.163 AF30: on a phone the setup is one column: Skip setup, greeting, step; every target >= 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await steerState(page, { connected: false });
    await withoutFolders(page);
    await gotoDashboard(page);
    const skip = page.getByTestId("setup-skip-all");
    const greeting = page.getByText("Welcome to pi-dashboard");
    await expect(skip).toBeVisible();
    await expect(greeting).toBeVisible();
    await expect(page.getByTestId("setup-welcome")).toBeVisible();
    const [s, g, w] = await Promise.all([skip.boundingBox(), greeting.boundingBox(), page.getByTestId("setup-welcome").boundingBox()]);
    expect(s!.y).toBeLessThan(g!.y);
    expect(g!.y).toBeLessThan(w!.y);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
    await assertHitAreas(page, '[data-testid="setup-page"] button, [data-testid="setup-page"] [role="radio"]', 44);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByTestId("setup-provider")).toBeVisible();
    await assertHitAreas(page, '[data-testid="setup-page"] button, [data-testid="setup-page"] [role="radio"]', 44);
  });
});
