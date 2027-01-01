import { expect, type Page, test } from "./fixtures.js";
import { containerRepoPath } from "./helpers/container-proc.js";
import { openProvidersSettings } from "./helpers/index.js";

/**
 * L3: every package provider registration kind shows up and sets up as it should, end to end (change:
 * package-provider-setup, test-plan #F23–#F29). Real server, real pi loader, no staged routes: the fixture
 * package `fixtures/pi-provider-kinds` registers one provider per kind (ids `kind-…`, K15 as the built-in
 * name `openai`) and is installed globally by absolute path, like `package-providers-install.spec.ts`.
 * The harness exports none of the `KIND_*` / `VARS_*` variables, so every `$NAME` kind starts not set up.
 *
 * Run: PW_E2E_USE_RUNNING=1 PW_E2E_PORT=$(jq -r .dashboardPort .pi-test-harness.json) npx playwright test package-provider-kinds
 */

const SOURCE = containerRepoPath("tests/e2e/fixtures/pi-provider-kinds");

test.describe.configure({ mode: "serial" });

test.describe("package provider kinds — Settings ▸ Providers (L3)", () => {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(240_000); // a global package install + load run
    const res = await request.post("/api/packages/install", { data: { source: SOURCE, scope: "global" } });
    expect(res.status()).toBe(202);
    await expect
      .poll(
        async () =>
          ((await (await request.get("/api/package-providers")).json()) as { providers: Array<{ id: string }> }).providers.map((p) => p.id),
        { timeout: 200_000, intervals: [1_000] },
      )
      .toEqual(expect.arrayContaining(["kind-lit-key", "kind-vars", "kind-oauth-only", "kind-native-prompts", "openai"]));
  });

  test.afterAll(async ({ request }) => {
    for (const id of ["kind-vars", "kind-oauth-only", "kind-native-prompts"]) {
      await request.delete(`/api/package-providers/${id}/credential`).catch(() => {});
    }
    test.setTimeout(240_000);
    const rm = await request.post("/api/packages/remove", { data: { source: SOURCE, scope: "global" } }).catch(() => undefined);
    // The remove answers 202 before the operation ends: wait until the providers are gone so the next suite's
    // package operation does not meet a busy package manager (409).
    if (rm?.status() === 202) {
      await expect
        .poll(
          async () =>
            ((await (await request.get("/api/package-providers")).json()) as { providers: Array<{ id: string }> }).providers.some((p) =>
              p.id.startsWith("kind-"),
            ),
          { timeout: 200_000, intervals: [1_000] },
        )
        .toBe(false);
    }
  });

  const row = (page: Page, id: string) => page.locator(`[data-testid="package-provider-row"][data-row-id="${id}"]`);
  const dialog = (page: Page) => page.getByRole("dialog");

  async function openRows(page: Page) {
    await openProvidersSettings(page);
    await expect(page.getByTestId("package-providers-section")).toBeVisible({ timeout: 30_000 });
    await expect(row(page, "kind-lit-key")).toBeVisible({ timeout: 30_000 });
  }

  test("#F23 every kind shows up as it should", async ({ page }) => {
    await openRows(page);
    for (const id of ["kind-lit-key", "kind-esc-key", "kind-leaky"]) {
      await expect(row(page, id).getByTestId("package-provider-pill"), id).toContainText(/\d+ models?/);
      await expect(row(page, id).getByTestId("package-provider-edit"), id).toBeVisible();
    }
    for (const id of [
      "kind-env-key",
      "kind-vars",
      "kind-tmpl",
      "kind-oauth-only",
      "kind-oauth-key",
      "kind-native-prompts",
      "kind-media",
      "kind-refreshing",
      "kind-bare",
      "kind-foo-api",
    ]) {
      await expect(row(page, id).getByTestId("package-provider-pill"), id).toContainText("Not set up");
      await expect(row(page, id).getByTestId("package-provider-needs-setup"), id).toBeVisible();
    }
    await expect(row(page, "kind-native-ambient").getByTestId("package-provider-host-guidance")).toBeVisible();
    await expect(row(page, "kind-native-ambient").getByTestId("package-provider-needs-setup")).toHaveCount(0);
    await expect(row(page, "kind-cmd-key").getByTestId("package-provider-pill")).toContainText("Sessions only");
    await expect(row(page, "kind-cmd-key").getByTestId("package-provider-needs-setup")).toHaveCount(0);
    await expect(row(page, "openai").getByTestId("package-provider-pill")).toContainText("Name taken");
    await expect(row(page, "openai").getByTestId("package-provider-needs-setup")).toHaveCount(0);
  });

  test("#F24 Needs setup opens the right pane per kind", async ({ page }) => {
    await openRows(page);
    for (const id of ["kind-env-key", "kind-bare"]) {
      await row(page, id).getByTestId("package-provider-needs-setup").click();
      await expect(dialog(page).getByTestId("env-api-key"), id).toBeVisible();
      await page.keyboard.press("Escape");
    }
    for (const id of ["kind-oauth-key", "kind-foo-api"]) {
      await row(page, id).getByTestId("package-provider-needs-setup").click();
      await expect(dialog(page).getByRole("option"), id).toHaveCount(2);
      await expect(dialog(page).getByRole("option", { name: /\(API key\)/ }), id).toBeVisible();
      await page.keyboard.press("Escape");
    }
    await row(page, "kind-oauth-only").getByTestId("package-provider-needs-setup").click();
    await expect(dialog(page).getByTestId("dialog-sign-in")).toBeVisible();
    await page.keyboard.press("Escape");

    // A native API-key login asking its own questions runs in the sign-in pane.
    await row(page, "kind-native-prompts").getByTestId("package-provider-needs-setup").click();
    await dialog(page).getByTestId("dialog-sign-in").click();
    await expect(dialog(page).getByTestId("dialog-flow-waiting")).toContainText("Server URL");
    await expect(dialog(page).getByTestId("env-api-key")).toHaveCount(0);
    await dialog(page).getByTestId("dialog-cancel").click();
    await page.keyboard.press("Escape");
  });

  test("#F25 the API-key pane pre-lists the variables; variables alone cannot be saved", async ({ page }) => {
    await openRows(page);
    await row(page, "kind-vars").getByTestId("package-provider-needs-setup").click();
    const vars = dialog(page).getByTestId("env-advanced-input");
    await expect(vars).toHaveValue(/VARS_TEAM=/);
    await expect(vars).toHaveValue(/VARS_TIER=/);
    await vars.fill("VARS_TEAM=a");
    await expect(dialog(page).getByTestId("env-key-required")).toBeVisible();
    await expect(dialog(page).getByTestId("dialog-submit")).toBeDisabled();
    await page.keyboard.press("Escape");
  });

  test("#F26 key + variables end to end: row turns set up; the credential read is masked", async ({ page }) => {
    await openRows(page);
    await row(page, "kind-vars").getByTestId("package-provider-needs-setup").click();
    await dialog(page).getByTestId("env-api-key").fill("k1");
    await dialog(page).getByTestId("env-advanced-input").fill("VARS_TEAM=a\nVARS_TIER=r");
    await dialog(page).getByTestId("dialog-submit").click();
    await expect(row(page, "kind-vars").getByTestId("package-provider-pill")).toContainText(/\d+ models?/, { timeout: 15_000 });
    await expect(row(page, "kind-vars").getByTestId("package-provider-edit")).toBeVisible();
    const cred = await (await page.request.get("/api/package-providers/kind-vars/credential")).json();
    expect(Object.keys(cred.env).sort()).toEqual(["VARS_TEAM", "VARS_TIER"]);
    expect(JSON.stringify(cred)).not.toMatch(/"(k1|a|r)"/);
    expect((await page.request.delete("/api/package-providers/kind-vars/credential")).ok()).toBe(true);
  });

  test("#F27 OAuth sign-in with every step; its header variable is then set from Edit", async ({ page }) => {
    await openRows(page);
    await row(page, "kind-oauth-only").getByTestId("package-provider-needs-setup").click();
    const d = dialog(page);
    await d.getByTestId("dialog-sign-in").click();
    // select → options, no spinner
    await expect(d.getByTestId("dialog-option-eu")).toBeVisible();
    await expect(d.getByTestId("dialog-flow-waiting").locator(".animate-spin")).toHaveCount(0);
    await d.getByTestId("dialog-option-eu").click();
    // optional text → hint, no spinner; Continue empty
    await expect(d.getByTestId("dialog-input-optional")).toBeVisible();
    await expect(d.getByTestId("dialog-flow-status")).toHaveCount(0);
    await expect(d.getByTestId("dialog-input-submit")).toBeEnabled();
    await d.getByTestId("dialog-input-submit").click();
    // progress → one status line with a spinner
    await expect(page.getByTestId("dialog-flow-status")).toContainText("Checking…");
    // Signed in; X-Org's $OAUTH_ORG is still unset, so the row names it and offers Edit.
    await expect(row(page, "kind-oauth-only").getByTestId("package-provider-edit")).toBeVisible({ timeout: 20_000 });
    await expect(row(page, "kind-oauth-only").getByTestId("package-provider-needs")).toHaveText(/OAUTH_ORG/);
    await expect(row(page, "kind-oauth-only").getByTestId("package-provider-needs")).not.toContainText("sign-in");
    expect((await (await page.request.get("/api/package-providers/kind-oauth-only/credential")).json()).type).toBe("oauth");
    await row(page, "kind-oauth-only").getByTestId("package-provider-edit").click();
    // The variables live under the Edit dialog's Advanced → Variables (merge-provider-env-into-advanced #F6).
    await dialog(page).locator("details").filter({ has: page.getByTestId("open-variables") }).locator("summary").click();
    await dialog(page).getByTestId("open-variables").click();
    await dialog(page).getByTestId("env-advanced-input").fill("OAUTH_ORG=o");
    await dialog(page).getByTestId("pane-back").click();
    await dialog(page).getByTestId("dialog-submit").click();
    await expect(row(page, "kind-oauth-only").getByTestId("package-provider-pill")).toContainText(/\d+ models?/, { timeout: 15_000 });
    expect(Object.keys((await (await page.request.get("/api/package-providers/kind-oauth-only/credential")).json()).env ?? {})).toContain("OAUTH_ORG");
  });

  test("#F28 native prompts end to end: URL + key stored; the URL variable is listed masked", async ({ page }) => {
    await openRows(page);
    await row(page, "kind-native-prompts").getByTestId("package-provider-needs-setup").click();
    const d = dialog(page);
    await d.getByTestId("dialog-sign-in").click();
    await expect(d.getByTestId("dialog-flow-waiting")).toContainText("Server URL");
    await d.getByTestId("dialog-input-field").fill("https://np.example");
    await d.getByTestId("dialog-input-submit").click();
    await expect(d.getByTestId("dialog-flow-waiting")).toContainText("API key");
    await d.getByTestId("dialog-input-field").fill("np-key");
    await d.getByTestId("dialog-input-submit").click();
    await expect(row(page, "kind-native-prompts").getByTestId("package-provider-pill")).toContainText(/\d+ models?/, { timeout: 15_000 });
    const cred = await (await page.request.get("/api/package-providers/kind-native-prompts/credential")).json();
    expect(Object.keys(cred.env)).toEqual(["NP_URL"]);
    expect(JSON.stringify(cred)).not.toContain("np.example");
  });

  test("#F29 JSON view masks literals and URL credentials", async ({ page }) => {
    await openRows(page);
    const json = async (id: string) => {
      await row(page, id).getByTestId("package-provider-edit").click();
      await dialog(page).locator("details").filter({ has: page.getByTestId("open-json") }).locator("summary").click();
      await dialog(page).getByTestId("open-json").click();
      const text = dialog(page).getByTestId("pane-json-registration-text");
      await expect(text).toBeVisible();
      const edit = page.getByTestId("provider-edit-dialog");
      return { text, html: `${await edit.innerHTML()}\n${await text.inputValue()}` };
    };
    // kind-tmpl is not set up: read its registration through the route the pane uses.
    const tmpl = await (await page.request.get("/api/package-providers/kind-tmpl/registration")).json();
    expect(tmpl.apiKey).toBe("$TMPL_KEY");
    expect(JSON.stringify(tmpl)).not.toContain("sk-x-");
    const leaky = await json("kind-leaky");
    await expect(leaky.text).toHaveValue(/https:\/\/api\.leaky\.example\/v1/);
    for (const leak of ["pw@", "key=abc", "sk-leak-1", "s3cr3t"]) expect(leaky.html).not.toContain(leak);
  });
});
