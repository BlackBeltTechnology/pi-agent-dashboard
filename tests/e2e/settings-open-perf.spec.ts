/**
 * OPT-IN performance budgets for opening Settings (skipped unless PW_PERF=1, same stance as
 * `runtime-plugin-perf.spec.ts` / `chat-render-perf.spec.ts`: absolute timings inside the shared
 * Docker container are load-dependent).
 * 19.130 (AP1): with `GET /api/config` held 5 s, `/` → `/settings/server` shows rail + search box +
 *   header "Server" within 200 ms, every one of 20 navigations (the shell never waits for its data).
 * 19.131 (AP2): with 20 add-on settings pages, the sidebar Settings button → page body (not the
 *   skeleton) p95 ≤ 500 ms over 20 opens, config answered normally.
 * Timing is taken in the page (`performance.now()` + rAF polling) so Playwright's own polling
 * latency is not part of the number. One un-timed warm-up open loads the lazy Settings chunk first:
 * the budget is about data, not about the first chunk download.
 *
 * RUN: PW_PERF=1 PW_CHANNEL=chrome PW_E2E_USE_RUNNING=1 PW_E2E_PORT=$(jq -r .dashboardPort .pi-test-harness.json) \
 *      npx playwright test settings-open-perf
 * See change: redesign-settings-ux-and-onboarding (test-plan AP1, AP2).
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

const RUNS = 20;
const AP1_BUDGET_MS = 200;
const AP2_P95_MS = 500;
const ADDON_PAGES = 20;
/** Plugins whose settings live on a built-in page (never an Add-on settings entry; `addon-pages.ts`). */
const BUILT_IN_HOME = new Set(["roles", "skill-atlas"]);

const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(0.95 * xs.length) - 1)];

async function pushRoute(page: Page, to: string) {
  await page.evaluate((url) => {
    window.history.pushState({}, "", url);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, to);
}

/** Leave Settings and wait until the overlay is gone. */
async function closeSettings(page: Page) {
  await pushRoute(page, "/");
  await expect(page.getByTestId("settings-nav-rail")).toHaveCount(0, { timeout: 10_000 });
}

/** In-page: run `start`, then rAF-poll until `ready()` holds; resolves the elapsed ms. */
function timeUntil(page: Page, kind: "ap1" | "ap2"): Promise<number> {
  return page.evaluate((k) => {
    const visible = (sel: string) => {
      const el = document.querySelector(sel);
      if (!el) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    };
    const ready =
      k === "ap1"
        ? () =>
            visible('[data-testid="settings-nav-rail"]') &&
            visible('[data-testid="settings-search"]') &&
            /Server/.test(document.querySelector('[data-testid="settings-page-header"]')?.textContent ?? "")
        : () => visible('[data-testid="server-web-port"]') && !document.querySelector('[data-testid="settings-page-skeleton"]');
    const t0 = performance.now();
    if (k === "ap1") {
      window.history.pushState({}, "", "/settings/server");
      window.dispatchEvent(new PopStateEvent("popstate"));
    } else {
      (document.querySelector('[data-testid="settings-btn"]') as HTMLElement | null)?.click();
    }
    return new Promise<number>((resolve, reject) => {
      const tick = () => {
        const dt = performance.now() - t0;
        if (ready()) resolve(dt);
        else if (dt > 15_000) reject(new Error(`${k}: not ready after 15 s`));
        else requestAnimationFrame(tick);
      };
      tick();
    });
  }, kind);
}

test.describe("settings open — performance budgets (advisory, PW_PERF only)", () => {
  test.skip(!process.env.PW_PERF, "perf probe is opt-in: set PW_PERF=1");
  test.setTimeout(240_000);
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  test("19.130 AP1: rail + search + header Server within 200 ms while /api/config is held 5 s (20 runs)", async ({ page }) => {
    await gotoDashboard(page, "/");
    // Warm-up (un-timed): loads the lazy Settings chunk.
    await pushRoute(page, "/settings/server");
    await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 30_000 });
    await closeSettings(page);

    await page.route("**/api/config", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await new Promise((r) => setTimeout(r, 5_000));
      return route.fallback().catch(() => undefined);
    });

    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      times.push(await timeUntil(page, "ap1"));
      // The data really is still held: the body is the skeleton, not fields.
      await expect(page.getByTestId("settings-page-skeleton")).toBeVisible();
      await closeSettings(page);
    }
    test.info().annotations.push({ type: "AP1 ms", description: times.map((t) => t.toFixed(0)).join(",") });
    expect(times.filter((t) => t > AP1_BUDGET_MS), `runs over ${AP1_BUDGET_MS} ms`).toEqual([]);
  });

  test("19.131 AP2: sidebar Settings → page body p95 ≤ 500 ms with 20 add-on pages (20 opens)", async ({ page }) => {
    // Seed the harness to 20 add-on settings pages: real rows pass through, synthetic rows that
    // claim a settings section top the list up (status null so a plugins_changed snapshot keeps them).
    await page.route("**/api/plugins", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const res = await route.fetch();
      const json = (await res.json()) as { success: boolean; plugins?: Array<Record<string, unknown> & { id: string; claims?: Array<{ slot: string }> }> };
      const plugins = json.plugins ?? [];
      const existing = plugins.filter((p) => !BUILT_IN_HOME.has(p.id) && (p.claims ?? []).some((c) => c.slot === "settings-section")).length;
      for (let i = 1; i <= Math.max(0, ADDON_PAGES - existing); i++) {
        const n = String(i).padStart(2, "0");
        plugins.push({
          id: `perf-addon-${n}`,
          displayName: `Perf add-on ${n}`,
          priority: 1000,
          hasServer: false,
          hasBridge: false,
          hasClient: true,
          claims: [{ slot: "settings-section" }],
          requires: null,
          dependsOn: [],
          dependents: [],
          status: null,
        });
      }
      return route.fulfill({ response: res, body: JSON.stringify({ ...json, plugins }) });
    });

    // Open on a page whose body waits for the config, so "body rendered" means the data arrived.
    await gotoDashboard(page, "/settings/server");
    await expect(page.getByTestId("server-web-port")).toBeVisible({ timeout: 30_000 });
    if ((await page.getByTestId("nav-plugins-toggle").getAttribute("aria-expanded")) !== "true") {
      await page.getByTestId("nav-plugins-toggle").click();
    }
    const addonItems = page.getByTestId("settings-nav-rail").locator('button[data-testid^="nav-plugin-"]:not([data-testid^="nav-plugin-status-"])');
    expect(await addonItems.count()).toBeGreaterThanOrEqual(ADDON_PAGES);
    await closeSettings(page);

    const times: number[] = [];
    for (let i = 0; i < RUNS; i++) {
      times.push(await timeUntil(page, "ap2"));
      await expect(page).toHaveURL(/\/settings\/server$/);
      await closeSettings(page);
    }
    test.info().annotations.push({ type: "AP2 ms", description: times.map((t) => t.toFixed(0)).join(",") });
    expect(p95(times)).toBeLessThanOrEqual(AP2_P95_MS);
  });
});
