import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

// The add-on list updates live (change: decouple-plugins-from-core, test-plan #F6, task 8.86).
//
// Two browser contexts. A sits on Settings → Add-ons; B installs a manifest-bearing pi package
// through the REAL `POST /api/packages/install`. The completion listener refreshes plugin discovery and
// broadcasts ONE `plugins_changed`; A must show the new add-on with no reload and no further
// `GET /api/plugins` after its initial load. Fixture: `docker/fixtures/plugin-live-pkg`
// (materialized at `/fixtures/plugin-live-pkg`, no server entry, so no trust grant is needed).

const FIXTURE_SOURCE = "/fixtures/plugin-live-pkg";
const PLUGIN_ID = "e2e-live-plugin";
const FEATURE_ID = `plugin:${PLUGIN_ID}`;

test.describe("Settings → Add-ons — live discovery", () => {
  test("a package installed from another context appears without reload or refetch", async ({ browser, page, baseURL }) => {
    // Context A: the observer.
    const listRequests: string[] = [];
    page.on("request", (req) => {
      if (req.method() === "GET" && /\/api\/plugins(\?|$)/.test(req.url())) listRequests.push(req.url());
    });
    await gotoDashboard(page);
    await page.goto("/settings/add-ons");
    await expect(page.getByTestId("addon-row-plugin:flows")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`addon-row-${FEATURE_ID}`)).toHaveCount(0);
    const initialListCalls = listRequests.length;
    expect(initialListCalls).toBeGreaterThan(0);
    let navigations = 0;
    page.on("framenavigated", () => { navigations += 1; });

    // Context B: installs the fixture.
    const ctxB = await browser.newContext({ baseURL });
    try {
      const res = await ctxB.request.post("/api/packages/install", { data: { source: FIXTURE_SOURCE, scope: "global" } });
      expect(res.status()).toBe(202);

      // A shows the new add-on, delivered by the pi package just installed.
      const row = page.getByTestId(`addon-row-${FEATURE_ID}`);
      await expect(row).toBeVisible({ timeout: 60_000 });
      await expect(row).toContainText("E2E Live Plugin");
      await row.getByTestId(`addon-menu-${FEATURE_ID}`).click();
      await page.getByTestId(`addon-expand-${FEATURE_ID}`).click();
      await expect(page.getByTestId(`addon-panel-agent-${FEATURE_ID}`)).toContainText(FIXTURE_SOURCE);
      await expect(page.getByTestId(`addon-panel-dashboard-${FEATURE_ID}`)).toContainText(PLUGIN_ID);
      expect(listRequests.length).toBe(initialListCalls);
      expect(navigations).toBe(0);
    } finally {
      await ctxB.request.post("/api/packages/remove", { data: { source: FIXTURE_SOURCE, scope: "global" } });
      // The server holds "Changed 2 add-ons. Reload all sessions?" for every browser until it is answered:
      // answer it, or the toast sits over every later spec on this harness.
      const removed = async () =>
        !((await (await ctxB.request.get("/api/plugins")).json()) as { plugins: Array<{ id: string }> }).plugins.some((p) => p.id === PLUGIN_ID);
      await expect.poll(removed, { timeout: 60_000 }).toBe(true);
      const answerRun = async () => {
        const { data } = (await (await ctxB.request.get("/api/packages/queue")).json()) as { data: { run: { endId?: string | null } | null } };
        if (data.run === null) return true;
        if (data.run.endId) await ctxB.request.post("/api/packages/queue/reload", { data: { endId: data.run.endId, reload: false } });
        return false;
      };
      await expect.poll(answerRun, { timeout: 30_000 }).toBe(true);
      await ctxB.close();
    }
  });
});
