import type { APIRequestContext } from "@playwright/test";
import { expect, type Page, test } from "./fixtures.js";
import { ensureGitSession, FIXTURE_GIT, gotoDashboard, spawnFreshGitSession } from "./helpers/index.js";
import { flowsChip, waitForFlowsChip } from "./helpers/flows-chip.js";
import { collectConsoleErrors } from "./helpers/runtime-canary.js";
import { execFileSync } from "node:child_process";
import { resolveContainer } from "./helpers/container-proc.js";

/**
 * L3 — the three generic seams phase 7 added show the flows / subagents plugin UI exactly when the plugins are present
 * (change: externalize-flows-and-subagents; test-plan #F10; task 7.27).
 *
 *   - session-card section: the FLOWS section (dock chip `flows-context-group` + the `flows` switch in Settings ›
 *     General › Session card sections),
 *   - tool-call category: the `Agent` toggle in the chat View menu (manifest `toolCallCategories`),
 *   - automation action summary: the board card of an automation with action `flows.run` / `{flow:"nightly"}` reads
 *     `flow nightly` when flows contributes the action, and falls back to the bare kind `flows.run` when absent.
 *
 * Runs in the default harness (both plugins workspace-bundled), the runtime lane (both installed + trusted) — the
 * "present" half — and the absent lane (removal tree) — the "absent" half. Selected by `PW_E2E_LANE`
 * (unset = default harness). Exemplar: plugin-lane-absent.spec.ts. Automation seeded through REST, `plf10-` prefix.
 */

const ABSENT = process.env.PW_E2E_LANE === "absent";
const NAME = "plf10-flows-run";
const CRON = "0 0 31 2 *"; // Feb 31 — never fires
const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const BOARD_PATH = `/folder/${b64url(FIXTURE_GIT)}/automations`;
const REMOVE = `/api/plugins/automation?scope=folder&cwd=${encodeURIComponent(FIXTURE_GIT)}&name=${NAME}`;

const errorCards = (page: Page) =>
  page.locator('[data-testid="shell-error-fallback"], [data-testid="overlay-claim-error"], [data-testid="chat-scroll-container"] [role="alert"]');

const ABSENT_DIR = `${FIXTURE_GIT}/.pi/automation/${NAME}`;
const YAML = [
  "on:", "  kind: schedule", `  cron: "${CRON}"`,
  "action:", "  kind: flows.run", "  payload:", "    flow: nightly",
  'model: "@fast"', "mode: local", "sandbox: workspace-write", "concurrency: skip", "visibility: shown", "",
].join("\n");

async function seedAutomation(request: APIRequestContext): Promise<void> {
  if (ABSENT) {
    // Absent lane: the create route (correctly) rejects the unregistered `flows.run` kind, so persist the file as a
    // pre-existing automation (e.g. left by a removed plugin) directly in the container; the scanner picks it up.
    execFileSync("docker", ["exec", "-i", resolveContainer(), "sh", "-c", `mkdir -p ${ABSENT_DIR} && cat > ${ABSENT_DIR}/automation.yaml`], { input: YAML });
    return;
  }
  await request.delete(REMOVE).catch(() => undefined);
  const res = await request.post("/api/plugins/automation/create", {
    data: {
      scope: "folder",
      cwd: FIXTURE_GIT,
      name: NAME,
      config: {
        on: { kind: "schedule", cron: CRON },
        action: { kind: "flows.run", payload: { flow: "nightly" } },
        model: "@fast",
        mode: "local",
        sandbox: "workspace-write",
        concurrency: "skip",
        visibility: "shown",
      },
    },
  });
  expect(res.ok(), `create automation: ${res.status()} ${await res.text()}`).toBe(true);
}

/** Open the chat View menu, return the `Agent` checkbox locator count, close the menu. */
async function agentToggleCount(page: Page): Promise<number> {
  await page.getByRole("button", { name: "View", exact: true }).first().click();
  const popover = page.locator('[data-testid="chat-view-popover"]');
  await popover.waitFor({ state: "visible", timeout: 15_000 });
  // The generic rows are always there — proves the popover is fully rendered before counting.
  await expect(popover.getByRole("checkbox", { name: "Bash", exact: true })).toBeVisible();
  const n = await popover.getByRole("checkbox", { name: "Agent", exact: true }).count();
  await page.keyboard.press("Escape");
  await popover.waitFor({ state: "hidden", timeout: 15_000 }).catch(() => undefined);
  return n;
}

test.describe(`F10: plugin UI seams (${ABSENT ? "plugins absent" : "plugins present"})`, () => {
  test.setTimeout(240_000);

  test.beforeAll(async ({ browser }) => {
    const page = await browser.newPage();
    try {
      await ensureGitSession(page);
      await seedAutomation(page.request);
    } finally {
      await page.close();
    }
  });
  test.afterAll(async ({ browser }) => {
    const page = await browser.newPage();
    try {
      if (ABSENT) execFileSync("docker", ["exec", resolveContainer(), "rm", "-rf", ABSENT_DIR]);
      else await page.request.delete(REMOVE).catch(() => undefined);
    } finally {
      await page.close();
    }
  });

  test("FLOWS section, Agent tool-call toggle and flows.run card summary follow the plugins", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const consoleErrors = collectConsoleErrors(page);

    // Session view: FLOWS dock chip + View menu Agent toggle.
    const card = await spawnFreshGitSession(page);
    await card.click();
    if (ABSENT) {
      await page.waitForTimeout(3_000); // a catalog event would have rendered the chip by now
      await expect(flowsChip(page)).toHaveCount(0);
      expect(await agentToggleCount(page), "Agent toggle").toBe(0);
    } else {
      await waitForFlowsChip(page);
      expect(await agentToggleCount(page), "Agent toggle").toBe(1);
    }
    await expect(errorCards(page)).toHaveCount(0);

    // Settings › General › Session card sections: the `flows` switch.
    await gotoDashboard(page, "/settings/general");
    await expect(page.getByTestId("card-sections-settings")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("card-sections-global-flows")).toHaveCount(ABSENT ? 0 : 1);
    if (!ABSENT) await expect(page.getByTestId("card-sections-global-flows").getByRole("switch")).toBeVisible();

    // Automation board: card summary.
    await gotoDashboard(page, BOARD_PATH);
    const summary = page.getByTestId(`automation-action-${NAME}`);
    if (ABSENT) {
      // Without the flows plugin the server isolates the automation as invalid (unknown action kind), so the card has no
      // action summary at all — it never renders the plugin-contributed `flow nightly` and names the bare kind instead.
      await expect(page.getByRole("button", { name: NAME, exact: true })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText('unknown action kind: "flows.run"')).toBeVisible();
      await expect(summary).toHaveCount(0);
      await expect(page.getByText("flow nightly")).toHaveCount(0);
    } else {
      await expect(summary).toBeVisible({ timeout: 30_000 });
      await expect(summary).toHaveText("flow nightly");
    }
    await expect(errorCards(page)).toHaveCount(0);

    const real = consoleErrors.filter((e) => !e.startsWith("Failed to load resource"));
    expect(real, "console errors").toEqual([]);
  });
});
