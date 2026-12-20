import { expect, type Page, test } from "./fixtures.js";

/**
 * L3 for change: extract-roles-from-core (P6). Two browser documents (A, B) on
 * Models › Default model & roles; a REST role write by A reaches B through the
 * roles plugin's `roles_list` feed (the route broadcasts once before it
 * responds) and B's own staged edits are reconciled, never clobbered.
 *
 *  - #C23 (task 6.28): B staged `vision→openai/gpt-5`; A saves `planning→X` and
 *    `vision→openai/gpt-5` → B's `vision` "Unsaved" clears (equal ack), B's
 *    `planning` row shows X, and B's Default model row (`@planning`) updates
 *    without a reload.
 *  - #C24 (task 6.29): B staged `vision→openai/gpt-5`; A saves
 *    `vision→anthropic/claude-haiku-4-5` → B keeps its staged value + "Unsaved",
 *    and B's "Use this preset" is disabled with "Save or discard first".
 *
 * Edits are staged in each document through the section's own prefill seam
 * (the harness catalogue cannot offer arbitrary models in the picker) and saved
 * with the host Save bar; A and B are two tabs (two documents, two sockets).
 */

const PRESET = "e2e-feed-other";
const X = "e2e-x/model-x";

async function gotoDefaultModel(page: Page) {
  await page.goto("/settings/default-model");
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("embedded-plugin-roles")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("roles-row-vision")).toBeVisible({ timeout: 30_000 });
}

type Feed = { activePreset: string | null; roles: Record<string, string> };
const readFeed = async (page: Page): Promise<Feed> => (await (await page.request.get("/api/plugins/roles/feed")).json()) as Feed;

/**
 * Stage `role → ref` in the open Roles section as an UNSAVED edit: the picker
 * lists the harness catalogue only, so the value is staged through the
 * home-frame prefill seam the section consumes (`pi:roles-prefill`), exactly
 * like `applyRolePreset` — a staged, dirty pick, nothing written.
 */
async function stage(page: Page, role: string, ref: string) {
  await page.evaluate(
    ([r, v]) => {
      (globalThis as Record<string, unknown>).__piRolesPrefill = { [r as string]: v };
      window.dispatchEvent(new CustomEvent("pi:roles-prefill"));
    },
    [role, ref],
  );
  await expect(page.getByTestId(`roles-row-${role}-dirty`)).toBeVisible({ timeout: 10_000 });
}

async function save(page: Page) {
  await page.getByTestId("save-btn").click();
  await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });
}

test.describe("multi-tab roles feed over REST writes (L3)", () => {
  test.setTimeout(240_000);

  let original: Record<string, unknown> = {};
  let before: Feed;
  test.beforeEach(async ({ page }) => {
    original = ((await (await page.request.get("/api/config")).json()) as { data?: Record<string, unknown> }).data ?? {};
    before = await readFeed(page);
  });
  test.afterEach(async ({ page }) => {
    await page.request
      .put("/api/config", { data: { defaultModel: original.defaultModel ?? "", defaultThinkingLevel: original.defaultThinkingLevel ?? "" } })
      .catch(() => {});
    await page.request.post("/api/plugins/roles/preset", { data: { action: "delete", name: PRESET } }).catch(() => {});
    // A save also mirrors into the active preset, so reloading that preset would keep this test's values:
    // put the live map back instead (the batch mirrors it into the still-active preset, when there is one).
    await page.request.post("/api/plugins/roles/batch", { data: { set: before.roles } }).catch(() => {});
  });

  test("#C23: A's save acks B's equal staged edit and updates B's planning + Default model rows", async ({ page, context }) => {
    expect((await page.request.put("/api/config", { data: { defaultModel: "@planning", defaultThinkingLevel: "" } })).status()).toBe(200);
    const b = await context.newPage();
    try {
      await gotoDefaultModel(page);
      await gotoDefaultModel(b);
      await b.evaluate(() => {
        (window as unknown as { __e2eDoc?: string }).__e2eDoc = "c23";
      });
      await stage(b, "vision", "openai/gpt-5");
      await stage(page, "planning", X);
      await stage(page, "vision", "openai/gpt-5");
      await save(page);

      await expect(b.getByTestId("roles-row-vision-dirty")).toHaveCount(0, { timeout: 15_000 });
      // `roles-row-planning` is the `@planning` name toggle; the model shows in its row wrapper.
      await expect(b.getByTestId("roles-row-wrap-planning")).toContainText("model-x", { timeout: 15_000 });
      await expect(b.getByTestId("default-model").getByTestId("model-trigger-role-ref")).toContainText(X, { timeout: 15_000 });
      expect(await b.evaluate(() => (window as unknown as { __e2eDoc?: string }).__e2eDoc)).toBe("c23");
    } finally {
      await b.close().catch(() => {});
    }
  });

  test("#C24: A's conflicting save keeps B's staged edit dirty and gates B's preset actions", async ({ page, context }) => {
    // A second preset so B's tab list has a non-active tab with "Use this preset".
    expect((await page.request.post("/api/plugins/roles/preset", { data: { action: "save-as", name: PRESET } })).status()).toBe(200);
    const b = await context.newPage();
    try {
      await gotoDefaultModel(page);
      await gotoDefaultModel(b);
      await stage(b, "vision", "openai/gpt-5");
      await stage(page, "vision", "anthropic/claude-haiku-4-5");
      await save(page);
      await expect.poll(async () => (await readFeed(page)).roles.vision, { timeout: 10_000 }).toBe("anthropic/claude-haiku-4-5");

      // The roles_list reached B: its staged value and "Unsaved" survive.
      await expect(b.getByTestId("roles-row-vision-dirty")).toBeVisible();
      await expect(b.getByTestId("roles-select-vision")).toHaveAttribute("data-value", "openai/gpt-5");
      await b.getByTestId(`roles-preset-tab-${PRESET}`).click();
      const use = b.getByTestId("roles-preset-use");
      await expect(use).toBeDisabled();
      await expect(use).toHaveAttribute("title", "Save or discard first");
    } finally {
      await b.close().catch(() => {});
    }
  });
});
