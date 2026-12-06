import { expect, type Page, test } from "./fixtures.js";
import { FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";

/**
 * L3 browser behaviour for the Code Graph plugin surfaces (change: add-codegraph-code-plane,
 * test-plan rows F1–F4; tasks 11.1–11.4). F5 is manual-only.
 *
 * The harness image is built WITHOUT the opt-in CodeGraph binary, and the point of these rows is the SCOPE SPLIT of
 * the rendered UI — not the real indexer — so, like `blackhole-settings.spec.ts`, the three data sources
 * (`/api/codegraph/binary`, `/binary/install`, `/status`) are served from a mutable fixture through ONE routed handler.
 * Everything else is the real thing: the real plugin client entry, the real slot mounts (sidebar row, folder overlay
 * route, plugin settings page), the real stores and the real shell. The server halves (admission, job registry,
 * install ordering, the same-answer-for-any-cwd guarantee) are L1 (`packages/codegraph-plugin/src/server/__tests__`).
 *
 * The port is never hardcoded: `fixtures.ts` resolves the harness URL (`.pi-test-harness.json` `dashboardPort`).
 *
 *   F1  global settings   resolved binary   → ladder + resolved path + version + install action, NO per-worktree state
 *   F2  folder dialog     ready index       → freshness + force-reindex + ONE-LINE binary outcome + `Manage in Settings →`; ladder absent
 *   F3  folder blocker    no binary         → index section replaced by a blocker; folder actions disabled; no install action
 *   F4  install           from the global surface → both surfaces converge WITHOUT a manual reload
 */

const CWD = FIXTURE_GIT;
const SETTINGS_PATH = "/settings/plugins/codegraph";

interface Host {
  /** `null` = no binary resolves on any rung. */
  binary: { path: string; rung: "override" | "path" | "npm-prefix"; version: string } | null;
  installs: number;
  statusCalls: number;
}

const RESOLVED = { path: "/usr/local/bin/codegraph", rung: "path", version: "codegraph 1.6.7" } as const;

const binaryBody = (host: Host) =>
  host.binary
    ? { available: true, ...host.binary, rejected: [] }
    : { available: false, reason: "no codegraph binary found", installHint: "npm install -g @colbymchenry/codegraph", rejected: [] };

const READY_INDEX = {
  initialized: true,
  ready: true,
  rebuildInProgress: false,
  fileCount: 318,
  nodeCount: 12482,
  lastIndexed: "2026-01-01T00:00:00Z",
  pending: { added: 0, modified: 0, removed: 0 },
  pendingTotal: 0,
  languages: ["TypeScript", "TSX"],
};

/** ONE handler for the whole `/api/codegraph/*` surface; mutable `host` = the machine's real state. */
async function routeCodegraph(page: Page, host: Host): Promise<void> {
  await page.route("**/api/codegraph/**", async (route) => {
    const url = new URL(route.request().url());
    const json = (body: unknown, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (url.pathname === "/api/codegraph/binary/install" && route.request().method() === "POST") {
      host.installs += 1;
      host.binary = { ...RESOLVED, rung: "npm-prefix" };
      return json({ binary: binaryBody(host) });
    }
    if (url.pathname === "/api/codegraph/binary") return json(binaryBody(host));
    if (url.pathname === "/api/codegraph/status") {
      host.statusCalls += 1;
      const base = { folderMissing: false, indexing: false, jobStatus: "idle" };
      return json(host.binary ? { ...base, index: READY_INDEX } : { ...base, index: null, indexError: "unavailable" });
    }
    return json({ error: "not-found" }, 404);
  });
}

/** The Code Graph row of ONE folder (the sidebar also hosts other seeded folders). */
function rowFor(page: Page, cwd: string) {
  return page.locator(
    `xpath=//*[@data-testid="folder-actions-menu-${cwd}"]/ancestor::div[.//*[@data-testid="folder-codegraph-section"]][1]//*[@data-testid="folder-codegraph-section"]`,
  );
}

/** Land on the dashboard and wait for the fixture folder's Code Graph row to leave `loading`. */
async function openDashboard(page: Page): Promise<ReturnType<typeof rowFor>> {
  await gotoDashboard(page);
  const row = rowFor(page, CWD);
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).not.toHaveAttribute("data-state", "loading", { timeout: 15_000 });
  return row;
}

/** Open the folder dialog through the row (a real click → SPA navigation, no reload). */
async function openFolderDialog(page: Page, row: ReturnType<typeof rowFor>): Promise<void> {
  await row.getByTestId("folder-codegraph-open").click();
  await expect(page).toHaveURL(/\/folder\/.+\/codegraph$/);
  await expect(page.getByTestId("codegraph-folder-page")).toBeVisible({ timeout: 15_000 });
}

test.describe("Code Graph surfaces — scope split", () => {
  test("F1: the global settings section shows the ladder, resolved path, version and install — and NO per-worktree state", async ({ page }) => {
    const host: Host = { binary: { ...RESOLVED }, installs: 0, statusCalls: 0 };
    await routeCodegraph(page, host);
    await gotoDashboard(page, SETTINGS_PATH);

    const ladder = page.getByTestId("codegraph-ladder");
    await expect(ladder).toBeVisible({ timeout: 30_000 });
    await expect(ladder.locator("li")).toHaveCount(4); // override · PATH · npm prefix · none (Electron bundling struck)
    await expect(ladder.locator('li[data-active="true"]')).toHaveCount(1);
    await expect(ladder.locator('li[data-active="true"]')).toContainText(/system PATH/i);
    await expect(page.getByTestId("codegraph-bin-path")).toHaveText(RESOLVED.path);
    await expect(page.getByTestId("codegraph-version")).toHaveText(RESOLVED.version);
    await expect(page.getByTestId("codegraph-install")).toBeEnabled();
    await expect(page.getByTestId("codegraph-reprobe")).toBeEnabled();

    // Scope: nothing per-worktree on the host-global surface — and it never asked for any folder's status.
    await expect(page.getByTestId("codegraph-index-detail")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-freshness")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-sync-now")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-reindex-now")).toHaveCount(0);
  });

  test("F2: the folder dialog shows freshness, force-reindex and ONE binary line with a Settings link — and no ladder", async ({ page }) => {
    const host: Host = { binary: { ...RESOLVED }, installs: 0, statusCalls: 0 };
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "fresh");
    await openFolderDialog(page, row);

    await expect(page.getByTestId("codegraph-index-detail")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("codegraph-freshness")).toHaveText(/fresh/i);
    await expect(page.getByTestId("codegraph-reindex-now")).toBeEnabled();
    const outcome = page.getByTestId("codegraph-binary-status");
    await expect(outcome).toContainText(RESOLVED.path);
    const link = page.getByTestId("codegraph-manage-in-settings");
    await expect(link).toHaveText("Manage in Settings →");
    await expect(link).toHaveAttribute("href", SETTINGS_PATH);

    // The ladder (host-global) and the install action live on the settings surface only.
    await expect(page.getByTestId("codegraph-ladder")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-install")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-reprobe")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /install codegraph/i })).toHaveCount(0);
  });

  test("F3: with no binary the folder index section is replaced by a blocker, its actions are disabled and there is no install action", async ({ page }) => {
    const host: Host = { binary: null, installs: 0, statusCalls: 0 };
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "not-installed");
    await openFolderDialog(page, row);

    await expect(page.getByTestId("codegraph-binary-blocker")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("codegraph-index-section")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-index-detail")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-sync-now")).toBeDisabled();
    await expect(page.getByTestId("codegraph-reindex-now")).toBeDisabled();
    await expect(page.getByTestId("codegraph-settled")).toHaveText(/binary not found/i);

    // The only way forward is the global surface: a link, never an install button on this surface.
    await expect(page.getByRole("button", { name: /^install codegraph/i })).toHaveCount(0); // not /install/i: the sidebar row button is named "Code graph not installed"
    await expect(page.getByTestId("codegraph-install")).toHaveCount(0);
    await expect(page.getByRole("link", { name: /install codegraph in settings/i })).toHaveAttribute("href", SETTINGS_PATH);
    expect(host.installs).toBe(0);
  });

  test("F4: installing from the global surface converges the folder dialog and the sidebar row without a reload", async ({ page }) => {
    const host: Host = { binary: null, installs: 0, statusCalls: 0 };
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "not-installed");
    await openFolderDialog(page, row);
    await expect(page.getByTestId("codegraph-binary-blocker")).toBeVisible({ timeout: 15_000 });

    // A document-level marker survives SPA navigation but not a reload: it proves nothing below reloads the page.
    await page.evaluate(() => {
      (window as unknown as { __cgNoReload?: boolean }).__cgNoReload = true;
    });

    // Folder dialog → Manage in Settings → (SPA navigation) the global surface.
    await page.getByTestId("codegraph-manage-in-settings").click();
    await expect(page).toHaveURL(new RegExp(`${SETTINGS_PATH}$`));
    const install = page.getByTestId("codegraph-install");
    await expect(install).toHaveText("Install CodeGraph", { timeout: 15_000 });
    await install.click();
    await expect(page.getByTestId("codegraph-bin-path")).toHaveText(RESOLVED.path, { timeout: 15_000 });
    await expect(page.getByTestId("codegraph-live")).toHaveText("CodeGraph installed");
    expect(host.installs).toBe(1);

    // Back to the folder dialog: the blocker is gone and the index is shown — no manual reload anywhere.
    await page.goBack();
    await expect(page).toHaveURL(/\/folder\/.+\/codegraph$/);
    await expect(page.getByTestId("codegraph-index-detail")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("codegraph-binary-blocker")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-binary-status")).toContainText(RESOLVED.path);
    expect(await page.evaluate(() => (window as unknown as { __cgNoReload?: boolean }).__cgNoReload)).toBe(true);

    // …and the sidebar row behind it converged too.
    await page.goBack();
    await expect(rowFor(page, CWD)).toHaveAttribute("data-state", "fresh", { timeout: 15_000 });
  });
});
