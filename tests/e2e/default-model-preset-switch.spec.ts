import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "./fixtures.js";
import { spawnFreshGitSession } from "./helpers/index.js";

/**
 * L3 for change: extract-roles-from-core (task 5.16, test-plan #C2, #1358 /
 * divergence 1). With `defaultModel:"@planning"`, switching the active preset
 * in the embedded Roles section of Models › Default model & roles updates the
 * Default model row in the SAME document (the row reads the browser alias
 * registry, which follows the roles plugin's `roles_list` feed) — no reload.
 * The Sessions row keeps the raw `@planning`; the persisted config is unchanged.
 *
 * Harness glue from `roles-preset-tabs.spec.ts`: the presets are created in the
 * UI and `planning` is staged to the first / last catalogue rows (the harness
 * catalogue decides the concrete models), so the assertion compares against
 * each preset's own `roles-ref-echo`.
 */

const LEVEL = /:(off|minimal|low|medium|high|xhigh|max)$/;
const DIVERGENCES = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../packages/roles-plugin/src/__tests__/fixtures/alias-parity.divergences.json",
);

async function gotoSettings(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
}

test.describe("Default model follows a same-page preset switch (L3, #1358)", () => {
  test("Use this preset updates the Default model row without a reload", async ({ page }) => {
    test.setTimeout(300_000);
    page.on("dialog", (d) => d.accept());
    const PA = "e2e-dm-anthropic";
    const PB = "e2e-dm-proxy";
    const original = ((await (await page.request.get("/api/config")).json()) as { data?: Record<string, unknown> }).data ?? {};
    const before = (await (await page.request.get("/api/plugins/roles/feed")).json()) as {
      roles: Record<string, string>;
      activePreset: string | null;
    };

    await spawnFreshGitSession(page); // roles_list + the model catalogue reach the browser through a live session
    const put = await page.request.put("/api/config", { data: { defaultModel: "@planning", defaultThinkingLevel: "" } });
    expect(put.status()).toBe(200);
    await gotoSettings(page, "/settings/default-model");
    await expect(page.getByTestId("embedded-plugin-roles")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("roles-row-planning")).toBeVisible({ timeout: 30_000 });

    const newPreset = async (name: string) => {
      await page.getByTestId("roles-preset-new").click();
      await page.getByTestId("roles-preset-name-input").fill(name);
      await page.getByTestId("roles-preset-save-confirm").click();
      await expect(page.getByTestId(`roles-preset-tab-${name}`)).toBeVisible({ timeout: 15_000 });
    };
    const stagePlanning = async (which: "first" | "last") => {
      await page.getByTestId("roles-row-planning").click();
      await page.getByTestId("roles-model-picker").getByTestId("model-selector-button").first().click();
      const rows = page.getByTestId("model-row");
      await expect(rows.first()).toBeVisible({ timeout: 15_000 });
      await (which === "first" ? rows.first() : rows.last()).click();
      await page.getByTestId("save-btn").click();
      await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });
    };
    const planningRef = async () => {
      // Save leaves the role editor open (`aria-expanded`): open it only when closed.
      if ((await page.getByTestId("roles-row-planning").getAttribute("aria-expanded")) !== "true") {
        await page.getByTestId("roles-row-planning").click();
      }
      const echo = ((await page.getByTestId("roles-ref-echo").textContent()) ?? "").trim();
      await page.getByTestId("roles-row-planning").click(); // close the editor
      // The echo reads "saves provider/id[:level]" — keep only the model ref.
      return (echo.split(/\s+/).find((t) => t.includes("/")) ?? echo).replace(LEVEL, "");
    };
    const row = page.getByTestId("default-model");

    try {
      await newPreset(PA);
      await page.getByTestId("roles-preset-use").click();
      await expect(page.getByTestId(`roles-preset-tab-${PA}`).getByTestId("roles-preset-in-use-dot")).toBeVisible({ timeout: 15_000 });
      await stagePlanning("first");
      const modelA = await planningRef();
      await newPreset(PB); // copy of PA; PB tab selected
      await stagePlanning("last");
      const modelB = await planningRef();
      test.skip(modelA === modelB, "harness catalogue offers a single model");
      await expect(row.getByTestId("model-trigger-role-ref")).toContainText(modelA, { timeout: 15_000 });

      // Same document from here on: a reload would drop the marker.
      await page.evaluate(() => {
        (window as unknown as { __e2eDoc?: string }).__e2eDoc = "c2";
      });
      await page.getByTestId(`roles-preset-tab-${PB}`).click();
      await page.getByTestId("roles-preset-use").click();
      await expect(page.getByTestId(`roles-preset-tab-${PB}`).getByTestId("roles-preset-in-use-dot")).toBeVisible({ timeout: 15_000 });
      const trigger = row.getByTestId("model-trigger-role-ref");
      await expect(trigger).toContainText("@planning");
      await expect(trigger).toContainText(modelB, { timeout: 15_000 });
      expect(await page.evaluate(() => (window as unknown as { __e2eDoc?: string }).__e2eDoc)).toBe("c2");

      // Sessions row: raw ref, unchanged (in-app navigation, same document).
      await page.getByTestId("settings-nav-rail").getByTestId("nav-sessions").click();
      const sessionsRow = page.getByTestId("sessions-default-model-row");
      await expect(sessionsRow).toBeVisible({ timeout: 15_000 });
      expect(await sessionsRow.textContent()).toBe("Default model@planningOpen in Models");
      expect(await page.evaluate(() => (window as unknown as { __e2eDoc?: string }).__e2eDoc)).toBe("c2");

      const cfg = (await (await page.request.get("/api/config")).json()) as { data?: { defaultModel?: string } };
      expect(cfg.data?.defaultModel).toBe("@planning");
      const divergences = JSON.parse(readFileSync(DIVERGENCES, "utf8")) as Record<string, number>;
      expect(divergences["role-ui/default-model-page|preset-switch|@planning"]).toBe(1);
    } finally {
      await page.request
        .put("/api/config", {
          data: { defaultModel: original.defaultModel ?? "", defaultThinkingLevel: original.defaultThinkingLevel ?? "" },
        })
        .catch(() => {});
      // REST cleanup (a UI delete races the section's first feed): drop both presets, then put the
      // role state back — saves mirrored into PA/PB, so the live map is restored explicitly.
      for (const name of [PB, PA]) {
        await page.request.post("/api/plugins/roles/preset", { data: { action: "delete", name } }).catch(() => {});
      }
      if (before.activePreset) {
        await page.request.post("/api/plugins/roles/preset", { data: { action: "load", name: before.activePreset } }).catch(() => {});
      } else {
        await page.request.post("/api/plugins/roles/batch", { data: { set: before.roles } }).catch(() => {});
      }
    }
  });
});
