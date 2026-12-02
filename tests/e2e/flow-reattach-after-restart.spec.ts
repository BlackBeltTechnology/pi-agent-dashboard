import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { chipRun, pickFlow, waitForFlowsChip } from "./helpers/flows-chip.js";
import { byTestId, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

/**
 * A run still live in pi reattaches after a dashboard restart through the
 * bridge's `flow_run_snapshot` (F5), and a run aborted from the dashboard
 * stays closed across the restart (F6).
 * See change: fix-flow-reattach-per-run-state (test-plan F5, F6; exemplars
 * acp-restart-midturn.spec.ts, flow-replay-after-flush.spec.ts,
 * flow-abort-plugin-action.spec.ts).
 */
// Marker the plain-text faux scenario streams (qa/fixtures/faux-scenarios.ts).
const PLAIN_TEXT_MARKER = "The quick brown faux jumps over the lazy dog.";

async function serverPid(page: Page): Promise<number | null> {
  try {
    const res = await page.request.get("/api/health", { timeout: 5_000 });
    if (!res.ok()) return null;
    return ((await res.json()) as { pid?: number }).pid ?? null;
  } catch {
    return null;
  }
}

async function restartAndReopen(page: Page, sid: string): Promise<void> {
  const before = await serverPid(page);
  expect(before).not.toBeNull();
  await page.request.post("/api/restart", { timeout: 10_000 }).catch(() => {});
  await expect
    .poll(
      async () => {
        const p = await serverPid(page);
        return p !== null && p !== before;
      },
      { timeout: 90_000, intervals: [1_000] },
    )
    .toBe(true);
  await page.reload();
  await byTestId(page, "headerAppBar").waitFor({ state: "visible" });
  const same = page.locator(`[data-testid="session-card-desktop"][data-session-id="${sid}"]`);
  await expect(same).toBeVisible({ timeout: 60_000 });
  await same.click();
}

async function openSession(page: Page): Promise<string> {
  const card = await spawnFreshGitSession(page);
  await card.click();
  const sid = (await card.getAttribute("data-session-id")) ?? "";
  await page.evaluate((s) => {
    for (const kind of ["dashboard", "summary", "cards"]) localStorage.setItem(`dashboard:flow-${kind}-collapsed:${s}`, "false");
  }, sid);
  return sid;
}

test.describe("flow reattach after a server restart (L3)", () => {
  test("F5: a live run waiting on a question reattaches with its cards", async ({ page }) => {
    test.setTimeout(300_000);
    const sid = await openSession(page);
    await waitForFlowsChip(page);
    await chipRun(page).click();
    await pickFlow(page, "e2e:ask");
    await page.getByTestId("flow-launch-dialog").locator("input[type=text]").fill("240");
    await byTestId(page, "flowLaunchRun").click();
    const live = page.locator('[data-testid="flow-dashboard"][data-flow-mode="live"]');
    await expect(live.locator('[data-node="ask"]')).toHaveAttribute("data-status", "running", { timeout: 60_000 });

    await restartAndReopen(page, sid);

    const after = page.locator('[data-testid="flow-dashboard"][data-flow-mode="live"]');
    await expect(after.locator('[data-node="ask"]')).toHaveAttribute("data-status", "running", { timeout: 60_000 });
    await expect(after.locator('[data-step="ask"]')).toBeVisible();
    await expect(page.getByTestId("flow-dashboard")).toHaveCount(1);
    await page.getByTitle("Abort flow").click();
  });

  test("F6: a run aborted from the dashboard does not reopen after a restart", async ({ page }) => {
    test.setTimeout(300_000);
    const sid = await openSession(page);
    // pi persists custom entries only after an assistant message, so the run
    // and its close are both on disk for the post-restart replay.
    await sendPrompt(page, "[[faux:plain-text]] go");
    // The assistant's own reply (never the echoed prompt), so the run's
    // entries are persisted before the restart.
    await expect(page.getByText(PLAIN_TEXT_MARKER).first()).toBeVisible({ timeout: 60_000 });
    await waitForFlowsChip(page);
    await chipRun(page).click();
    await pickFlow(page, "slow");
    await byTestId(page, "flowLaunchRun").click();
    const abort = page.getByTitle("Abort flow");
    await expect(abort).toBeVisible({ timeout: 30_000 });
    await abort.click();
    await expect(page.getByTestId("flow-dashboard")).toHaveCount(0, { timeout: 30_000 });

    await restartAndReopen(page, sid);

    await expect(page.getByTestId("flows-context-group")).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId("flow-dashboard")).toHaveCount(0);
    await expect(page.getByTestId("flows-chip-flow")).toHaveCount(0);
  });
});
