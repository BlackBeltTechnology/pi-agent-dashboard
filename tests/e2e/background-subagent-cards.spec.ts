/**
 * L3 — background-subagent chat rows against the REAL producer (harness pins
 * `@blackbelt-technology/pi-dashboard-subagents` 0.8.1): the `AgentControl`
 * tool-renderer claim, the `subagents:mail` push card and the `subagents:run`
 * entry card all render the shared background row instead of raw text or the
 * generic "extension entry" card.
 *
 * Drivers: `[[faux:subagent-background-wait]]` starts two background children
 * (`subagent-slow-inner`, ~6 s) then `AgentControl({ action: "wait", ids })`;
 * `[[faux:subagent-background]]` starts one and ends its turn, so the child
 * finishes with NO wait active → the producer pushes `subagents:mail` and
 * appends `subagents:run`.
 *
 * Covers background-subagent-ux test-plan #F8 (AgentControl rows), #F9 (mail
 * card), #F10 (run entry). The row's "tick" is `data-state="completed"`.
 * Also covers fix-background-subagent-ux-regressions #F1: while the wait still
 * blocks, its rows read running (titled with the subagent type), never stopped.
 * add-designed-subagent-cards: rows are `roster-row` (finished = `data-state="done"`,
 * outcome in `roster-outcome`); #F3 expands a reloaded run card through the payload
 * route (`GET /api/sessions/<sid>/entry/<id>`) and shows its "Run timeline".
 *
 * Harness: baseURL comes from `.pi-test-harness.json` via Playwright config —
 * never hardcode :18000. Exemplars: `custom-entry-web-search.spec.ts`,
 * `background-subagents.spec.ts`. See change: background-subagent-ux.
 */
import type { Locator, Page } from "@playwright/test";
import { SUBAGENT_BACKGROUND_TAIL, SUBAGENT_BACKGROUND_WAIT_TAIL } from "../../qa/fixtures/faux-scenarios.js";
import { expect, test } from "./fixtures.js";
import { sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

/** The slow inner child's final text — the result line every completed row shows. */
const RESULT_LINE = "slow inner complete";

test.setTimeout(180_000);

test.beforeEach(async ({ page }) => {
  // The container seeds NO display prefs; without toolResults no tool card body
  // renders. Send a COMPLETE prefs object (see pi-1-6-floor-smoke.spec.ts).
  const res = await page.request.patch("/api/preferences/display", {
    data: { reasoning: true, toolResults: true, toolCalls: { read: true, bash: true, edit: true, agent: true, generic: true } },
  });
  expect(res.ok()).toBeTruthy();
});

async function startScenario(page: Page, prompt: string): Promise<void> {
  const card = await spawnFreshGitSession(page);
  await card.click();
  await page.keyboard.press("Escape").catch(() => {});
  await sendPrompt(page, prompt);
}

/** Open collapsed bursts / the named tool row until `target` is visible. */
async function reveal(page: Page, target: Locator, toolName: string): Promise<void> {
  const row = page.locator(`[data-testid="tool-call-step"][data-tool-name="${toolName}"]`).first();
  await expect(async () => {
    if (await target.first().isVisible()) return;
    // The lazy renderer chunk may still be loading inside an expanded row.
    if (await target.first().waitFor({ state: "visible", timeout: 1_000 }).then(() => true, () => false)) return;
    // The row may sit inside a collapsed "N tool calls" burst: open bursts first.
    const bursts = page.getByTestId("tool-burst-group");
    for (let i = 0; i < (await bursts.count()); i++) {
      const burst = bursts.nth(i);
      if ((await burst.getByTestId("tool-burst-body").count()) === 0) await burst.getByTestId("tool-burst-header").click();
    }
    await expect(row).toBeVisible({ timeout: 2_000 });
    if (!(await target.first().isVisible())) await row.locator("button").first().click();
    await expect(target.first()).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 60_000 });
}

type RowSample = { state: string | null; title: string | null };

/** Sample the wait card's rows every 250 ms until the wait returns (the parent `tail` shows). */
async function sampleRowsWhileBlocking(page: Page, control: Locator, toolRow: Locator, tail: Locator): Promise<RowSample[]> {
  const seen: RowSample[] = [];
  const deadline = Date.now() + 90_000;
  while (Date.now() < deadline && !(await tail.isVisible())) {
    if (!(await control.first().isVisible()) && (await toolRow.isVisible())) await toolRow.locator("button").first().click().catch(() => {});
    const rows = control.getByTestId("roster-row");
    const sample: RowSample[] = [];
    for (let i = 0; i < (await rows.count().catch(() => 0)); i++) {
      const row = rows.nth(i);
      sample.push({
        state: await row.getAttribute("data-state").catch(() => null),
        title: await row.getByTestId("roster-row-title").textContent().catch(() => null),
      });
    }
    // Only samples taken while the wait still blocks count.
    if (!(await tail.isVisible())) seen.push(...sample);
    await page.waitForTimeout(250);
  }
  return seen;
}

test.describe("background subagent rows in the chat (real producer 0.8.1)", () => {
  test("#F8 AgentControl wait over two bg ids renders two result rows, no raw block", async ({ page }) => {
    await startScenario(page, "[[faux:subagent-background-wait]] go");
    // The wait returns once both ~6 s children finish; the parent then ends with its tail.
    await expect(page.getByText(SUBAGENT_BACKGROUND_WAIT_TAIL).first()).toBeVisible({ timeout: 90_000 });

    const control = page.getByTestId("agent-control");
    await reveal(page, control, "AgentControl");
    await expect(control).toHaveCount(1);
    await expect(control.getByTestId("agent-control-header")).toContainText("Wait");
    const rows = control.getByTestId("roster-row");
    await expect(rows).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      await expect(rows.nth(i)).toHaveAttribute("data-state", "done");
      await expect(rows.nth(i).getByTestId("roster-outcome")).toContainText(RESULT_LINE);
    }
    await expect(control.getByTestId("agent-control-plain")).toHaveCount(0);
    await expect(page.getByTestId("agent-control-plain")).toHaveCount(0);
    // No raw `[bg-xxxxxx]` result block anywhere in the chat.
    await expect(page.locator("body")).not.toContainText(/\[bg-[0-9a-f]{6}\]/);
  });

  test("#F1 (fix) a blocking wait shows its agents running, never stopped", async ({ page }) => {
    await startScenario(page, "[[faux:subagent-background-wait]] go");
    const tail = page.getByText(SUBAGENT_BACKGROUND_WAIT_TAIL).first();
    const control = page.getByTestId("agent-control");
    const toolRow = page.locator('[data-testid="tool-call-step"][data-tool-name="AgentControl"]').first();
    const seen = await sampleRowsWhileBlocking(page, control, toolRow, tail);
    await expect(tail).toBeVisible();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.filter((s) => s.state === "stopped")).toEqual([]);
    expect(seen.some((s) => s.state === "running" && s.title === "Explore")).toBe(true);
    for (const s of seen.filter((x) => x.state === "running")) expect(s.title).toBe("Explore");

    await reveal(page, control, "AgentControl");
    const rows = control.getByTestId("roster-row");
    await expect(rows).toHaveCount(2);
    for (let i = 0; i < 2; i++) await expect(rows.nth(i)).toHaveAttribute("data-state", "done");
  });

  test("#F9 a finish with no wait active pushes a mail card with one tick row", async ({ page }) => {
    await startScenario(page, "[[faux:subagent-background]] go");
    await expect(page.getByText(SUBAGENT_BACKGROUND_TAIL).first()).toBeVisible({ timeout: 60_000 });

    const mail = page.getByTestId("subagent-mail-card");
    await expect(mail).toHaveCount(1, { timeout: 90_000 });
    await expect(mail).toContainText("Background subagent updates");
    await expect(mail).toContainText("· 1 event");
    await expect(mail).not.toContainText("· 1 events");
    const rows = mail.getByTestId("roster-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("data-state", "done");
    await expect(page.getByText("AgentControl(")).toHaveCount(0);
    await expect(page.locator('[data-testid="custom-entry-card"]', { hasText: "subagents:mail" })).toHaveCount(0);
  });

  test("#F10 a completed run appends one subagents:run row, not a generic entry card", async ({ page }) => {
    await startScenario(page, "[[faux:subagent-background]] go");
    await expect(page.getByText(SUBAGENT_BACKGROUND_TAIL).first()).toBeVisible({ timeout: 60_000 });

    const run = page.getByTestId("subagent-run-card");
    await expect(run).toHaveCount(1, { timeout: 90_000 });
    const rows = run.getByTestId("roster-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveAttribute("data-state", "done");
    await expect(run.getByTestId("roster-outcome")).toContainText(RESULT_LINE);
    await expect(page.locator('[data-testid="custom-entry-card"]', { hasText: "subagents:run" })).toHaveCount(0);
    await expect(page.getByTestId("subagent-entry-plain")).toHaveCount(0);
  });

  test("#F3 a reloaded run card loads its full entry and timeline on demand", async ({ page }) => {
    await startScenario(page, "[[faux:subagent-background]] go");
    await expect(page.getByText(SUBAGENT_BACKGROUND_TAIL).first()).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("subagent-run-card")).toHaveCount(1, { timeout: 90_000 });

    // Replay: the card now renders from the projected body, its agent from replayed state.
    await page.reload();
    const run = page.getByTestId("subagent-run-card");
    await expect(run).toHaveCount(1, { timeout: 60_000 });
    const entryRequests: string[] = [];
    page.on("request", (r) => {
      if (/\/api\/sessions\/[^/]+\/entry\/[^/?]+/.test(r.url())) entryRequests.push(r.url());
    });
    const response = page.waitForResponse((r) => /\/api\/sessions\/[^/]+\/entry\/[^/?]+/.test(r.url()), { timeout: 30_000 });
    await run.getByTestId("run-details-toggle").click();
    expect((await response).status()).toBe(200);
    await expect(run.getByTestId("run-timeline")).toBeVisible({ timeout: 15_000 });
    await expect(run.getByTestId("entry-line").first()).toBeVisible();
    await expect(run.getByTestId("roster-outcome")).toContainText(RESULT_LINE);
    expect(entryRequests).toHaveLength(1);
    // The agent is in plugin state after replay → Open is enabled and same-tab.
    await expect(run.getByTestId("roster-open")).toHaveAttribute("href", /^\/session\/[^/]+\/subagent\/[^/]+$/);
    await expect(run.getByTestId("roster-open-disabled")).toHaveCount(0);
  });
});
