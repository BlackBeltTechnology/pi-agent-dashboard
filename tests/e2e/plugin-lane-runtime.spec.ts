import { expect, type Page, test } from "./fixtures.js";
import { openIdleGrid } from "./helpers/flow-card-grid.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";
import {
  buildNextVersionTarball,
  eventGroupsFile,
  extractOverInstalled,
  FLOWS_ID,
  installedDir,
  isAdmitted,
  LANE,
  laneRow,
  localFetch,
  openFirstBurst,
  restartServer,
  revokeLanePlugin,
  SKIP_NOT_RUNTIME_LANE,
  SUBAGENTS_ID,
  stagedTarball,
  trustLanePlugin,
} from "./helpers/plugin-lane.js";
import { containerSh, countLoads, pluginRow } from "./helpers/runtime-canary.js";

/**
 * L3 — the flows and subagents plugins delivered at RUNTIME (change: externalize-flows-and-subagents;
 * test-plan #F1 state, #F2, #F3, #F8, #F9, #X2; tasks 6.8–6.10, 6.13, 6.14).
 *
 * Harness: the RUNTIME lane — `scripts/e2e-plugin-lane.sh runtime` boots the docker harness from the removal tree, installs
 * both plugin tarballs as `pi-package` plugins and grants server trust + client pins through the trust endpoints.
 * Exemplar: runtime-plugin-app.spec.ts. Every test leaves the lane as it found it (both plugins trusted, original
 * tarball content, original groups file).
 */

const SUBAGENTS_PKG = "@blackbelt-technology/pi-dashboard-subagents-plugin";
const CLAIM_SUMMARY = /Explore: faux subagent probe/;
const SPAWN_TAIL = "subagent spawn complete";

test.beforeEach(() => {
  test.skip(LANE !== "runtime", SKIP_NOT_RUNTIME_LANE);
});

/** Revoke subagents trust, clear the groups file and restart, so the server boots with the plugin untrusted. */
async function bootSubagentsUntrusted(request: import("@playwright/test").APIRequestContext): Promise<void> {
  await revokeLanePlugin(request, SUBAGENTS_ID);
  containerSh("rm -f /home/pi/.pi/dashboard/custom-event-groups.json");
  await restartServer(request);
}

/** Put the lane back to its baseline: subagents trusted (server + pin) and running that way. */
async function restoreSubagents(request: import("@playwright/test").APIRequestContext): Promise<void> {
  await trustLanePlugin(request, SUBAGENTS_ID);
  await restartServer(request);
}

async function runAgentCall(page: Page): Promise<void> {
  // A freshly spawned session opens by itself; clicking its sidebar card is unnecessary (and see the CSS note in the report).
  await spawnFreshGitSession(page);
  await sendPrompt(page, "[[faux:subagent-spawn]] go");
  await expect(page.getByText(SPAWN_TAIL).first()).toBeVisible({ timeout: 120_000 });
}

test.describe("runtime-delivered flows + subagents plugins (removal-tree harness)", () => {
  test("F1: both plugins are pi-package, trusted and runtime-delivered", async ({ request }) => {
    for (const id of [FLOWS_ID, SUBAGENTS_ID]) {
      const row = await laneRow(request, id);
      expect(row, `${id} discovered`).toBeDefined();
      expect(row?.status?.source ?? row?.source, `${id} source`).toBe("pi-package");
      expect(row?.status?.client?.delivery, `${id} delivery`).toBe("runtime");
      expect(row?.status?.loaded, `${id} server entry loaded`).toBe(true);
    }
  });

  test("F2: an untrusted subagents plugin is inert — generic Agent row, refusal shown, no groups written", async ({ page, request }) => {
    test.setTimeout(300_000);
    try {
      await bootSubagentsUntrusted(request);
      const before = eventGroupsFile();
      const row = await laneRow(request, SUBAGENTS_ID);
      expect(row?.status?.error).toBe("server-untrusted");
      expect(row?.status?.client?.delivery).toBe("refused");
      // `disabled`: the server entry never loaded, so the structural reason wins over consent (`untrusted`).
      expect(["disabled", "untrusted"]).toContain(row?.status?.client?.refusedReason);

      await runAgentCall(page);
      await openFirstBurst(page);
      await expect(page.getByTestId("tool-call-step").filter({ hasText: /\bAgent\b/ }).first()).toBeVisible();
      await expect(page.getByText(CLAIM_SUMMARY)).toHaveCount(0);
      await expect(page.locator('button[title="Open subagent detail"]')).toHaveCount(0);

      // The Plugins tab offers consent, naming the refusal; nothing was written to the groups file.
      await page.goto("/settings/plugins");
      await expect(page.getByTestId(`plugin-trust-panel-${SUBAGENTS_ID}`)).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId(`plugin-trust-server-${SUBAGENTS_ID}`)).toBeVisible();
      expect(eventGroupsFile()).toBe(before);
      expect(eventGroupsFile()).not.toContain('"subagents"');
    } finally {
      await restoreSubagents(request);
    }
  });

  test("F3: trust activates without a page reload — groups only after the restart that loads the server entry, claims on the pin", async ({ page, request }) => {
    test.setTimeout(300_000);
    try {
      await bootSubagentsUntrusted(request);
      await runAgentCall(page);
      await openFirstBurst(page);
      await expect(page.getByText(CLAIM_SUMMARY)).toHaveCount(0);
      const loads = countLoads(page);
      const loadsBefore = loads.count;

      // 1. Server trust alone: nothing changes live — the server entry registers HTTP routes, which cannot be added to a
      //    running server (it needs a restart), so no groups are written and no claim renders.
      expect(localFetch("POST", `/api/plugins/${SUBAGENTS_ID}/trust`, JSON.stringify({ server: true })).status).toBe(200);
      expect(eventGroupsFile()).not.toContain('"subagents"');
      await expect(page.getByText(CLAIM_SUMMARY)).toHaveCount(0);

      // 2. The restart loads the entry: groups land in the file; the client is still unpinned, so the row stays generic.
      await restartServer(request);
      const groups = eventGroupsFile();
      expect(groups).toContain('"subagents"');
      expect(groups).toContain('"diagnostics"');
      expect((await laneRow(request, SUBAGENTS_ID))?.status?.client?.refusedReason).toBe("untrusted");
      await expect(page.getByText(CLAIM_SUMMARY)).toHaveCount(0);

      // 3. The pin: the claim renderer takes over after `plugins_changed` — the page never navigated.
      await trustLanePlugin(request, SUBAGENTS_ID, { server: false });
      await expect(page.getByText(CLAIM_SUMMARY).first()).toBeVisible({ timeout: 30_000 });
      expect(loads.count).toBe(loadsBefore);
    } finally {
      await restoreSubagents(request);
    }
  });

  test("F8: a dashboard-initiated update by the local operator re-pins — still admitted, claims render", async ({ page, request }) => {
    test.setTimeout(300_000);
    const key = SUBAGENTS_PKG.replace("/", "__");
    try {
      const before = await laneRow(request, SUBAGENTS_ID);
      const oldSha = before?.status?.client?.sha256;
      expect(before?.status?.client?.delivery).toBe("runtime");

      // Make a v+1 "published": the lane npm shim answers `npm view` / `npm install` from this drop (docker/lane-npm.sh).
      const next = buildNextVersionTarball(SUBAGENTS_ID, "0.11.1");
      containerSh(`mkdir -p ~/.pi/lane-update && cp ${next} ~/.pi/lane-update/${key}.tgz && printf 0.11.1 > ~/.pi/lane-update/${key}.version`);

      // The package-view update, issued as the local operator (loopback from inside the container — `isLocallyTrusted`).
      const res = localFetch("POST", "/api/packages/update", JSON.stringify({ source: `npm:${SUBAGENTS_PKG}`, scope: "global" }));
      expect(res.status, res.body).toBe(202);

      await expect
        .poll(async () => (await laneRow(request, SUBAGENTS_ID))?.status?.client?.sha256, { timeout: 90_000, intervals: [1_000] })
        .not.toBe(oldSha);
      expect(containerSh(`node -p 'require("${installedDir(SUBAGENTS_ID)}/package.json").version'`)).toBe("0.11.1");

      const after = await laneRow(request, SUBAGENTS_ID);
      expect(after?.status?.client?.refusedReason).toBeUndefined();
      expect(after?.status?.client?.delivery).toBe("runtime");

      await runAgentCall(page);
      await openFirstBurst(page);
      await expect(page.getByText(CLAIM_SUMMARY).first()).toBeVisible({ timeout: 30_000 });
    } finally {
      containerSh(`rm -f ~/.pi/lane-update/${key}.tgz ~/.pi/lane-update/${key}.version`);
      extractOverInstalled(SUBAGENTS_ID, stagedTarball(SUBAGENTS_ID));
      await trustLanePlugin(request, SUBAGENTS_ID, { server: false });
      await restartServer(request).catch(() => {});
    }
  });

  test("F9: a pinned plugin stylesheet cannot hide a host element — sidebar visible, flows claim styled (1440×900)", async ({ page, request }) => {
    test.setTimeout(300_000);
    for (const id of [FLOWS_ID, SUBAGENTS_ID]) expect(await isAdmitted(request, id), `${id} pinned + admitted`).toBe(true);
    await page.setViewportSize({ width: 1440, height: 900 });
    const { panel } = await openIdleGrid(page, { openCards: false });

    // Host sidebar: the flex wrapper around the seam (ResizableSidebar). Unlayered plugin utilities used to hide it.
    const sidebar = page.getByTestId("drag-handle").locator("xpath=..");
    await expect(sidebar).toBeVisible();
    const sb = await sidebar.evaluate((el) => ({ display: getComputedStyle(el).display, width: el.getBoundingClientRect().width }));
    expect(sb.display).not.toBe("none");
    expect(sb.width).toBeGreaterThan(0);

    // Flows claim styled: the dashboard root's `px-3 py-2 border-b` (plugin utilities) resolve to non-default values.
    const style = await panel.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { pl: cs.paddingLeft, pt: cs.paddingTop, bb: cs.borderBottomWidth };
    });
    expect(style).toEqual({ pl: "12px", pt: "8px", bb: "1px" });
  });

  test("X2: a terminal update (v+1 over the install) needs a re-pin — pin-mismatch, Trust this version, generic rows", async ({ page, request }) => {
    test.setTimeout(300_000);
    try {
      expect(await isAdmitted(request, SUBAGENTS_ID)).toBe(true);
      extractOverInstalled(SUBAGENTS_ID, buildNextVersionTarball(SUBAGENTS_ID, "0.11.2"));

      // The next status read rehashes the package.
      await expect
        .poll(async () => (await pluginRow(request, SUBAGENTS_ID))?.status?.client?.refusedReason, { timeout: 30_000, intervals: [1_000] })
        .toBe("pin-mismatch");

      await page.goto("/settings/plugins");
      const trust = page.getByTestId(`plugin-trust-${SUBAGENTS_ID}`);
      await expect(trust).toBeVisible({ timeout: 30_000 });
      await expect(trust).toHaveText(/Trust this version/);

      await runAgentCall(page);
      await openFirstBurst(page);
      await expect(page.getByText(CLAIM_SUMMARY)).toHaveCount(0);
    } finally {
      extractOverInstalled(SUBAGENTS_ID, stagedTarball(SUBAGENTS_ID));
      await trustLanePlugin(request, SUBAGENTS_ID, { server: false });
      await restartServer(request).catch(() => {});
    }
  });
});
