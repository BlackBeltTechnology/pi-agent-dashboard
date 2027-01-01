import { type APIRequestContext, expect, type Page, test } from "./fixtures.js";
import {
  accountRow,
  addOwnClient,
  collectConsoleErrors,
  containerId,
  googleState,
  openGoogleSettings,
  resetGoogle,
  seedAccount,
  seedLocalBuiltinAccount,
} from "./helpers/google-connect.js";
import { gotoDashboard } from "./helpers/index.js";
import { railGotoPage, routeRequirementsMet } from "./helpers/settings-page.js";

/**
 * L3 browser behaviour for the per-plugin settings pages (change:
 * plugin-settings-pages). Covers test-plan rows F1-F14 and X1-X5, X7.
 *
 * Fixture states the harness seeds for us (docker/test-entrypoint.sh, gated on
 * PI_E2E_SEED):
 *   e2e-broken     server entry throws  -> status.error       (row X1)
 *   e2e-needs-req  absent pi extension  -> missingRequirements (row X2)
 * Enable/disable states are driven through the real `POST /api/plugins/:id/
 * toggle` route rather than a stubbed store, so the specs exercise the same
 * path the UI does.
 *
 * `hermes-memory` is the dirty-state vehicle: it is the plugin whose settings
 * body this change re-homed onto the global Save Bar (its own `position: fixed`
 * footer was deleted), so its edits are the honest test of host-owned save. Its
 * extension is not installed in the harness, and the host keeps an add-on's fields
 * out of the page until its requirement is met, so the requirement is reported met
 * (`routeRequirementsMet`). `e2e-needs-req` keeps its real, unmet one.
 *
 * The plugin list itself is Settings → Extend › Add-ons (`/settings/plugins`
 * redirects there); the add-on pages sit in the rail's "Add-on settings" group.
 */

const DIRTY_PLUGIN = "hermes-memory";
const DIRTY_FIELD = "hermes-input-memoryCharLimit";

async function setPluginEnabled(request: APIRequestContext, id: string, enabled: boolean) {
  const res = await request.post(`/api/plugins/${id}/toggle`, { data: { enabled } });
  expect(res.ok(), `toggle ${id} -> ${enabled}`).toBe(true);
}

/** Hard-navigate (full document load) and wait for the rail. */
async function gotoSettings(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

/**
 * Click a PLUGIN child in the rail. Targeted by testid, not accessible name:
 * the child's name includes its status-dot text equivalent ("loaded Hermes
 * Memory"), so a name match would be brittle.
 */
async function railGotoPlugin(page: Page, id: string) {
  await page.getByTestId("settings-nav-rail").getByTestId(`nav-plugin-${id}`).click();
}

/**
 * Dirty a BUILT-IN page. Uses the Developer page's `Rebuild when pi reloads`
 * switch: flipping it is always an edit regardless of the persisted value (so
 * a spec that Saves cannot make a later spec's edit a silent no-op), and
 * committing it has no effect on the running harness — unlike the Server page's
 * HTTP port, which a Save would rebind on the next restart.
 */
async function dirtyBuiltInPage(page: Page) {
  await gotoSettings(page, "/settings/developer");
  const toggle = page.getByTestId("settings-content").getByRole("switch", { name: "Rebuild when pi reloads", exact: true });
  await expect(toggle).toBeVisible({ timeout: 20_000 });
  await toggle.click();
  await expect(page.getByTestId("settings-save-bar")).toBeVisible();
}

/** Put the hermes-memory page into a dirty state and return to a stable point. */
async function dirtyPluginPage(page: Page, { navigate = true } = {}): Promise<string> {
  if (navigate) await gotoSettings(page, `/settings/plugins/${DIRTY_PLUGIN}`);
  // Wait for the plugin BODY to mount before touching its DOM: the settings
  // form is fetched, so the <details> groups do not exist on first paint.
  await expect(page.getByTestId("hermes-file-path")).toBeVisible({ timeout: 30_000 });
  await page.evaluate(() => {
    for (const d of Array.from(document.querySelectorAll("details"))) d.open = true;
  });
  const input = page.getByTestId(DIRTY_FIELD);
  await expect(input).toBeVisible({ timeout: 20_000 });
  // Derive the edit from the CURRENT value: a fixed literal stops being an
  // edit once an earlier spec's Save has persisted it, and the page would
  // silently never go dirty.
  const current = Number((await input.inputValue()) || "0");
  const next = String(current + 1);
  await input.fill(next);
  await input.blur();
  await expect(page.getByTestId("settings-save-bar")).toBeVisible();
  return next;
}

test.describe("plugin settings pages (L3)", () => {
  test.beforeEach(async ({ page }) => {
    // The rail's plugin children are collapsed by default since
    // addons-hub-declutter; these specs address them directly, so open the
    // group through its persisted preference.
    await page.addInitScript(() => localStorage.setItem("dashboard:settings-plugins-expanded", "true"));
    await routeRequirementsMet(page, DIRTY_PLUGIN);
    // Mount the shell once so the first-launch preset modal is auto-dismissed
    // by the shared handler before any settings interaction.
    await gotoDashboard(page);
  });

  test.afterEach(async ({ page }) => {
    // The toggles below make the page re-read the plugin list while it is being closed: stop
    // rewriting it first, or the in-flight handler fails the finished test.
    await page.unrouteAll({ behavior: "ignoreErrors" });
    // Leave every plugin enabled for the next spec regardless of failure point.
    // ASSERTED, not fire-and-forget: a silently-failed re-enable would leak a
    // disabled plugin into every later spec and surface as an unrelated failure.
    for (const id of ["subagents", "flows", "e2e-needs-req", "e2e-dependent", DIRTY_PLUGIN]) {
      await setPluginEnabled(page.request, id, true);
    }
  });

  // ── Routing + rail ────────────────────────────────────────────────────────

  // (test-plan #F5) — design D8a: exactly one active entry.
  // `flows`, not `roles`: roles is EMBEDDED on Default model & roles (placement embed), so it has no
  // rail entry (change: settings-plugin-page-placement-seam).
  test("a plugin page marks its nav child active, not the parent", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins/flows");
    const rail = page.getByTestId("settings-nav-rail");
    await expect(rail.getByTestId("nav-plugin-flows")).toHaveAttribute("aria-current", "page");
    await expect(rail.locator("[aria-current='page']")).toHaveCount(1);
  });

  // (test-plan #F6)
  test("the activation index marks the Add-ons entry active and no child", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins");
    const rail = page.getByTestId("settings-nav-rail");
    const active = rail.locator("[aria-current='page']");
    await expect(active).toHaveCount(1);
    await expect(active).toHaveAttribute("data-testid", "nav-add-ons");
    await expect(active).toHaveText(/^Add-ons/);
    await expect(rail.locator("[data-testid^='nav-plugin-'][aria-current='page']")).toHaveCount(0);
  });

  // (test-plan #F11) — a bookmarked plugin page used to bounce to General.
  test("a deep link survives a hard reload", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins/flows");
    await page.reload();
    await expect(page.getByTestId("plugin-settings-page-flows")).toBeVisible({ timeout: 20_000 });
    expect(new URL(page.url()).pathname).toBe("/settings/plugins/flows");
  });

  // (test-plan #F7)
  test("the rail drops a plugin child the moment it is disabled, with no reload", async ({
    page,
  }) => {
    await gotoSettings(page, "/settings/plugins");
    const rail = page.getByTestId("settings-nav-rail");
    await expect(rail.getByTestId("nav-plugin-flows")).toBeVisible();

    const before = page.url();
    await page.getByTestId("addon-switch-plugin:flows").click();

    await expect(rail.getByTestId("nav-plugin-flows")).toHaveCount(0, { timeout: 20_000 });
    // Same document — no navigation happened.
    expect(page.url()).toBe(before);
    expect(new URL(before).pathname).toBe("/settings/add-ons");
  });

  // (test-plan #X7)
  test("the rail survives a failing GET /api/plugins", async ({ page }) => {
    await page.route("**/api/plugins", (route) => route.fulfill({ status: 500, body: "{}" }));
    await gotoSettings(page, "/settings/general");
    const rail = page.getByTestId("settings-nav-rail");
    await expect(rail.getByRole("button", { name: /^Add-ons/ })).toBeVisible();
    await expect(rail.locator("[data-testid^='nav-plugin-']")).toHaveCount(0);
    // The rest of Settings still works.
    await railGotoPage(page, "server");
    await expect(page.getByTestId("settings-content")).toContainText("Web port");
  });

  // ── Page states ───────────────────────────────────────────────────────────

  // (test-plan #F1) — design D6: chrome only, plugin component never mounted.
  test("a disabled plugin's page is chrome-only with a re-enable affordance", async ({ page }) => {
    await setPluginEnabled(page.request, "subagents", false);
    await gotoSettings(page, "/settings/plugins/subagents");

    await expect(page.getByTestId("plugin-page-chrome")).toBeVisible();
    await expect(page.getByTestId("plugin-page-title")).toHaveText("Subagent Inspector");
    // Pill word "Off" (retro-ux-plugin-settings-wave-2 D5/A3, was "disabled").
    await expect(page.getByTestId("plugin-page-pill")).toHaveText("Off");
    await expect(page.getByTestId("plugin-page-disabled-notice")).toBeVisible();
    await expect(page.getByTestId("plugin-page-reenable-btn")).toBeVisible();
    // Absent from the rail, but the deep link still resolves (design D4).
    await expect(
      page.getByTestId("settings-nav-rail").getByTestId("nav-plugin-subagents"),
    ).toHaveCount(0);
  });

  // (test-plan #F2)
  test("disabling from the page collapses the body and keeps the chrome", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins/flows");
    await expect(page.getByTestId("plugin-settings-page-flows")).toBeVisible();
    await expect(page.getByTestId("plugin-page-disabled-notice")).toHaveCount(0);

    // `.click()`, not `.uncheck()`: the checkbox is controlled by the row's
    // enabled state, which only flips after the toggle round-trip — uncheck's
    // synchronous state assertion would fail on a correct implementation.
    await page.getByTestId("plugin-page-toggle-flows").click();

    await expect(page.getByTestId("plugin-page-disabled-notice")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("plugin-page-chrome")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/settings/plugins/flows");
  });

  // (test-plan #X1) — full error text, copy-on-click, chrome intact.
  test("a load error renders on the plugin's own page", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins/e2e-broken");
    // Pill word "Failed to load" (retro-ux-plugin-settings-wave-2 D5/A3, was "error").
    await expect(page.getByTestId("plugin-page-pill")).toHaveText("Failed to load");
    await expect(page.getByTestId("plugin-page-chrome")).toContainText("This plugin failed to load.");
    const block = page.getByTestId("plugin-status-error-e2e-broken");
    await expect(block).toBeVisible();
    await expect(block).toContainText("Bridge path conflict");
    await expect(page.getByTestId("plugin-status-error-e2e-broken-copy")).toBeVisible();
    // Membership keys on `enabled`, not `loaded` — the page is reachable from
    // the rail precisely because it failed (design D4).
    await expect(
      page.getByTestId("settings-nav-rail").getByTestId("nav-plugin-e2e-broken"),
    ).toBeVisible();
  });

  // (test-plan #X2) — spec plugin-settings-consistency "Needs-setup add-on pages show a setup card first".
  test("an unmet requirement renders a setup card on the plugin's page that names it", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins/e2e-needs-req");
    await expect(page.getByTestId("plugin-page-chrome")).toBeVisible();
    const card = page.getByTestId("needs-setup");
    await expect(card).toContainText("Not set up yet");
    await expect(card).toContainText("Needs pi-e2e-absent-extension.");
    await expect(page.getByTestId("collapsed-fields")).toBeVisible();
    await expect(page.getByTestId("plugin-page-body-e2e-needs-req")).toHaveCount(0);

    // The one action reveals the requirement with its own install affordance.
    await card.getByTestId("setup-btn").click();
    const missing = page.getByTestId("missing-piExtension-pi-e2e-absent-extension");
    await expect(missing).toBeVisible();
    await expect(missing).toContainText("requires pi extension");
  });

  // (test-plan #F12) — the activation index is a list, never a settings host.
  test("the activation index never renders settings inline", async ({ page }) => {
    await gotoSettings(page, "/settings/plugins");
    await expect(page.getByTestId("addon-switch-plugin:flows")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("plugin-page-chrome")).toHaveCount(0);
    await expect(page.locator("[data-testid^='plugin-page-body-']")).toHaveCount(0);

    await page.getByTestId("addon-menu-plugin:flows").click();
    await page.getByRole("menuitem", { name: "Settings", exact: true }).click();

    await expect(page.getByTestId("plugin-settings-page-flows")).toBeVisible({ timeout: 20_000 });
    expect(new URL(page.url()).pathname).toBe("/settings/plugins/flows");
  });

  // (test-plan #F13) — every monorepo claimant declares `tab: "general"`, so
  // General (now Appearance) is the highest-signal check that `tab` really is inert.
  test("General renders no plugin-contributed sections", async ({ page }) => {
    await gotoSettings(page, "/settings/general");
    const content = page.getByTestId("settings-content");
    await expect(content).toBeVisible();
    // Signature nodes of the plugins that used to land here via `tab: general`.
    await expect(content.getByTestId("hermes-file-path")).toHaveCount(0);
    await expect(content.getByTestId("roles-settings")).toHaveCount(0);
    await expect(content.getByTestId("plugin-page-chrome")).toHaveCount(0);
  });

  // (test-plan #F14) — HermesMemorySettings' `position: fixed` footer used to
  // overlay every settings page.
  test("no plugin renders a fixed bottom bar over the viewport", async ({ page }) => {
    for (const path of ["/settings/general", `/settings/plugins/${DIRTY_PLUGIN}`]) {
      await gotoSettings(page, path);
      const fixedBars = await page.evaluate(() => {
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        return Array.from(document.querySelectorAll("div")).filter((el) => {
          const s = getComputedStyle(el);
          if (s.position !== "fixed") return false;
          const r = el.getBoundingClientRect();
          // A bottom-anchored bar: touches the viewport floor, spans it wide,
          // and is short. Modal backdrops (full-height) are excluded by height.
          return r.height > 0 && r.height < 200 && r.bottom >= vh - 2 && r.width > vw / 2;
        }).length;
      });
      expect(fixedBars, `fixed bottom bars on ${path}`).toBe(0);
    }
  });

  // ── Save Bar attribution + guards ─────────────────────────────────────────

  // (test-plan #F8)
  test("a dirty plugin page shows its dirty dot on the child, not the parent", async ({ page }) => {
    await dirtyPluginPage(page);
    const rail = page.getByTestId("settings-nav-rail");
    await expect(rail.getByTestId(`nav-dirty-plugins/${DIRTY_PLUGIN}`)).toBeVisible();
    // Neither the `Add-ons` entry nor the (open) group heading inherits a child's dirt.
    await expect(rail.getByTestId("nav-add-ons")).toBeVisible();
    await expect(rail.getByTestId("nav-dirty-add-ons")).toHaveCount(0);
    await expect(rail.getByTestId("nav-dirty-addon-group")).toHaveCount(0);
  });

  // (test-plan #F9) — no cap on the page list; the plugin entry navigates.
  test("the Save Bar names every dirty page, plugin pages included", async ({ page }) => {
    // Dirty a built-in page first: its draft state lives in SettingsPanel and
    // survives the switch to the plugin page.
    await dirtyBuiltInPage(page);

    // In-document navigation — a reload would discard the built-in draft.
    await railGotoPlugin(page, DIRTY_PLUGIN);
    await dirtyPluginPage(page, { navigate: false });

    const bar = page.getByTestId("settings-save-bar");
    await expect(bar.getByTestId("save-bar-page-developer")).toBeVisible();
    const pluginEntry = bar.getByTestId(`save-bar-page-plugins/${DIRTY_PLUGIN}`);
    await expect(pluginEntry).toHaveText(/Add-on settings\s*›\s*Hermes Memory/);
    await expect(page.getByTestId("settings-dirty-page-count")).toHaveText("2");

    // The entry navigates. Leaving a DIRTY plugin page routes through the same
    // guard rail navigation uses (design D5a) — that is the correct path, not a
    // bypass, so resolve it and assert we land on the named page.
    await bar.getByTestId("save-bar-page-developer").click();
    await page.getByRole("button", { name: /discard/i }).last().click();
    await expect
      .poll(() => new URL(page.url()).pathname, { timeout: 10_000 })
      .toBe("/settings/developer");
  });

  // (test-plan #F10) — one Save, one fan-out; the contract is unchanged.
  test("a single Save commits both a built-in and a plugin page", async ({ page }) => {
    await dirtyBuiltInPage(page);
    await railGotoPlugin(page, DIRTY_PLUGIN);
    await dirtyPluginPage(page, { navigate: false });
    await expect(page.getByTestId("settings-dirty-page-count")).toHaveText("2");

    await page.getByTestId("save-btn").click();

    await expect(page.getByTestId("settings-save-bar")).toHaveCount(0, { timeout: 30_000 });
    await expect(page.getByTestId("settings-dirty-page-count")).toHaveCount(0);
  });

  // (test-plan #X3) — design D5a: plugin draft state dies on unmount, so
  // leaving a dirty plugin page MUST prompt.
  test("rail navigation prompts when leaving a dirty plugin page", async ({ page }) => {
    const edited = await dirtyPluginPage(page);

    await page.getByTestId("settings-nav-rail").getByTestId("nav-appearance").click();

    const dialog = page.getByRole("button", { name: /cancel/i });
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await dialog.click();
    // Cancel keeps the edits and the page.
    expect(new URL(page.url()).pathname).toBe(`/settings/plugins/${DIRTY_PLUGIN}`);
    await expect(page.getByTestId(DIRTY_FIELD)).toHaveValue(edited);
  });

  // (test-plan #X4) — the guard must NOT key off aggregate dirtiness, or
  // unsaved Server edits would block opening any other page.
  test("rail navigation does NOT prompt when only a built-in page is dirty", async ({ page }) => {
    await dirtyBuiltInPage(page);

    await railGotoPage(page, "appearance");

    await expect(page.getByTestId("unsaved-changes-dialog")).toHaveCount(0);
    expect(new URL(page.url()).pathname).toBe("/settings/appearance");
    // The edit and its indicator survive the switch.
    await expect(page.getByTestId("settings-save-bar")).toBeVisible();
    await expect(
      page.getByTestId("settings-nav-rail").getByTestId("nav-dirty-developer"),
    ).toBeVisible();
  });

  // A dependency cascade must be confirmable from the plugin page too: the
  // activation index also renders the dialog, but it is not on this route.
  test("the cascade confirm is reachable from the plugin page", async ({ page }) => {
    // `e2e-dependent` dependsOn `e2e-needs-req`, so disabling the dependency
    // cascades to it (harness fixture — no monorepo plugin declares dependsOn).
    await gotoSettings(page, "/settings/plugins/e2e-needs-req");
    await page.getByTestId("plugin-page-toggle-e2e-needs-req").click();
    await expect(page.getByTestId("plugins-cascade-dialog")).toBeVisible({ timeout: 10_000 });
    await page.getByTestId("plugins-cascade-cancel").click();
    await expect(page.getByTestId("plugins-cascade-dialog")).toHaveCount(0);
  });

  // The header's Back arrow is an exit from a plugin page (it replaced the page's own
  // back-to-index link), so it must hit the same guard rail navigation does — plugin
  // draft state dies on unmount.
  test("the Back affordance guards unsaved plugin edits", async ({ page }) => {
    const edited = await dirtyPluginPage(page);

    await page.getByTestId("settings-header").getByRole("button", { name: "Back", exact: true }).click();

    const cancel = page.getByRole("button", { name: /cancel/i });
    await expect(cancel).toBeVisible({ timeout: 10_000 });
    await cancel.click();
    expect(new URL(page.url()).pathname).toBe(`/settings/plugins/${DIRTY_PLUGIN}`);
    await expect(page.getByTestId(DIRTY_FIELD)).toHaveValue(edited);
  });

  // (test-plan #X5) — design Open Question 3: the confirm must resolve BEFORE
  // the rail drops the child, or a dirty source is filed under a page with no
  // nav entry.
  test("disabling a plugin from its dirty page confirms before the rail updates", async ({
    page,
  }) => {
    const edited = await dirtyPluginPage(page);
    const rail = page.getByTestId("settings-nav-rail");
    await expect(rail.getByTestId(`nav-plugin-${DIRTY_PLUGIN}`)).toBeVisible();

    await page.getByTestId(`plugin-page-toggle-${DIRTY_PLUGIN}`).click();

    // The confirm is up and the child is STILL in the rail.
    const cancel = page.getByRole("button", { name: /cancel/i });
    await expect(cancel).toBeVisible({ timeout: 10_000 });
    await expect(rail.getByTestId(`nav-plugin-${DIRTY_PLUGIN}`)).toBeVisible();

    await cancel.click();
    // Cancelling leaves the plugin enabled and the edits intact.
    await expect(rail.getByTestId(`nav-plugin-${DIRTY_PLUGIN}`)).toBeVisible();
    await expect(page.getByTestId(DIRTY_FIELD)).toHaveValue(edited);
  });
});

/**
 * L3 — Settings → Google accounts (change: add-google-connect; test-plan #B65, #B52, #B103). Real server, real
 * client, in-container fake Google. The harness browser is a REMOTE peer, so the built-in app on offer is the
 * `builtin-remote` placeholder (`PI_E2E_GOOGLE_BUILTIN=1`, docker/test-up.sh).
 */
test.describe("google accounts settings (L3)", () => {
  let cid = "";
  test.beforeAll(() => {
    cid = containerId(); // lazily: `playwright test --list` loads this file without a harness
  });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("dashboard:settings-plugins-expanded", "true"));
    await gotoDashboard(page);
    await resetGoogle(page.request, cid);
  });

  test.afterEach(async ({ page }) => {
    await resetGoogle(page.request, cid);
  });

  // (test-plan #B65) — the page renders what `GET state` says.
  test("B65: Settings → Google accounts lists both seeded accounts and matches GET /state", async ({ page }) => {
    const client = await addOwnClient(page.request);
    await seedAccount(page.request, cid, "one@fake.test", client);
    await seedAccount(page.request, cid, "two@fake.test", client);
    const errors = collectConsoleErrors(page);

    await openGoogleSettings(page);
    await expect(page.getByTestId("google-accounts")).toBeVisible();
    const rows = page.getByTestId("google-account-row");
    await expect(rows).toHaveCount(2);
    await expect(accountRow(page, "one@fake.test")).toBeVisible();
    await expect(accountRow(page, "two@fake.test")).toBeVisible();

    const state = await googleState(page.request);
    expect(state.accounts.map((a) => a.email).sort()).toEqual(["one@fake.test", "two@fake.test"]);
    const shown = await rows.evaluateAll((els) => els.map((e) => e.getAttribute("data-email")).sort());
    expect(shown).toEqual(state.accounts.map((a) => a.email).sort());
    expect(errors, errors.join("\n")).toEqual([]);
  });

  // (test-plan #A50) — "Connect another Google account" with the built-in app. The harness browser is a REMOTE
  // peer (the remote built-in cannot offer Gmail and no click path reaches a local connect), so the dialog click
  // path is L1 (connect-dialog.test.tsx #A50). Here the connect is driven through the LOCAL-peer API from inside the
  // container (what a local browser's dialog would POST), then the rendered accounts page is asserted.
  test("A50: a third built-in account (Gmail read + Drive files) joins two others and is listed; no email or client field", async ({ page }) => {
    await seedLocalBuiltinAccount(page.request, cid, "one@fake.test");
    await seedLocalBuiltinAccount(page.request, cid, "two@fake.test");
    await seedLocalBuiltinAccount(page.request, cid, "someone@gmail.com", { gmail: { level: "readonly" }, drive: { level: "files" } });
    const errors = collectConsoleErrors(page);

    await openGoogleSettings(page);
    await expect(page.getByTestId("google-account-row")).toHaveCount(3);
    const third = accountRow(page, "someone@gmail.com");
    await expect(third).toBeVisible();
    await third.getByTestId("google-account-toggle").click();
    await expect(third.getByTestId("google-level-gmail")).toHaveValue("readonly");
    await expect(third.getByTestId("google-level-drive")).toHaveValue("files");
    await expect(third.getByTestId("google-level-calendar")).toHaveValue("off");
    const state = await googleState(page.request);
    expect(state.accounts.map((a) => a.email).sort()).toEqual(["one@fake.test", "someone@gmail.com", "two@fake.test"]);

    // The dialog never asks who: no email field, no client selector (no organisation client exists here).
    await page.getByTestId("google-connect").click();
    const dialog = page.getByTestId("google-connect-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByTestId("google-work-email")).toHaveCount(0);
    await expect(dialog.getByTestId("google-signin-with")).toHaveCount(0);
    await expect(dialog.locator('input[type="email"], input[type="text"], select')).toHaveCount(0);
    expect(errors, errors.join("\n")).toEqual([]);
  });

  // (test-plan #B52) — disclosure lines + privacy link are reachable without a mouse and never collapsed.
  test("B52: the data-use lines are visible, the privacy link is keyboard-reachable and opens noopener", async ({ page }) => {
    await openGoogleSettings(page);
    await page.getByTestId("google-connect").click();
    const dialog = page.getByTestId("google-connect-dialog");
    await expect(dialog).toBeVisible();

    const disclosure = dialog.getByTestId("google-disclosure");
    await expect(disclosure).toBeVisible();
    for (const n of [1, 2, 3]) await expect(dialog.getByTestId(`google-disclosure-line-${n}`)).toBeVisible();
    // Not inside a collapsed element: no `aria-expanded="false"` ancestor and no closed <details>.
    expect(await disclosure.evaluate((el) => el.closest('[aria-expanded="false"], details:not([open])') === null)).toBe(true);

    const link = dialog.getByTestId("google-privacy-link");
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);
    await expect(link).toHaveAccessibleName(/privacy/i);
    // Keyboard reachability: Tab from the top of the dialog reaches the link (real key presses, no pointer).
    await dialog.getByRole("button", { name: /close/i }).first().focus();
    let reached = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await page.keyboard.press("Tab");
      reached = await link.evaluate((el) => el === document.activeElement);
    }
    expect(reached).toBe(true);
  });

  // (test-plan #B103) — visible focus + theme tokens in both themes.
  for (const theme of ["light", "dark"] as const) {
    test(`B103: every control shows a visible focus indicator and token colours (${theme})`, async ({ page }) => {
      const client = await addOwnClient(page.request);
      await seedAccount(page.request, cid, "focus@fake.test", client);
      await page.addInitScript((t) => localStorage.setItem("dashboard:theme", t), theme);
      await openGoogleSettings(page);
      expect(await page.evaluate(() => document.documentElement.getAttribute("data-theme") ?? "dark")).toBe(theme);

      const section = page.getByTestId("google-settings");
      // The account card is a fold-out: open it so its level selects and filter checkbox are part of the walk.
      await accountRow(page, "focus@fake.test").getByTestId("google-account-toggle").click();
      await expect(section.getByTestId("google-level-calendar")).toBeVisible();
      // Walk the section with the keyboard (real Tab presses, so :focus-visible applies) and measure each stop.
      const first = section.locator("button:visible, select:visible, input:visible, a[href]:visible").first();
      await first.focus();
      // A scripted focus() after a mouse click is not :focus-visible; switch to keyboard modality first.
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      const seen = new Set<string>();
      const bad: string[] = [];
      for (let i = 0; i < 60; i++) {
        const r = await page.evaluate(() => {
          const el = document.activeElement as HTMLElement | null;
          const sec = document.querySelector('[data-testid="google-settings"]');
          if (!el || !sec || !sec.contains(el)) return null;
          const s = getComputedStyle(el);
          const bg = (() => {
            for (let e: Element | null = el; e; e = e.parentElement) {
              const b = getComputedStyle(e).backgroundColor;
              if (b !== "rgba(0, 0, 0, 0)" && b !== "transparent") return b;
            }
            return "rgb(255, 255, 255)";
          })();
          const path: string[] = [];
          for (let e: Element | null = el; e && e !== sec; e = e.parentElement) path.unshift(`${e.tagName}${e.getAttribute("data-testid") ? `[${e.getAttribute("data-testid")}]` : ""}`);
          return {
            id: path.join(">") + (el.getAttribute("aria-label") ?? el.textContent?.slice(0, 20) ?? ""),
            ring: (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none",
            fg: s.color,
            bg,
          };
        });
        if (r === null) {
          if (i === 0) await page.keyboard.press("Tab");
          else break;
          continue;
        }
        if (!seen.has(r.id)) {
          seen.add(r.id);
          if (!r.ring) bad.push(`${r.id}: no focus ring`);
          if (r.fg === r.bg) bad.push(`${r.id}: text colour equals its background (${r.fg})`);
        }
        await page.keyboard.press("Tab");
      }
      expect(seen.size).toBeGreaterThan(4);
      expect(bad, bad.join("\n")).toEqual([]);

      // Computed text colours are the theme tokens, not literals.
      const tokens = await page.evaluate(() => {
        const probe = (v: string) => {
          const d = document.createElement("span");
          d.style.color = `var(${v})`;
          document.body.appendChild(d);
          const c = getComputedStyle(d).color;
          d.remove();
          return c;
        };
        const title = document.getElementById("google-settings-title");
        return { title: title ? getComputedStyle(title).color : null, primary: probe("--text-primary") };
      });
      expect(tokens.title).toBe(tokens.primary);
    });
  }
});
