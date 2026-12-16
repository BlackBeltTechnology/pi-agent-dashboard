import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";

/**
 * L3 browser behaviour for the Settings › System › pi "Pi runtime" picker
 * (change: pi-runtime-install-registry, superseding the two-column grid of
 * select-pi-runtime-install). Covers test-plan F1, F2, F4 and X13.
 *
 * F1/F2 stub `/api/pi/installs` with the real response shape: they are pure
 * Save-bar properties (no POST on select or Discard, one POST on Save) and a
 * stub makes the zero/one POST count exact. F4 runs UNSTUBBED against the real
 * server: it adds the fixture pi folder the harness seeds under PI_E2E_SEED
 * (`/tmp/pi-e2e-fixture/pi`), saves, reloads, and reads the persisted
 * selection back through the API. It resets the selection afterwards so no
 * later spec inherits a fake pi.
 *
 * The harness port comes from the Playwright baseURL, derived by
 * docker/test-up.sh into .pi-test-harness.json — never hardcoded.
 */

const FIXTURE_PI = "/tmp/pi-e2e-fixture/pi";

interface Row {
  key: string;
  label: string;
  pkgDir: string | null;
  spawnEntry: string | null;
  moduleEntry: string | null;
  version: string | null;
  id?: string | null;
  tooOld?: boolean;
}

function install(key: string, version: string, dir: string, extra: Partial<Row> = {}): Row {
  return { key, label: key, pkgDir: dir, spawnEntry: `${dir}/dist/cli.js`, moduleEntry: `${dir}/dist/index.js`, version, ...extra };
}

const BUNDLED = install("bare-import", "1.8.0", "/app/node_modules/@earendil-works/pi-coding-agent");
const GLOBAL = install("npm-global", "1.10.0", "/nvm/lib/node_modules/@earendil-works/pi-coding-agent", { label: "npm global" });
const OLD = install("added:old", "1.6.2", "/opt/legacy/pi", { id: "old", tooOld: true });

/** Mirror the server's response shape; nothing pinned = Built-in. */
function body(installs: Row[]) {
  return {
    installs: installs.map((r) => ({
      meetsFloor: !r.tooOld,
      floorUnknown: false,
      readOnly: false,
      usedBy: { spawn: false, module: false },
      id: null,
      addedPath: r.id ? r.pkgDir : null,
      removable: !!r.id,
      tooOld: false,
      missing: false,
      ...r,
    })),
    spawn: { path: BUNDLED.spawnEntry, pkgDir: BUNDLED.pkgDir, version: "1.8.0", candidateKey: "bare-import", pinned: false },
    module: { path: BUNDLED.moduleEntry, pkgDir: BUNDLED.pkgDir, version: "1.8.0", candidateKey: "bare-import", pinned: false },
    inSync: true,
    consumerDiverged: false,
    divergenceMessage: null,
    installSetDiverged: false,
    installSetVersions: [],
    floor: "1.8.0",
  };
}

/** Install BEFORE navigation — the section fetches on mount. Counts selection POSTs. */
async function stubPi(page: Page, installs: Row[] | { status: number }) {
  const posts: Array<Record<string, unknown>> = [];
  await page.route("**/api/pi/installs", async (route) => {
    if ("status" in installs) {
      await route.fulfill({ status: installs.status, json: { success: false, error: "boom" } });
      return;
    }
    await route.fulfill({ json: { success: true, data: body(installs) } });
  });
  await page.route("**/api/pi/runtime", async (route) => {
    posts.push(route.request().postDataJSON() as Record<string, unknown>);
    await route.fulfill({ json: { success: true, data: body(Array.isArray(installs) ? installs : []) } });
  });
  return posts;
}

/** Settings › System › pi, picker opened in place. */
async function openPicker(page: Page) {
  await gotoDashboard(page);
  // The Save bar is a no-op until the settings config has loaded; wait for it
  // so a fast Save click is never swallowed.
  const configLoaded = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/config" && r.request().method() === "GET" && r.ok(),
  );
  await page.goto("/settings/pi");
  await configLoaded;
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("pi-runtime-status-change").click();
  const section = page.getByTestId("pi-runtime-section");
  await expect(section).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("pi-install-list")).toBeVisible({ timeout: 20_000 });
  return section;
}

const radio = (page: Page, key: string) => page.getByTestId(`pi-row-${key}-radio`);

test.describe("pi runtime picker", () => {
  // test-plan #F1
  test("F1: selecting does not write, and Discard restores the saved row with zero POSTs", async ({ page }) => {
    const posts = await stubPi(page, [BUNDLED, GLOBAL]);
    await openPicker(page);
    await expect(radio(page, "builtin")).toBeChecked();

    await radio(page, "npm-global").check();
    await expect(radio(page, "npm-global")).toBeChecked();
    await expect(page.getByTestId("settings-save-bar")).toBeVisible();

    await page.getByTestId("discard-btn").click();
    await expect(radio(page, "builtin")).toBeChecked();
    await expect(radio(page, "npm-global")).not.toBeChecked();
    expect(posts).toHaveLength(0);
  });

  // test-plan #F2
  test("F2: no picker-local Apply or dialog; Save sends exactly one POST with both lanes", async ({ page }) => {
    const posts = await stubPi(page, [BUNDLED, GLOBAL]);
    let dialogs = 0;
    page.on("dialog", (d) => {
      dialogs += 1;
      void d.dismiss();
    });
    const section = await openPicker(page);
    await expect(section.getByRole("button", { name: "Apply" })).toHaveCount(0);
    await expect(page.getByTestId("pi-keep-in-sync")).toHaveCount(0);

    await radio(page, "npm-global").check();
    // The shell's Save is a silent no-op until the settings panel finishes
    // loading, so re-click only while NO selection POST has been seen yet.
    await expect(async () => {
      if (posts.length === 0) await page.getByTestId("save-btn").click({ timeout: 2_000 });
      expect(posts.length).toBe(1);
    }).toPass({ timeout: 20_000, intervals: [1_000] });
    await expect(page.getByTestId("settings-save-bar")).toHaveAttribute("data-state", /saved|restart/);
    expect(posts).toHaveLength(1);
    expect(posts[0]).toEqual({ spawn: GLOBAL.spawnEntry, module: GLOBAL.moduleEntry });
    expect(dialogs).toBe(0);
  });

  test("a too-old install is listed with its reason and cannot be selected", async ({ page }) => {
    await stubPi(page, [BUNDLED, GLOBAL, OLD]);
    await openPicker(page);
    await expect(page.getByTestId("pi-row-added:old")).toContainText("Too old (needs 1.8.0+)");
    await expect(radio(page, "added:old")).toBeDisabled();
  });

  // test-plan #X13
  test("X13: a failing discovery endpoint degrades the section, not Settings", async ({ page }) => {
    await stubPi(page, { status: 500 });
    await gotoDashboard(page);
    await page.goto("/settings/pi");
    await page.getByTestId("pi-runtime-status-change").click();
    await expect(page.getByTestId("pi-runtime-error")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("settings-content")).toBeVisible();
    await expect(page.getByTestId("settings-nav-rail")).toBeVisible();
  });
});

test.describe("pi runtime picker — real server", () => {
  test.afterEach(async ({ page }) => {
    // Never leave a fake pi pinned for the next spec: back to Built-in, drop added rows.
    // A refused cleanup fails the owning test rather than leaking fixture state.
    const reset = await page.request.post("/api/pi/runtime", { data: { spawn: null, module: null } });
    expect(reset.ok(), `reset to Built-in: ${reset.status()}`).toBe(true);
    const listed = await page.request.get("/api/pi/installs");
    expect(listed.ok()).toBe(true);
    const rows = ((await listed.json()).data?.installs ?? []) as Array<{ id: string | null }>;
    for (const r of rows) {
      if (!r.id) continue;
      const del = await page.request.delete(`/api/pi/installs/${r.id}`);
      expect(del.ok(), `remove ${r.id}: ${del.status()}`).toBe(true);
    }
  });

  // test-plan #F4
  test("F4: an added pi, selected and saved, is still selected after a reload and both entries are pinned", async ({ page }) => {
    await openPicker(page);
    await page.getByTestId("pi-add-open").click();
    await page.getByTestId("pi-add-path").fill(FIXTURE_PI);
    await page.getByTestId("pi-add-submit").click();
    await expect(page.getByTestId("pi-add-hint")).toContainText("pi 9.9.9");

    const added = page.locator('[data-testid^="pi-row-added:"][data-selected="true"]');
    await expect(added).toHaveCount(1);
    await page.getByTestId("save-btn").click();
    await expect(page.getByTestId("settings-save-bar")).toHaveAttribute("data-state", /saved|restart/, { timeout: 20_000 });

    await page.reload();
    await page.getByTestId("pi-runtime-status-change").click();
    await expect(page.locator('[data-testid^="pi-row-added:"][data-selected="true"]')).toHaveCount(1, { timeout: 20_000 });
    await expect(radio(page, "builtin")).not.toBeChecked();

    const state = (await (await page.request.get("/api/pi/installs")).json()).data;
    expect(state.spawn.pinned).toBe(true);
    expect(state.module.pinned).toBe(true);
    expect(state.spawn.path).toBe(`${FIXTURE_PI}/dist/cli.js`);
    expect(state.module.path).toBe(`${FIXTURE_PI}/dist/index.js`);
  });
});
