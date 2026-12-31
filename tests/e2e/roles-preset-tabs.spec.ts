import { expect, type Page, test } from "./fixtures.js";
import { spawnFreshGitSession } from "./helpers/index.js";

async function gotoSettings(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

// L3 for change: settings-hotfix (item 14, test-plan #R16). Preset tabs on the
// Roles page: an edit staged on a non-active preset tab is written to THAT
// preset only; the in-use dot, live roles and `activePreset` stay put. While
// anything is unsaved, `+` and "Use this preset" wait ("Save or discard first").
test.describe("roles preset tabs (L3)", () => {
  test("edit on a non-active preset stays in that preset", async ({ page }) => {
    test.setTimeout(240_000);
    page.on("dialog", (d) => d.accept());
    const PA = "e2e-tabs-a";
    const PB = "e2e-tabs-b";
    // The session only supplies the model catalogue the picker lists; preset actions and the Save are
    // session-less REST writes (extract-roles-from-core P6). No-session preset switch: roles-rest-writes.spec.ts.
    await spawnFreshGitSession(page);
    await gotoSettings(page, "/settings/plugins/roles");
    await expect(page.getByTestId("roles-group-builtin")).toBeVisible({ timeout: 30_000 });

    const newPreset = async (name: string) => {
      await page.getByTestId("roles-preset-new").click();
      await page.getByTestId("roles-preset-name-input").fill(name);
      await page.getByTestId("roles-preset-save-confirm").click();
      await expect(page.getByTestId(`roles-preset-tab-${name}`)).toBeVisible({ timeout: 15_000 });
    };
    const refOf = async (role: string) => {
      await page.getByTestId(`roles-row-${role}`).click();
      const echo = ((await page.getByTestId("roles-ref-echo").textContent()) ?? "").trim();
      await page.getByTestId(`roles-row-${role}`).click(); // close the editor
      return echo;
    };

    try {
      await newPreset(PA);
      await page.getByTestId("roles-preset-use").click(); // PA in use (the "Anthropic" of this spec)
      await expect(page.getByTestId(`roles-preset-tab-${PA}`).getByTestId("roles-preset-in-use-dot")).toBeVisible({ timeout: 15_000 });
      await newPreset(PB); // copy of PA; PB tab selected
      const before = await refOf("vision");

      // Stage @vision on PB.
      await page.getByTestId("roles-row-vision").click();
      const picker = page.getByTestId("roles-model-picker");
      await picker.getByTestId("model-selector-button").first().click();
      const rows = page.getByTestId("model-row");
      await expect(rows.first()).toBeVisible({ timeout: 15_000 });
      await rows.last().click();
      await expect(page.getByTestId("roles-row-vision-dirty")).toBeVisible();

      // Dirty: `+` and "Use this preset" wait.
      for (const id of ["roles-preset-new", "roles-preset-use"]) {
        const b = page.getByTestId(id);
        await expect(b).toBeDisabled();
        await expect(b).toHaveAttribute("title", "Save or discard first");
      }
      // The in-use dot never moved.
      await expect(page.getByTestId(`roles-preset-tab-${PA}`).getByTestId("roles-preset-in-use-dot")).toBeVisible();
      await expect(page.getByTestId(`roles-preset-tab-${PB}`).getByTestId("roles-preset-in-use-dot")).toHaveCount(0);

      // The PB tab's Save is ONE session-less REST batch naming PB.
      const batch = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/api/plugins/roles/batch"));
      await page.getByTestId("save-btn").click();
      expect((await batch).postDataJSON()).toMatchObject({ preset: PB });
      await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });

      // Reread: PB changed (if the catalogue offers another model), PA and the in-use preset did not.
      await page.reload();
      await expect(page.getByTestId("roles-group-builtin")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId(`roles-preset-tab-${PA}`).getByTestId("roles-preset-in-use-dot")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(`roles-preset-tab-${PA}`)).toHaveAttribute("aria-selected", "true");
      expect(await refOf("vision")).toBe(before);
      await page.getByTestId(`roles-preset-tab-${PB}`).click();
      await expect(page.getByTestId("roles-preset-use")).toBeEnabled();
      expect(await refOf("vision")).not.toBe(before);
    } finally {
      await gotoSettings(page, "/settings/plugins/roles").catch(() => {});
      for (const name of [PB, PA]) {
        const tab = page.getByTestId(`roles-preset-tab-${name}`);
        if (!(await tab.isVisible().catch(() => false))) continue;
        await tab.click();
        page.once("dialog", (d) => d.accept());
        await page.getByTestId(`roles-preset-delete-${name}`).click();
      }
    }
  });
});
