import type { Locator } from "@playwright/test";
import { PLAIN_TEXT_MARKER, SUBAGENT_ALIAS_FAST_TAIL } from "../../qa/fixtures/faux-scenarios.js";
import { connectBus, expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";
import { restartDashboard } from "./helpers/windowed-session.js";

/**
 * L3 — role-aware model refs (change: add-role-aware-model-refs).
 * Covers test-plan rows F1–F4 and X14; F8 of change default-model-follows-role.
 *
 * Harness glue copied from `model-roles-promotion.spec.ts` (picking a model
 * needs a live session: the model catalogue reaches the browser through it; the
 * roles list and role writes are session-less since extract-roles-from-core P6)
 * and `blackhole-settings.spec.ts`. Uses a CUSTOM role per test so
 * the shared container's built-in assignments are never touched; every test
 * removes its role and the blackhole slot it bound. Dashboard port comes from
 * `.pi-test-harness.json` via the Playwright baseURL — never hardcode :18000.
 *
 * X14 ("roles plugin absent") disables the roles plugin through the real
 * `POST /api/plugins/roles/toggle` route (+ `/api/restart`, the toggle answers
 * `restartRequired`): the client's Role tab keys on the
 * browser alias registry, which drops a disabled plugin's provider
 * (extract-roles-from-core D3) — `GET /api/roles` is no longer the signal.
 *
 * extract-roles-from-core additions: design "Testing strategy" item 7 (a role
 * change moves NEW sessions, never a running one) and #A30 (a subagent on an
 * unassigned / absent `@fast` degrades to the tool's error text; the parent
 * stays usable), driven by the faux `subagent-explore-alias-fast` scenario.
 */

const ROLE = "e2e-follow";
const BLACKHOLE_CONFIG = "/api/plugins/blackhole/config";
const ROLES_FEED = "/api/plugins/roles/feed";
const ROLES_BATCH = "/api/plugins/roles/batch";

/**
 * Toggle the roles plugin. The toggle answers `restartRequired` (the loaded
 * plugin keeps reporting `enabled` until then), so the server is restarted to
 * put the new state in force (exemplar: flows-plugin-toggle-hidden.spec.ts).
 */
async function setRolesEnabled(page: Page, enabled: boolean) {
  const res = await page.request.post("/api/plugins/roles/toggle", { data: { enabled } });
  expect(res.ok(), `toggle roles -> ${enabled}`).toBe(true);
  await restartDashboard();
}

/** The model a session currently runs (`provider/id`), read from the server's session list. */
async function sessionModel(id: string): Promise<string | undefined> {
  const bus = await connectBus();
  try {
    return bus.read.sessions().find((x) => x.id === id)?.model;
  } finally {
    bus.close();
  }
}

/** Spawn a fresh session on the dashboard default model; returns its id once it reports a model. */
async function spawnOnDefault(page: Page): Promise<string> {
  const card = await spawnFreshGitSession(page);
  const id = (await card.getAttribute("data-session-id")) ?? "";
  expect(id).not.toBe("");
  await expect.poll(() => sessionModel(id), { timeout: 60_000 }).toBeTruthy();
  return id;
}

/**
 * Expand the transcript's Agent tool row until `target` shows: open its burst
 * group when collapsed, then the row itself (exemplar: background-subagents.spec.ts).
 */
async function revealAgentRow(page: Page, target: Locator): Promise<void> {
  const burst = page.getByTestId("tool-burst-group").filter({ hasText: "faux alias child" }).first();
  const row = page.locator('[data-testid="tool-call-step"][data-tool-name="Agent"]').first();
  await expect(async () => {
    if (await target.first().isVisible()) return;
    if ((await burst.count()) > 0 && (await burst.getByTestId("tool-burst-body").count()) === 0) {
      await burst.getByTestId("tool-burst-header").click();
    }
    await row.locator("button").first().click();
    await expect(target.first()).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/** Run the `@fast` Explore child; assert its error text, then that the parent completes another prompt. */
async function subagentOnFastDegrades(page: Page, errorText: string) {
  const card = await spawnFreshGitSession(page);
  await card.click();
  await page.keyboard.press("Escape").catch(() => {});
  await sendPrompt(page, "[[faux:subagent-explore-alias-fast]] go");
  await expect(page.getByText(SUBAGENT_ALIAS_FAST_TAIL).first()).toBeVisible({ timeout: 90_000 });
  await revealAgentRow(page, page.getByText(errorText, { exact: false }));
  // The parent session stays usable: the next prompt completes.
  await sendPrompt(page, "[[faux:plain-text]] next");
  await expect(page.getByText(PLAIN_TEXT_MARKER).first()).toBeVisible({ timeout: 60_000 });
}

async function gotoRoles(page: Page) {
  await page.goto("/settings/plugins/roles");
  await expect(page.getByTestId("roles-group-custom")).toBeVisible({ timeout: 30_000 });
}

/** Stage + save `@ROLE` with the first/last row of the model catalogue; returns the saved ref. */
async function assignRole(page: Page, which: "first" | "last"): Promise<string> {
  await gotoRoles(page);
  if (!(await page.getByTestId(`roles-row-${ROLE}`).isVisible())) {
    await page.getByTestId("roles-add-custom").click();
    await page.getByTestId("roles-add-custom-input").fill(ROLE);
    await page.getByTestId("roles-add-custom-confirm").click();
  } else {
    await page.getByTestId(`roles-row-${ROLE}`).click();
  }
  const picker = page.getByTestId("roles-model-picker");
  await expect(picker).toBeVisible({ timeout: 15_000 });
  await picker.getByTestId("model-selector-button").first().click();
  const rows = page.getByTestId("model-row");
  await expect(rows.first()).toBeVisible({ timeout: 15_000 });
  await (which === "first" ? rows.first() : rows.last()).click();
  const ref = ((await page.getByTestId("roles-ref-echo").textContent()) ?? "").trim();
  await page.getByTestId("save-btn").click();
  await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });
  return ref;
}

async function cleanup(page: Page) {
  await page.request.put(BLACKHOLE_CONFIG, { data: { observerModel: null } });
  await gotoRoles(page).catch(() => {});
  const remove = page.getByTestId(`roles-row-${ROLE}-remove`);
  if (await remove.isVisible().catch(() => false)) await remove.click();
}

/** `roles-ref-echo` reads "saves provider/id[:level]" — keep only the model id. */
const modelIdOf = (echo: string) => {
  const ref = echo.split(/\s+/).find((t) => t.includes("/")) ?? echo;
  return ref.replace(/:(off|minimal|low|medium|high|xhigh|max)$/, "");
};

const literal = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

test.describe("role-aware model refs (L3)", () => {
  test("F1 + F4: a bound blackhole slot follows a role change; Model roles lists the usage", async ({ page }) => {
    test.setTimeout(240_000);
    page.on("dialog", (d) => d.accept());
    await spawnFreshGitSession(page);
    try {
      const first = modelIdOf(await assignRole(page, "first"));

      // Bind blackhole's observer slot to the role (server resolves + writes concrete).
      const put = await page.request.put(BLACKHOLE_CONFIG, { data: { observerModel: `@${ROLE}` } });
      expect(put.ok()).toBeTruthy();
      const read = async () => {
        const body = (await (await page.request.get(BLACKHOLE_CONFIG)).json()) as {
          fields?: { observerModel?: { value?: { provider?: string; id?: string } } };
        };
        const v = body.fields?.observerModel?.value;
        return v?.provider && v.id ? `${v.provider}/${v.id}` : "";
      };
      expect(await read()).toBe(first);

      // F4: the Model roles page lists the binding under the role.
      await gotoRoles(page);
      await expect(page.getByTestId(`roles-used-by-${ROLE}-blackhole`)).toBeVisible({ timeout: 15_000 });

      // F1: reassign the role → the target converges within the 5 s deadline.
      const second = modelIdOf(await assignRole(page, "last"));
      test.skip(second === first, "harness catalogue has a single model — cannot observe a change");
      await expect.poll(read, { timeout: 8_000, intervals: [250, 500, 1000] }).toBe(second);
    } finally {
      await cleanup(page);
    }
  });

  test("F3: the Role tab is keyboard-operable; focus returns to the trigger", async ({ page }) => {
    test.setTimeout(240_000);
    page.on("dialog", (d) => d.accept());
    await spawnFreshGitSession(page);
    try {
      await assignRole(page, "first");
      await page.goto("/");
      await spawnFreshGitSession(page);
      const trigger = page.getByTestId("model-selector-button").first();
      await trigger.click();
      const tablist = page.getByRole("tablist");
      await expect(tablist).toBeVisible({ timeout: 15_000 });
      await expect(page.getByTestId("model-tab-model")).toHaveAttribute("aria-selected", "true");
      await page.getByTestId("model-tab-model").focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId("model-tab-role")).toHaveAttribute("aria-selected", "true");
      await page.keyboard.press("Tab");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("Enter");
      await expect(page.getByTestId("model-dropdown")).toBeHidden();
      await expect(trigger).toBeFocused();
    } finally {
      await cleanup(page);
    }
  });

  test("F2: a session role pick is one-shot — a later role change does not move it", async ({ page }) => {
    test.setTimeout(300_000);
    page.on("dialog", (d) => d.accept());
    await spawnFreshGitSession(page);
    try {
      const first = modelIdOf(await assignRole(page, "first"));
      await page.goto("/");
      const card = await spawnFreshGitSession(page);
      const sessionId = (await card.getAttribute("data-session-id")) ?? "";
      await card.click(); // the picker below must be THIS session's composer
      await expect(page).toHaveURL(new RegExp(`/session/${sessionId}`), { timeout: 20_000 });
      const trigger = page.getByTestId("model-selector-button").first();
      await trigger.click();
      await page.getByTestId("model-tab-role").click();
      await page.locator(`[data-testid='role-row'][data-role='${ROLE}']`).click();
      // The pick resolved once: the chip settles on the role's model at pick time.
      const sessionUrl = page.url();
      await expect.poll(() => sessionModel(sessionId), { timeout: 20_000 }).toBe(first);
      // The chip shows the display name; its accessible name carries `provider/id`.
      await expect(trigger).toHaveAccessibleName(new RegExp(literal(first)), { timeout: 20_000 });

      const second = modelIdOf(await assignRole(page, "last")); // the role now resolves elsewhere
      test.skip(second === first, "harness catalogue has a single model — cannot observe a change");
      await page.goto(sessionUrl);
      await page.waitForTimeout(6_000);
      const chip = page.getByTestId("model-selector-button").first();
      await expect(chip).toHaveAccessibleName(new RegExp(literal(first)));
      await expect(chip).not.toHaveAccessibleName(new RegExp(literal(second)));
      expect(await sessionModel(sessionId)).toBe(first);
    } finally {
      await cleanup(page);
    }
  });

  test("X14: without the roles plugin there is no Role tab anywhere; direct models stay editable", async ({ page }) => {
    test.setTimeout(120_000);
    await setRolesEnabled(page, false);
    try {
      await gotoDashboard(page);
      await spawnFreshGitSession(page);
      const trigger = page.getByTestId("model-selector-button").first();
      await trigger.click();
      await expect(page.getByTestId("model-dropdown")).toBeVisible({ timeout: 15_000 });
      await expect(page.getByRole("tablist")).toHaveCount(0);
      await expect(page.getByTestId("model-tab-role")).toHaveCount(0);
      await expect(page.getByTestId("model-row").first()).toBeVisible();
    } finally {
      await setRolesEnabled(page, true);
    }
  });

  test("item 7: Settings shows @role → model; a role change moves a NEW session, never a running one", async ({ page }) => {
    test.setTimeout(360_000);
    page.on("dialog", (d) => d.accept());
    await spawnFreshGitSession(page); // the model catalogue the role picker lists
    const original = ((await (await page.request.get("/api/config")).json()) as { data?: { defaultModel?: string; defaultThinkingLevel?: string } }).data;
    try {
      const first = modelIdOf(await assignRole(page, "first"));
      const put = await page.request.put("/api/config", { data: { defaultModel: `@${ROLE}`, defaultThinkingLevel: "" } });
      expect(put.ok()).toBeTruthy();

      // Settings shows the role and the model it resolves to.
      await page.goto("/settings/default-model");
      const row = page.getByTestId("default-model");
      await expect(row).toContainText(ROLE, { timeout: 20_000 });
      await expect(row).toContainText(first.slice(first.indexOf("/") + 1), { timeout: 20_000 });

      // A new session spawns on the role's current model.
      const running = await spawnOnDefault(page);
      expect(await sessionModel(running)).toBe(first);

      const second = modelIdOf(await assignRole(page, "last"));
      test.skip(second === first, "harness catalogue has a single model — cannot observe a change");

      // The next new session follows the role; the running one keeps its model.
      const fresh = await spawnOnDefault(page);
      expect(await sessionModel(fresh)).toBe(second);
      expect(await sessionModel(running)).toBe(first);
    } finally {
      await page.request.put("/api/config", {
        data: { defaultModel: original?.defaultModel ?? "", defaultThinkingLevel: original?.defaultThinkingLevel ?? "" },
      });
      await cleanup(page);
    }
  });

  test("#A30 (a): an Explore subagent on an UNASSIGNED @fast reports the role error; the parent stays usable", async ({ page }) => {
    test.setTimeout(240_000);
    const feed = (await (await page.request.get(ROLES_FEED)).json()) as { roles?: Record<string, string> };
    const prevFast = feed.roles?.fast ?? "";
    const unassign = await page.request.post(ROLES_BATCH, { data: { set: { fast: "" } } });
    expect(unassign.ok()).toBeTruthy();
    try {
      await subagentOnFastDegrades(page, 'Role "@fast" is not assigned in ~/.pi/agent/providers.json#roles.');
    } finally {
      if (prevFast) await page.request.post(ROLES_BATCH, { data: { set: { fast: prevFast } } });
    }
  });

  test("#A30 (b): with the roles plugin disabled an Explore subagent on @fast gets the generic error; the parent stays usable", async ({ page }) => {
    test.setTimeout(240_000);
    await setRolesEnabled(page, false);
    try {
      await subagentOnFastDegrades(page, 'No alias provider answered "@fast".');
    } finally {
      await setRolesEnabled(page, true);
    }
  });
  // change: default-model-follows-role (test-plan #F8). Settings default model
  // persists the role ref. settings-hotfix item 9: the follow hint is gone; the
  // Default model selector shows the role and the model it resolves to.
  test("F8: Settings default model picks a role, persists @role, selector shows role + model", async ({ page }) => {
    test.setTimeout(240_000);
    page.on("dialog", (d) => d.accept());
    await spawnFreshGitSession(page);
    const original = ((await (await page.request.get("/api/config")).json()) as { data?: { defaultModel?: string; defaultThinkingLevel?: string } }).data;
    try {
      const model = modelIdOf(await assignRole(page, "first"));
      await page.goto("/settings/default-model");
      const picker = page.getByTestId("default-model").getByTestId("model-selector-button").first();
      await expect(picker).toBeVisible({ timeout: 20_000 });
      await picker.click();
      await page.getByTestId("model-tab-role").click();
      await page.locator(`[data-testid='role-row'][data-role='${ROLE}']`).click();
      await page.getByTestId("save-btn").first().click();
      await expect(page.getByTestId("settings-save-bar")).toBeHidden({ timeout: 20_000 });

      const cfg = (await (await page.request.get("/api/config")).json()) as { data?: { defaultModel?: string } };
      expect(cfg.data?.defaultModel).toBe(`@${ROLE}`);

      await page.reload();
      const row = page.getByTestId("default-model");
      await expect(row).toContainText(ROLE, { timeout: 20_000 });
      await expect(row).toContainText(model.slice(model.indexOf("/") + 1));
      await expect(page.getByTestId("default-model-follows")).toHaveCount(0);
    } finally {
      await page.request.put("/api/config", {
        data: { defaultModel: original?.defaultModel ?? "", defaultThinkingLevel: original?.defaultThinkingLevel ?? "" },
      });
      await cleanup(page);
    }
  });
});
