import { expect, test } from "./fixtures.js";
import { gotoDashboard } from "./helpers/index.js";
import { openSettings, railGotoPage } from "./helpers/settings-page.js";

// apple-tools plugin — activation UI + provisioning panel (L3).
//
// The docker harness is a LINUX host, so the apple-tools plugin reports
// `UNSUPPORTED_PLATFORM` and its declared requirement is unsatisfied:
//   - `paths: ["${imcpServerPath}"]` → resolves to the configSchema default
//     `/Applications/iMCP.app/Contents/MacOS/imcp-server`, which does not exist
// No plugin requires `pi-mcp-adapter` any more (pi's built-in MCP serves iMCP;
// see change migrate-mcp-to-pi-builtin). That makes the non-macOS + missing-requirement scenarios directly assertable
// here. Scenarios that require a PROVISIONED macOS host (#F6, #F7, #F9, #F10,
// #F11, #X9) are manual-only — the harness has no mock seam for provisioning
// state. Their invariants are pinned at L1 instead (mcp-config/doctor tests).
// See test-plan.md §"Implementation amendment — L3 disposition".
//
// See change: add-apple-tools-imcp-plugin.

const IMCP_DEFAULT_PATH = "/Applications/iMCP.app/Contents/MacOS/imcp-server";

/** Add-ons → Needs attention: the row of every add-on that is on but cannot work yet, naming what is missing. */
async function openNeedsAttention(page: import("@playwright/test").Page) {
  await gotoDashboard(page);
  await openSettings(page);
  await railGotoPage(page, "add-ons");
  await page.getByTestId("addons-tab-issues").click();
  const row = page.getByTestId("addons-issue-plugin-apple-tools");
  await expect(row).toBeVisible({ timeout: 30_000 });
  return row;
}

/** Add-ons → Installed: the add-on's row (switch, pills, ⋮ menu). */
async function openInstalledRow(page: import("@playwright/test").Page) {
  await gotoDashboard(page);
  await openSettings(page);
  await railGotoPage(page, "add-ons");
  const row = page.getByTestId("addon-row-plugin:apple-tools");
  await expect(row).toBeVisible({ timeout: 30_000 });
  return row;
}

/** The row's ⋮ → Settings opens the add-on's own page. */
async function openOwnSettings(page: import("@playwright/test").Page) {
  const row = await openInstalledRow(page);
  await row.getByTestId("addon-menu-plugin:apple-tools").click();
  await page.getByRole("menuitem", { name: "Settings", exact: true }).click();
  const host = page.getByTestId("plugin-settings-page-apple-tools");
  await expect(host).toBeVisible({ timeout: 15_000 });
  return host;
}

test.describe("apple-tools — missing-requirement surfacing", () => {
  test("#F1: an unsatisfied paths requirement renders a warning pill naming it", async ({
    page,
  }) => {
    const row = await openNeedsAttention(page);

    // The block is NOT empty — the regression guard for the three-category bug
    // (an unsatisfied `paths` entry passed the guard and rendered nothing).
    const pathPill = row.getByTestId(`missing-path-${IMCP_DEFAULT_PATH}`);
    await expect(pathPill).toBeVisible({ timeout: 30_000 });
    await expect(pathPill).toContainText(IMCP_DEFAULT_PATH);
  });

  test("#F2: a paths requirement offers NO inline [Install] button", async ({ page }) => {
    await openNeedsAttention(page);
    await expect(page.getByTestId(`missing-path-${IMCP_DEFAULT_PATH}`)).toBeVisible({
      timeout: 30_000,
    });

    // A path has no package source, so neither install affordance may appear.
    await expect(page.getByTestId(`install-piExtension-${IMCP_DEFAULT_PATH}`)).toHaveCount(0);
    await expect(page.getByTestId(`install-path-${IMCP_DEFAULT_PATH}`)).toHaveCount(0);
  });

  test("#F3: no plugin row asks for pi-mcp-adapter (built-in MCP only)", async ({ page }) => {
    await openNeedsAttention(page);
    await expect(page.getByTestId(`missing-path-${IMCP_DEFAULT_PATH}`)).toBeVisible({
      timeout: 30_000,
    });
    // An installed adapter would DISABLE pi's built-in MCP, so nothing may
    // offer to install it. See change: migrate-mcp-to-pi-builtin.
    await expect(page.getByTestId("missing-piExtension-pi-mcp-adapter")).toHaveCount(0);
    await expect(page.getByTestId("install-piExtension-pi-mcp-adapter")).toHaveCount(0);
  });
});

test.describe("apple-tools — settings panel", () => {
  test("#F4: the settings section renders on the plugin's OWN settings page", async ({
    page,
  }) => {
    // The row's menu navigates to the plugin's page (`/settings/plugins/<id>`);
    // settings are never rendered inline in the list.
    await openInstalledRow(page);
    await expect(page.getByTestId("apple-tools-settings")).toHaveCount(0);
    const host = await openOwnSettings(page);
    await expect(host.getByTestId("apple-tools-settings")).toBeVisible({ timeout: 15_000 });

    // Containment IS the invariant: exactly one instance, inside this plugin's
    // own page host — never leaking onto another plugin's page or the index.
    await expect(page.getByTestId("apple-tools-settings")).toHaveCount(1);
    await expect(page).toHaveURL(/\/settings\/plugins\/apple-tools$/);

    // Back to the index: the section must not render there.
    await railGotoPage(page, "add-ons");
    await expect(page.getByTestId("addon-row-plugin:apple-tools")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("apple-tools-settings")).toHaveCount(0);
  });

  test("#F8: on a non-macOS host the panel is inert — no [Run installer]", async ({ page }) => {
    await openOwnSettings(page);

    const panel = page.getByTestId("apple-tools-settings");
    await expect(panel).toBeVisible({ timeout: 15_000 });

    // The harness is Linux → unsupported-platform readout, installer withheld.
    await expect(page.getByTestId("apple-tools-unsupported")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("apple-tools-run-installer")).toHaveCount(0);

    // #F9 (partial): no control purports to toggle an individual Apple service.
    // All seven reachable services — omitting any would let a prohibited toggle
    // for it slip through this scenario.
    for (const svc of [
      "Calendar",
      "Contacts",
      "Location",
      "Maps",
      "Messages",
      "Reminders",
      "Weather",
    ]) {
      await expect(panel.getByRole("checkbox", { name: new RegExp(svc, "i") })).toHaveCount(0);
    }
  });

  test("#F5: toggling the plugin off raises the restart-required banner", async ({ page }) => {
    await openOwnSettings(page);

    const toggle = page.getByTestId("plugin-page-toggle-apple-tools");
    await expect(toggle).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });
    try {
      await toggle.click();

      // Toggling returns `restartRequired`: the claim is filtered only after a
      // server restart, so the notice — not an immediate unmount — is the
      // observable. See test-plan.md §Implementation amendment.
      await expect(page.getByTestId("plugin-page-restart-required")).toContainText(/after a server restart/i, {
        timeout: 15_000,
      });
      await expect(toggle).toHaveAttribute("aria-checked", "false");
    } finally {
      // Restore state for suite independence.
      await page.request.post("/api/plugins/apple-tools/toggle", { data: { enabled: true } });
    }
  });
});
