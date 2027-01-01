import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, spawnFreshGitSession } from "./helpers/index.js";

/**
 * L3 — the roles plugin declares `placement: embed` on Default model & roles, so its editor is the
 * Roles section of that page (like any other embedding plugin); `/settings/plugins/roles` redirects
 * there. Covers test-plan rows F11–F13 of change promote-model-roles-settings, as reworked by
 * settings-plugin-page-placement-seam.
 *
 * Harness glue from `plugin-settings-pages.spec.ts` (rail navigation) and
 * `roles-custom.spec.ts`. Since extract-roles-from-core (P6) the roles list loads
 * session-less (`GET /api/plugins/roles/feed`) and role writes go over the roles
 * plugin REST routes; only the MODEL CATALOGUE a picker lists still reaches the
 * browser through a live session, so only tests that pick a model spawn one. The
 * port comes from `.pi-test-harness.json` via the Playwright baseURL — never
 * hardcode :18000.
 */

const ROLE = "e2e-role";

async function gotoSettings(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

test.describe("Model roles promotion (L3)", () => {
  test("F11: desktop — Models is first; Roles is a section of Default model & roles; the old URL lands there", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    // Session-less: the role rows come from the plugin's feed route; no session is spawned.
    await gotoDashboard(page);
    await gotoSettings(page, "/settings");
    const rail = page.getByTestId("settings-nav-rail");

    const firstGroup = rail.locator("[data-testid^='settings-nav-group-']").first();
    await expect(firstGroup).toHaveAttribute("data-testid", "settings-nav-group-models");
    await expect(rail.getByTestId("settings-nav-group-label-models")).toHaveText(/Models/i);
    // Embedded: no rail entry of its own.
    await expect(rail.getByTestId("nav-promoted-roles")).toHaveCount(0);
    await expect(rail.getByTestId("nav-plugin-roles")).toHaveCount(0);

    await rail.getByTestId("nav-default-model").click();
    await expect(page).toHaveURL(/\/settings\/default-model$/);
    await expect(page.getByTestId("embedded-plugin-roles")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("roles-row-planning")).toBeVisible({ timeout: 30_000 });

    await page.goto("/settings/plugins/roles");
    await expect(page).toHaveURL(/\/settings\/default-model$/, { timeout: 20_000 });
    await expect(page.getByTestId("embedded-plugin-roles")).toBeVisible({ timeout: 20_000 });
  });

  test("F12: mobile — the grouped list starts with Providers, Default model & roles; no Model roles row", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await gotoDashboard(page);
    // A phone opens /settings on the grouped list, a page of its own (no rail beside the content).
    await page.goto("/settings");
    const list = page.getByTestId("settings-phone-list");
    await expect(list).toBeVisible({ timeout: 20_000 });
    const entries = list.getByTestId("phone-settings-group-models").locator('[data-testid^="phone-settings-row-"]');
    await expect(entries.nth(0)).toHaveText(/Providers/);
    await expect(entries.nth(1)).toHaveText(/Default model/);
    await expect(list.locator('[data-testid^="phone-settings-group-"]').first()).toHaveAttribute("data-testid", "phone-settings-group-models");
    await expect(list.getByText("Model roles")).toHaveCount(0);
  });

  test("F13: a role edit marks Default model & roles dirty in the Save Bar and persists", async ({ page }) => {
    test.setTimeout(180_000);
    page.on("dialog", (d) => d.accept());
    // A live session carries the model catalogue the picker lists; the Save is a session-less REST batch.
    await spawnFreshGitSession(page);
    await gotoSettings(page, "/settings/plugins/roles");
    await expect(page.getByTestId("roles-group-custom")).toBeVisible({ timeout: 30_000 });

    // Start clean: a leftover role from an aborted run would make the add a no-op.
    const leftover = page.getByTestId(`roles-row-${ROLE}-remove`);
    if (await leftover.isVisible()) await leftover.click();
    await expect(page.getByTestId(`roles-row-${ROLE}`)).toHaveCount(0);

    try {
      await page.getByTestId("roles-add-custom").click();
      await page.getByTestId("roles-add-custom-input").fill(ROLE);
      await page.getByTestId("roles-add-custom-confirm").click();
      const picker = page.getByTestId("roles-model-picker");
      await expect(picker).toBeVisible({ timeout: 15_000 });
      await picker.getByTestId("model-selector-button").first().click();
      const row = page.getByTestId("model-row").first();
      await expect(row).toBeVisible({ timeout: 15_000 });
      await row.click();
      // The exact ref that Save will persist ("saves <provider>/<id>[:level]").
      const echo = page.getByTestId("roles-ref-echo");
      await expect(echo).not.toHaveText(/—\s*$/);
      const stagedRef = ((await echo.textContent()) ?? "").trim();

      // The embedded section's edit counts toward its host page (Default model & roles).
      await expect(page.getByTestId("settings-save-bar")).toBeVisible();
      await expect(page.getByTestId("settings-nav-rail").getByTestId("nav-dirty-default-model")).toBeVisible();

      await page.getByTestId("save-btn").click();
      await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });

      await page.reload();
      const pill = page.getByTestId(`roles-row-${ROLE}`);
      await expect(pill).toBeVisible({ timeout: 30_000 });
      await expect(pill).not.toContainText("No model assigned");
      // Persisted value == the staged one, not merely "some model".
      await pill.click();
      await expect(page.getByTestId("roles-ref-echo")).toHaveText(stagedRef);
    } finally {
      // Leave the shared container's providers.json as we found it.
      const remove = page.getByTestId(`roles-row-${ROLE}-remove`);
      if (await remove.isVisible().catch(() => false)) await remove.click();
    }
  });
  // change: default-model-follows-role (test-plan #F9). A preset Load moves the
  // role default's resolution; the Settings hint follows, config keeps @role.
  test("F9: loading another preset moves the Default model selector's role display; no follow hint; config keeps @role", async ({ page }) => {
    test.setTimeout(300_000);
    page.on("dialog", (d) => d.accept());
    const DROLE = "e2e-default";
    const PA = "e2e-dm-a";
    const PB = "e2e-dm-b";
    await spawnFreshGitSession(page);
    const original = ((await (await page.request.get("/api/config")).json()) as { data?: { defaultModel?: string; defaultThinkingLevel?: string } }).data;
    const echoModel = (echo: string) => (echo.split(/\s+/).find((t) => t.includes("/")) ?? echo).replace(/:(off|minimal|low|medium|high|xhigh|max)$/, "");

    // Edits land on the VIEWED preset tab (settings-hotfix D3): pass `tab` to view another preset.
    const assign = async (which: "first" | "last", tab?: string): Promise<string> => {
      await gotoSettings(page, "/settings/plugins/roles");
      await expect(page.getByTestId("roles-group-custom")).toBeVisible({ timeout: 30_000 });
      if (tab) await page.getByTestId(`roles-preset-tab-${tab}`).click();
      if (!(await page.getByTestId(`roles-row-${DROLE}`).isVisible())) {
        await page.getByTestId("roles-add-custom").click();
        await page.getByTestId("roles-add-custom-input").fill(DROLE);
        await page.getByTestId("roles-add-custom-confirm").click();
      } else {
        await page.getByTestId(`roles-row-${DROLE}`).click();
      }
      const picker = page.getByTestId("roles-model-picker");
      await expect(picker).toBeVisible({ timeout: 15_000 });
      await picker.getByTestId("model-selector-button").first().click();
      const rows = page.getByTestId("model-row");
      await expect(rows.first()).toBeVisible({ timeout: 15_000 });
      await (which === "first" ? rows.first() : rows.last()).click();
      const ref = echoModel(((await page.getByTestId("roles-ref-echo").textContent()) ?? "").trim());
      await page.getByTestId("save-btn").click();
      await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });
      return ref;
    };
    const savePreset = async (name: string) => {
      // `+` copies the viewed preset and selects the new tab; activation is "Use this preset".
      await page.getByTestId("roles-preset-new").click();
      await page.getByTestId("roles-preset-name-input").fill(name);
      await page.getByTestId("roles-preset-save-confirm").click();
      await expect(page.getByTestId(`roles-preset-tab-${name}`)).toBeVisible({ timeout: 15_000 });
    };
    const usePreset = async (name: string) => {
      await page.getByTestId(`roles-preset-tab-${name}`).click();
      await page.getByTestId("roles-preset-use").click();
    };

    try {
      const a = await assign("first");
      await savePreset(PA);
      await savePreset(PB); // copy of PA (still model `a`)
      const b = await assign("last", PB); // edits stay in PB
      test.skip(a === b, "harness catalogue has a single model — cannot observe a change");

      await usePreset(PA);
      const put = await page.request.put("/api/config", { data: { defaultModel: `@${DROLE}`, defaultThinkingLevel: "" } });
      expect(put.ok()).toBeTruthy();

      await usePreset(PB);
      await expect
        .poll(async () => {
          const r = (await (await page.request.get("/api/roles")).json()) as { data?: Array<{ preset: string | null; active?: boolean }> };
          return r.data?.find((g) => g.preset !== null && g.active)?.preset;
        }, { timeout: 15_000 })
        .toBe(PB);

      // settings-hotfix item 9: no follow hint; the Default model selector's role-ref display (role + the model it
      // resolves to) is the only statement of what the role resolves to, and it moves with the preset.
      await gotoSettings(page, "/settings/default-model");
      const row = page.getByTestId("default-model");
      await expect(row).toContainText(DROLE, { timeout: 20_000 });
      await expect(row).toContainText(b.slice(b.indexOf("/") + 1), { timeout: 20_000 });
      await expect(page.getByTestId("default-model-follows")).toHaveCount(0);
      await expect(page.getByTestId("default-model-card")).not.toContainText(/Follows|Switching preset/);
      const cfg = (await (await page.request.get("/api/config")).json()) as { data?: { defaultModel?: string } };
      expect(cfg.data?.defaultModel).toBe(`@${DROLE}`);
    } finally {
      await page.request.put("/api/config", {
        data: { defaultModel: original?.defaultModel ?? "", defaultThinkingLevel: original?.defaultThinkingLevel ?? "" },
      });
      await gotoSettings(page, "/settings/plugins/roles").catch(() => {});
      for (const name of [PA, PB]) {
        const tab = page.getByTestId(`roles-preset-tab-${name}`);
        if (!(await tab.isVisible().catch(() => false))) continue;
        await tab.click();
        await page.getByTestId(`roles-preset-delete-${name}`).click();
      }
      const remove = page.getByTestId(`roles-row-${DROLE}-remove`);
      if (await remove.isVisible().catch(() => false)) await remove.click();
    }
  });
});
