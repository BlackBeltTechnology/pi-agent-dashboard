import { expect, type Page, test } from "./fixtures.js";

/**
 * L3 for change: extract-roles-from-core (P6 — role writes over the roles
 * plugin REST routes, divergence 2 "session-less write").
 *
 *  - #A32 (task 6.8): two browser tabs on Models › Default model & roles with
 *    `defaultModel:"@planning"`; tab 1 switches the active preset in the Roles
 *    section → `GET /api/roles` reports the new active group, and tab 2's
 *    Default model row converges to the new model without a reload. No WS
 *    `role_*` / `request_roles` frame is sent by either tab.
 *  - #C20 (task 6.25): "Use this preset" moves the "In use" dot, the Default
 *    model row follows, and no "no live pi session" text appears anywhere.
 *
 * Session-less by construction: no session is spawned here, the presets are
 * seeded through the REST routes themselves, and the network log proves the
 * write never rides a session socket (the shared harness may hold sessions
 * spawned by other specs; the assertion is that the write path does not use them).
 */

const PA = "e2e-rest-anthropic";
const PB = "e2e-rest-proxy";
const MODEL_A = "e2e-a/model-a";
const MODEL_B = "e2e-b/model-b";

async function gotoDefaultModel(page: Page) {
  await page.goto("/settings/default-model");
  await expect(page.getByTestId("settings-nav-rail")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("embedded-plugin-roles")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("roles-row-planning")).toBeVisible({ timeout: 30_000 });
}

/** Every WS frame a page sends whose `type` is a retired role verb. */
function watchRoleFrames(page: Page): string[] {
  const seen: string[] = [];
  page.on("websocket", (ws) =>
    ws.on("framesent", (f) => {
      const text = typeof f.payload === "string" ? f.payload : f.payload.toString("utf8");
      const m = /"type"\s*:\s*"(role_[a-z_]+|request_roles)"/.exec(text);
      if (m) seen.push(m[1]);
    }),
  );
  return seen;
}

async function post(page: Page, path: string, data: unknown) {
  const res = await page.request.post(`/api/plugins/roles/${path}`, { data });
  expect(res.status(), `${path} ${JSON.stringify(data)}`).toBe(200);
}

/** Active group's preset name from the public read API. */
async function activeGroup(page: Page): Promise<string | null | undefined> {
  const body = (await (await page.request.get("/api/roles")).json()) as { data: Array<{ preset: string | null; active: boolean }> };
  return body.data.find((g) => g.active)?.preset;
}

test.describe("role writes over the roles plugin REST routes (L3, divergence 2)", () => {
  test("#A32 + #C20: a preset switch in tab 1 lands session-less and tab 2's Default model row follows", async ({ page, context }) => {
    test.setTimeout(240_000);
    page.on("dialog", (d) => d.accept());
    const original = ((await (await page.request.get("/api/config")).json()) as { data?: Record<string, unknown> }).data ?? {};
    const before = (await (await page.request.get("/api/plugins/roles/feed")).json()) as {
      activePreset: string | null;
      roles: Record<string, string>;
    };

    // Two presets mapping @planning differently, seeded through the routes; PA in use.
    await post(page, "preset", { action: "save-as", name: PA });
    await post(page, "batch", { preset: PA, set: { planning: MODEL_A } });
    await post(page, "preset", { action: "save-as", name: PB });
    await post(page, "batch", { preset: PB, set: { planning: MODEL_B } });
    await post(page, "preset", { action: "load", name: PA });
    expect((await page.request.put("/api/config", { data: { defaultModel: "@planning", defaultThinkingLevel: "" } })).status()).toBe(200);

    const tab2 = await context.newPage();
    const frames1 = watchRoleFrames(page);
    const frames2 = watchRoleFrames(tab2);
    try {
      await gotoDefaultModel(page);
      await gotoDefaultModel(tab2);
      const row2 = tab2.getByTestId("default-model").getByTestId("model-trigger-role-ref");
      await expect(row2).toContainText(MODEL_A, { timeout: 15_000 });
      await tab2.evaluate(() => {
        (window as unknown as { __e2eDoc?: string }).__e2eDoc = "a32";
      });

      // Tab 1: Use this preset on PB.
      await page.getByTestId(`roles-preset-tab-${PB}`).click();
      await page.getByTestId("roles-preset-use").click();
      await expect(page.getByTestId(`roles-preset-tab-${PB}`).getByTestId("roles-preset-in-use-dot")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId(`roles-preset-tab-${PA}`).getByTestId("roles-preset-in-use-dot")).toHaveCount(0);
      await expect(page.getByTestId("default-model").getByTestId("model-trigger-role-ref")).toContainText(MODEL_B, { timeout: 15_000 });

      // Disk + public read API.
      await expect.poll(() => activeGroup(page), { timeout: 10_000 }).toBe(PB);

      // Tab 2 converges in the same document.
      await expect(row2).toContainText(MODEL_B, { timeout: 15_000 });
      expect(await tab2.evaluate(() => (window as unknown as { __e2eDoc?: string }).__e2eDoc)).toBe("a32");

      // #C20: no "no live pi session" text anywhere; no role verb rode a socket.
      for (const p of [page, tab2]) await expect(p.getByText(/no live pi session/i)).toHaveCount(0);
      expect(frames1).toEqual([]);
      expect(frames2).toEqual([]);
    } finally {
      await tab2.close().catch(() => {});
      await page.request
        .put("/api/config", { data: { defaultModel: original.defaultModel ?? "", defaultThinkingLevel: original.defaultThinkingLevel ?? "" } })
        .catch(() => {});
      if (before.activePreset) await page.request.post("/api/plugins/roles/preset", { data: { action: "load", name: before.activePreset } }).catch(() => {});
      for (const name of [PB, PA]) await page.request.post("/api/plugins/roles/preset", { data: { action: "delete", name } }).catch(() => {});
      if (!before.activePreset) {
        // Loading PA replaced the live map: put the original live assignments back (best effort).
        await page.request.post("/api/plugins/roles/batch", { data: { set: before.roles } }).catch(() => {});
      }
    }
  });
});
