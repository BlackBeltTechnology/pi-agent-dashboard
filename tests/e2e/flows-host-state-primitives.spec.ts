import { execFileSync } from "node:child_process";
import type { APIRequestContext } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { openIdleGrid } from "./helpers/flow-card-grid.js";
import { FIXTURE_GIT, spawnFreshGitSession } from "./helpers/index.js";
import { FLOWS_ID, isAdmitted, LANE, trustLanePlugin } from "./helpers/plugin-lane.js";
import { closeSessionMenu, flowMenuItem, openSessionMenu, sessionMenuPanel } from "./helpers/session-actions-menu.js";

/**
 * L3 — the runtime-delivered, trusted flows plugin reads host state through the UI primitive registry
 * (change: externalize-flows-and-subagents; test-plan #F4, #F5).
 *
 * Runs against the runtime plugin lane (`scripts/e2e-plugin-lane.sh runtime`: the flows plugin installed as a
 * `pi-package` and trusted) — there it asserts `client.delivery: "runtime"` and trusts the plugin when needed. On the
 * default harness (flows bundled) it runs the same assertions. Exemplar: runtime-plugin-app.spec.ts.
 */

const sh = (script: string): string => execFileSync("docker", ["exec", resolveContainer(), "bash", "-c", script], { encoding: "utf8" }).trim();

/** In the runtime lane: the flows plugin must be admitted as a runtime client before the page loads. */
async function ensureFlowsRuntime(request: APIRequestContext): Promise<void> {
  if (LANE !== "runtime") return;
  if (!(await isAdmitted(request, FLOWS_ID))) await trustLanePlugin(request, FLOWS_ID);
  expect(await isAdmitted(request, FLOWS_ID)).toBe(true);
}

test.describe("runtime flows plugin host-state primitives (L3)", () => {
  test("F4: the flows menu item renders in menu mode via ui:use-action-list-menu and closes the host menu on activation", async ({ page, request }) => {
    test.setTimeout(180_000);
    await ensureFlowsRuntime(request);
    // The flows menu entry exists for FLOWLESS sessions only (edit mode on => "New flow…"): park the fixture's flows dir
    // for the session's lifetime (same staging as flows-dock-chip.spec.ts F3) so no extra folder is pinned.
    const GLOBAL = '"$HOME/.pi/agent/settings.json"';
    const flowsDir = `${FIXTURE_GIT}/.pi/flows/flows`;
    const parked = "/tmp/e2e-flows-parked-f4";
    const saved = sh(`if [ -f ${GLOBAL} ]; then base64 -w0 ${GLOBAL}; else echo ABSENT; fi`);
    sh(
      `node -e 'const fs=require("fs"),p=require("path"),f=process.argv[1];let o={};try{o=JSON.parse(fs.readFileSync(f,"utf8"))}catch{};o.flows={...(o.flows||{}),editFlow:true};fs.mkdirSync(p.dirname(f),{recursive:true});fs.writeFileSync(f,JSON.stringify(o,null,2))' ${GLOBAL}`,
    );
    sh(`rm -rf ${parked} && mv ${flowsDir} ${parked}`);
    try {
      const card = await spawnFreshGitSession(page);
      await card.click();
      const panel = await openSessionMenu(page, card);
      // Menu mode = a vertical list of role="menuitem" buttons (the standalone ui:action-list is a horizontal chip row).
      const item = flowMenuItem(page, /new flow/i);
      await expect(item.first()).toBeVisible({ timeout: 60_000 });
      await expect(panel.getByRole("menuitem").first()).toBeVisible();
      await item.first().click();
      // After activation the host menu is closed.
      await expect(sessionMenuPanel(page)).toHaveCount(0, { timeout: 10_000 });
    } finally {
      await closeSessionMenu(page).catch(() => {});
      sh(`if [ -d ${parked} ]; then rm -rf ${flowsDir} && mv ${parked} ${flowsDir}; fi`);
      sh(saved === "ABSENT" ? `rm -f ${GLOBAL}` : `printf '%s' '${saved}' | base64 -d > ${GLOBAL}`);
    }
  });

  test("F5: at 390×844 the flow dashboard renders its mobile layout (ui:use-is-mobile), not the desktop one", async ({ page, request }) => {
    test.setTimeout(180_000);
    await ensureFlowsRuntime(request);
    await openIdleGrid(page, { openCards: false }); // attaches the idle flow (persisted per session in localStorage)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload();
    await expect(page.getByTestId("flow-dashboard-mobile-bar")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("flow-dashboard")).toHaveCount(0);
  });
});
