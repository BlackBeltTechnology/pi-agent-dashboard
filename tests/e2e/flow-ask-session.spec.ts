import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { chipRun, pickFlow, waitForFlowsChip } from "./helpers/flows-chip.js";
import { byTestId, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

/**
 * Real pi-flows 0.14 engine running the baked `e2e:ask` flow: its single code
 * node calls `ctx.parent.ask({ question, options: [ship, rework], timeoutS,
 * default: rework })` (timeout = the task text). Started from the panel's Run
 * (an attached run, `notifyParent: true`), the step parks on the question:
 * the graph node turns asking, the card shows the Question block, the Agent
 * cards line counts it and the header reads waiting. Ask session posts a
 * `flow:ask` row into the chat; a reload replays the same question.
 * See change: adopt-flow-parent-mailbox (test-plan F14–F16; exemplars
 * flow-code-node-tools.spec.ts, flow-replay-after-flush.spec.ts).
 */

async function openSession(page: Page): Promise<{ sid: string }> {
  const card = await spawnFreshGitSession(page);
  await card.click();
  const sid = (await card.getAttribute("data-session-id")) ?? "";
  await page.evaluate((s) => {
    for (const kind of ["dashboard", "summary", "cards"]) localStorage.setItem(`dashboard:flow-${kind}-collapsed:${s}`, "false");
  }, sid);
  return { sid };
}

async function runAsk(page: Page, timeoutS: number): Promise<Locator> {
  await waitForFlowsChip(page);
  await chipRun(page).click();
  await pickFlow(page, "e2e:ask");
  await page.getByTestId("flow-launch-dialog").locator("input[type=text]").fill(String(timeoutS));
  await byTestId(page, "flowLaunchRun").click();
  const live = page.locator('[data-testid="flow-dashboard"][data-flow-mode="live"]');
  await expect(live.locator('[data-node="ask"]')).toHaveAttribute("data-asking", "", { timeout: 60_000 });
  return live;
}

test.describe("asking step end to end (L3: real engine, pi-flows 0.14)", () => {
  test("F14: the asking step shows everywhere, then times out to its default", async ({ page }) => {
    test.setTimeout(240_000);
    await openSession(page);
    const live = await runAsk(page, 20);
    await expect(live.locator('[data-step="ask"] [data-testid="flow-card-question"]')).toContainText("QUESTION");
    await expect(live.getByTestId("flow-agent-cards-toggle")).toContainText("1 question");
    await expect(live.getByTestId("flow-waiting-text")).toContainText("waiting for answer");

    const summary = page.locator('[data-testid="flow-dashboard"][data-flow-mode="summary"]');
    await expect(summary).toBeVisible({ timeout: 90_000 });
    await expect(summary.locator('[data-node="ask"]')).not.toHaveAttribute("data-asking", "");
    await expect(summary.locator('[data-step="ask"] [data-testid="flow-card-question-close"]')).toHaveText(
      "timed out, took default: rework",
    );
  });

  test("F15: Ask session posts the question into the chat and reads Sent", async ({ page }) => {
    test.setTimeout(240_000);
    await openSession(page);
    const live = await runAsk(page, 120);
    const ask = live.locator('[data-step="ask"] [data-testid="flow-question-ask"]');
    await ask.click();
    await expect(page.locator('[data-testid="custom-entry-card"]', { hasText: "flow:ask" }).first()).toContainText(
      "ship or rework",
      { timeout: 30_000 },
    );
    await expect(ask).toContainText("Sent", { timeout: 30_000 });
    await expect(ask).toBeDisabled();
    await page.getByTitle("Abort flow").click();
  });

  test("F16: a reload mid-question replays the same asking step", async ({ page }) => {
    test.setTimeout(240_000);
    const { sid } = await openSession(page);
    // pi persists custom entries only after an assistant message
    // (on-demand-session-replay KNOWN BLOCKER; see flow-replay-after-flush).
    await sendPrompt(page, "[[faux:plain-text]] go");
    await expect(page.getByText(/plain/i).first()).toBeVisible({ timeout: 60_000 });
    const live = await runAsk(page, 120);
    const remaining = async (scope: Locator) =>
      Number.parseInt(((await scope.locator('[data-step="ask"] [data-testid="flow-question-remaining"]').textContent()) ?? "").replace(/\D+/g, ""), 10);
    const before = await remaining(live);

    await page.reload();
    await byTestId(page, "headerAppBar").waitFor({ state: "visible" });
    await page.locator(`[data-testid="session-card-desktop"][data-session-id="${sid}"]`).click();
    const after = page.locator('[data-testid="flow-dashboard"][data-flow-mode="live"]');
    await expect(after.locator('[data-node="ask"]')).toHaveAttribute("data-asking", "", { timeout: 60_000 });
    await expect(after.locator('[data-step="ask"] [data-testid="flow-question-text"]')).toHaveText("E2E: ship or rework?");
    expect(Math.abs((await remaining(after)) - before)).toBeLessThanOrEqual(1);
    await page.getByTitle("Abort flow").click();
  });
});
