import { PLUGIN_ABSENT_FLOW_EVENT_TYPE, PLUGIN_ABSENT_TAIL } from "../../qa/fixtures/faux-scenarios.js";
import { expect, type Page, test } from "./fixtures.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";
import { LANE, LANE_PLUGIN_IDS, restartServer, SKIP_NOT_ABSENT_LANE } from "./helpers/plugin-lane.js";
import { collectConsoleErrors, containerSh } from "./helpers/runtime-canary.js";

/**
 * L3 — the dashboard runs with BOTH the flows and subagents plugins absent
 * (change: externalize-flows-and-subagents; test-plan #F6, #F7; tasks 6.3, 6.11, 6.12).
 *
 * Harness: the ABSENT lane — `scripts/e2e-plugin-lane.sh absent` boots the docker harness from the removal tree
 * (no workspace copy of either plugin, nothing installed as a pi-package). Exemplar: flows-plugin-toggle-hidden.spec.ts.
 * The `[[faux:plugin-absent-transcript]]` scenario leaves `Agent`, `AgentControl`, `flow_run`, `flow_write` calls and
 * two `flow-event` custom entries in the transcript — the residue of a session that ran with the plugins.
 */

const GROUP_ID = "e2e-flow-events";
const GROUP_LABEL = "E2E flow events";
const GROUPS_FILE = "/home/pi/.pi/dashboard/custom-event-groups.json";

test.beforeEach(() => {
  test.skip(LANE !== "absent", SKIP_NOT_ABSENT_LANE);
});

const flowEventCards = (page: Page) => page.locator('[data-testid="custom-entry-card"]', { hasText: PLUGIN_ABSENT_FLOW_EVENT_TYPE });
const errorCards = (page: Page) =>
  page.locator('[data-testid="shell-error-fallback"], [data-testid="overlay-claim-error"], [data-testid="chat-scroll-container"] [role="alert"]');

async function openSession(page: Page, sid: string): Promise<void> {
  await page.locator(`[data-testid="session-card-desktop"][data-session-id="${sid}"]`).click();
  await expect(page.getByText(PLUGIN_ABSENT_TAIL).first()).toBeVisible({ timeout: 60_000 });
}

async function runTranscript(page: Page): Promise<string> {
  const card = await spawnFreshGitSession(page);
  const sid = (await card.getAttribute("data-session-id")) ?? "";
  await card.click();
  await sendPrompt(page, "[[faux:plugin-absent-transcript]] go");
  await expect(page.getByText(PLUGIN_ABSENT_TAIL).first()).toBeVisible({ timeout: 120_000 });
  return sid;
}

test.describe("both plugins absent (removal-tree harness)", () => {
  test("F6: Agent / AgentControl / flow_run / flow_write rows settle — no error card, console error, failed request or FLOWS subcard", async ({ page, request }) => {
    test.setTimeout(240_000);
    // Neither plugin is discovered at all.
    const plugins = ((await (await request.get("/api/plugins")).json()) as { plugins?: Array<{ id: string }> }).plugins ?? [];
    for (const id of LANE_PLUGIN_IDS) expect(plugins.map((p) => p.id), `${id} must be absent`).not.toContain(id);

    // Baseline: the harness answers a few 4xx whenever a session opens, regardless of plugins (`/api/pair/pending` 401,
    // `/api/browser/profiles` 404, empty-`cwd` folder/git probes 400 — the default harness shows the same). A control
    // session (plain text) records them first and they are excluded, so "0 failed requests" means none ATTRIBUTABLE to the
    // transcript or the missing plugins.
    const keyOf = (method: string, url: string) => `${method} ${new URL(url).pathname}`;
    const baseline = new Set<string>();
    const failed: string[] = [];
    let recording: "baseline" | "run" = "baseline";
    page.on("response", (r) => {
      if (r.status() < 400) return;
      const key = keyOf(r.request().method(), r.url());
      if (recording === "baseline") baseline.add(key);
      else if (!baseline.has(key)) failed.push(`${r.status()} ${key}`);
    });
    const consoleErrors = collectConsoleErrors(page);
    await spawnFreshGitSession(page);
    await sendPrompt(page, "[[faux:plain-text]] go");
    await expect(page.getByText(/plain/i).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(2_000);
    recording = "run";
    consoleErrors.length = 0;

    const sid = await runTranscript(page);
    // Replay path: a fresh load renders the same transcript from the persisted entries.
    await page.reload();
    await openSession(page, sid);

    // Every tool row settled (a running row carries the stop control) and the rows are really there.
    await expect(page.getByTestId("tool-stop-button")).toHaveCount(0);
    await expect(page.locator('[data-testid="tool-burst-group"], [data-testid="tool-call-step"]').first()).toBeVisible();
    await expect(errorCards(page)).toHaveCount(0);
    await expect(page.getByTestId("flows-context-group")).toHaveCount(0);
    await expect(page.getByTestId("flows-chip-status")).toHaveCount(0);
    // "Failed to load resource" console lines mirror the failed responses (checked above); anything else is a real error.
    const realConsoleErrors = consoleErrors.filter((e) => !e.startsWith("Failed to load resource"));
    expect({ realConsoleErrors, failed }, "console errors / new failed (4xx/5xx) requests").toEqual({ realConsoleErrors: [], failed: [] });
  });

  test("F7: flow-event entries fall back to the generic custom-entry card; hidden once their user group is toggled off", async ({ page, request }) => {
    test.setTimeout(300_000);
    const original = containerSh(`if [ -f ${GROUPS_FILE} ]; then base64 < ${GROUPS_FILE} | tr -d '\\n'; else echo ABSENT; fi`);
    containerSh(
      `node -e 'const fs=require("fs"),f=process.argv[1];let o={version:1,groups:[],seenShippedIds:[]};try{o=JSON.parse(fs.readFileSync(f,"utf8"))}catch{};o.groups=(o.groups||[]).filter(g=>g.id!==process.argv[2]);o.groups.unshift({id:process.argv[2],label:process.argv[3],pattern:"^flow-event$",default:true});fs.writeFileSync(f,JSON.stringify(o,null,2))' ${GROUPS_FILE} ${GROUP_ID} '${GROUP_LABEL}'`,
    );
    try {
      await restartServer(request); // groups are read once per process
      await runTranscript(page);

      // Visible: the entries render through the generic custom-entry fallback. The scenario's own two plus the entries the
      // real `flow_run` call produced (the flow engine is a pi extension, independent of the dashboard plugin).
      await expect.poll(() => flowEventCards(page).count(), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
      const visible = await flowEventCards(page).count();

      // Toggle the user group off through the View popover (live, no navigation).
      await expect(async () => {
        await page.getByRole("button", { name: "View", exact: true }).first().click();
        const popover = page.locator('[data-testid="chat-view-popover"]');
        await popover.waitFor({ state: "visible", timeout: 15_000 });
        const box = popover.getByRole("checkbox", { name: GROUP_LABEL });
        // The checkbox is React-controlled over a WS round trip: click, then poll (`uncheck()` asserts the flip at once).
        if (await box.isChecked()) await box.click();
        await expect(box).not.toBeChecked({ timeout: 5_000 });
      }).toPass({ timeout: 30_000 });
      await expect(flowEventCards(page)).toHaveCount(0);
      // The rest of the transcript is untouched.
      await expect(page.getByText(PLUGIN_ABSENT_TAIL).first()).toBeVisible();

      // Restore the toggle (preference persists per browser profile).
      await expect(async () => {
        const box = page.locator('[data-testid="chat-view-popover"]').getByRole("checkbox", { name: GROUP_LABEL });
        if (!(await box.isChecked())) await box.click();
        await expect(box).toBeChecked({ timeout: 5_000 });
      }).toPass({ timeout: 30_000 });
      await expect(flowEventCards(page)).toHaveCount(visible, { timeout: 15_000 });
    } finally {
      containerSh(original === "ABSENT" ? `rm -f ${GROUPS_FILE}` : `printf '%s' '${original}' | base64 -d > ${GROUPS_FILE}`);
      await restartServer(request).catch(() => {});
    }
  });
});
