import fs from "node:fs";
import path from "node:path";
import { expect, type Page, test } from "./fixtures.js";
import { assertHitAreas, gotoDashboard, pinDirectory } from "./helpers/index.js";
import { REPO_ROOT } from "./lifecycle.js";

/**
 * L3 mobile presentation of the folder MCP page (change: extract-mcp-client-plugin,
 * task 8.4) plus the pill → page navigation (task 8.1).
 *
 * Fixture: the pinned `/fixtures/kb-sample` directory (materialized by
 * docker/test-entrypoint.sh, already used by `kb-folder-slot.spec.ts`) supplies a
 * KNOWN folder cwd — no new fixture and no filesystem mutation. The MCP data
 * sources are ROUTED (`/effective` + `/schema`), so the folder layer here is
 * deterministic and the shared harness config is never touched: the spec asserts
 * the RENDERED response to an override, not the write path (that is L1/L2).
 *
 * At 390px the spec pins the spec'd mobile contract: override badges carry NO
 * inline remove control, the row's menu offers the reset, and
 * every control keeps a >=44px hit area.
 *
 * See change: extract-mcp-client-plugin (tasks 8.1, 8.4).
 */

const FOLDER_CWD = "/fixtures/kb-sample";
const PLUGIN_PATH_MATCH = /\/folder\/.+\/mcp$/;

function schemaFixture(): unknown {
  return JSON.parse(
    fs.readFileSync(
      path.join(REPO_ROOT, "packages", "mcp-client-plugin", "schema", "mcp-config.schema.json"),
      "utf8",
    ),
  );
}

/** Both servers are Pi-global; the folder's `.pi/mcp.json` switches `alpha` off (a project override). */
const globalServer = (name: string, entry: Record<string, unknown>) => ({
  name,
  provenance: "pi-global",
  entry,
  transport: "url" in entry ? "http" : "stdio",
  enabled: true,
  exposure: "codemode",
  active: true,
  ignoredKeys: [],
  adapterLeftovers: [],
});
const FOLDER_EFFECTIVE = {
  scope: "project",
  cwd: FOLDER_CWD,
  trusted: true,
  trustSource: { kind: "recorded", path: FOLDER_CWD },
  trustCoverInteractive: false,
  servers: [
    {
      ...globalServer("alpha", { command: "/bin/alpha", enabled: false }),
      enabled: false,
      active: false,
      inactiveReason: "disabled",
      projectOverride: {
        path: `${FOLDER_CWD}/.pi/mcp.json`,
        keys: ["enabled"],
        raw: { enabled: false },
        inherited: { enabled: true, exposure: "codemode" },
      },
    },
    globalServer("inherited", { url: "https://inherited.example.test/mcp" }),
  ],
  layers: [
    { layer: "pi-global", path: "/home/pi/.pi/agent/mcp.json", exists: true, ok: true },
    { layer: "pi-folder", path: `${FOLDER_CWD}/.pi/mcp.json`, exists: true, ok: true },
  ],
};

async function routePluginLoaded(page: Page): Promise<void> {
  await page.route("**/api/plugins", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { plugins?: Array<{ id: string; status?: unknown }> };
    for (const row of body.plugins ?? []) {
      if (row.id !== "mcp-client") continue;
      row.status = {
        ...(row.status as object),
        enabled: true,
        loaded: true,
        missingDeps: [],
        missingRequirements: [],
      };
    }
    await route.fulfill({ response: res, json: body });
  });
}

async function routeData(page: Page): Promise<void> {
  await page.route("**/api/mcp-client/effective*", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(FOLDER_EFFECTIVE),
    }),
  );
  await page.route("**/api/mcp-client/schema", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(schemaFixture()),
    }),
  );
}

async function prepareShell(page: Page): Promise<void> {
  await gotoDashboard(page);
  const skip = page.getByRole("button", { name: /^skip$/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(
    page.getByTestId("onboarding-step-2-cta").or(page.getByTestId("dashboard-add-folder-btn")).first(),
  ).toBeVisible({ timeout: 30_000 });
}

/** The MCP pill inside the sidebar card of `cwd` (the anchor is unconditional). */
function pillFor(page: Page, cwd: string) {
  return page
    .locator(
      `xpath=//*[@data-testid="folder-actions-menu-${cwd}"]/ancestor::div[.//*[@data-testid="mcp-folder-pill"]][1]//*[@data-testid="mcp-folder-pill"]`,
    )
    .first();
}

test.describe("folder MCP page — mobile presentation (L3)", () => {
  test.beforeEach(async ({ page }) => {
    await routePluginLoaded(page);
    await routeData(page);
  });

  test("the pill opens the folder page at 390px; badges are display-only and the row menu resets", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await prepareShell(page);

    if ((await page.getByTestId(`folder-actions-menu-${FOLDER_CWD}`).count()) === 0) {
      await pinDirectory(page, FOLDER_CWD);
    }

    const pill = pillFor(page, FOLDER_CWD);
    await expect(pill).toBeVisible({ timeout: 20_000 });
    // The pill summarises the routed effective view: 2 servers, none disabled.
    await expect(pill.getByTestId("mcp-folder-pill-count")).toContainText("2");

    await pill.click();
    await expect(page).toHaveURL(PLUGIN_PATH_MATCH, { timeout: 15_000 });
    await expect(page.getByTestId("mcp-folder-page")).toBeVisible({ timeout: 20_000 });

    // The overridden row says what the folder changes…
    const badge = page.getByTestId("mcp-override-badge-pi-global:alpha-enabled");
    await expect(badge).toHaveText("Off in this folder", { timeout: 20_000 });

    // …and at 390px it is display-only: no inline control on the badge or the row.
    await expect(badge.locator("button")).toHaveCount(0);
    await expect(page.getByTestId("mcp-folder-reset-pi-global:alpha")).toHaveCount(0);

    // Removal is offered INSIDE the row's menu instead.
    await page.getByTestId("mcp-folder-menu-pi-global:alpha").click();
    await expect(page.getByTestId("mcp-folder-reset-pi-global:alpha")).toBeVisible();
    await page.getByTestId("mcp-folder-menu-pi-global:alpha").click(); // closes it
    await expect(page.getByTestId("mcp-folder-reset-pi-global:alpha")).toHaveCount(0);

    // The inherited server carries no override, and its project settings say what it inherits.
    await expect(page.getByTestId("mcp-override-badge-pi-global:inherited-enabled")).toHaveCount(0);
    await page.getByTestId("mcp-folder-menu-pi-global:inherited").click();
    await page.getByTestId("mcp-folder-project-settings-pi-global:inherited").click();
    const panel = page.getByTestId("mcp-folder-project-panel");
    await expect(panel.getByRole("radio", { name: "Inherit (on)" })).toBeChecked({ timeout: 15_000 });

    // The panel's radios are hit through their labels (pinned by mcp-client-project-override F14): check the page alone.
    await panel.getByRole("button", { name: "Cancel" }).click();
    await expect(panel).toHaveCount(0);
    await assertHitAreas(page, '[data-testid="mcp-folder-page"]');
  });

  test("a 403 renders nothing but the not-allowed state, with no retry", async ({ page }) => {
    // Override the beforeEach route for this cwd only.
    await page.route("**/api/mcp-client/effective*", (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: "not-allowed", message: "cwd not allowed" }),
      }),
    );
    await page.setViewportSize({ width: 1280, height: 900 });
    await prepareShell(page);
    await page.goto(`/folder/${encodeURIComponent(FOLDER_CWD)}/mcp`);

    await expect(page.getByTestId("mcp-folder-not-allowed")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("mcp-folder-page").locator("[data-testid^='mcp-folder-row-']")).toHaveCount(0);
    await expect(page.getByTestId("mcp-folder-timeout-retry")).toHaveCount(0);
  });
});
