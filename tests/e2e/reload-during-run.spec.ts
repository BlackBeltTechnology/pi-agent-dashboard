/**
 * A reload never kills running work and never clears the transcript, end to end.
 *
 * #F1: reload clicked while a flow runs on a headless session is DEFERRED (one
 *      pending `/reload` row), the flow finishes normally (summary, not
 *      aborted), then exactly one `/reload` completes.
 * #F2: an idle headless reload (kill-and-respawn) never renders an empty
 *      transcript, and afterwards shows at least as many rows, with no
 *      duplicate row keys.
 *
 * Uses the baked `e2e:slow` flow (one code step waiting up to 60 s) so the run
 * is still live when the reload is requested. Exemplar:
 * headless-reload-dispatch.spec.ts. See change: fix-reload-during-run.
 */
import { expect, type Page, test } from "./fixtures.js";
import { chipRun, pickFlow, waitForFlowsChip } from "./helpers/flows-chip.js";
import { byTestId, gotoDashboard, sendPrompt, spawnFreshGitSession } from "./helpers/index.js";

const PLAIN_TEXT_MARKER = "The quick brown faux jumps over the lazy dog.";

async function setSpawnStrategy(page: Page, strategy: string): Promise<string> {
  return page.evaluate(async (next: string) => {
    const cur = await (await fetch("/api/config")).json();
    const prev = cur?.data?.spawnStrategy ?? "tmux";
    await fetch("/api/config", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ spawnStrategy: next }),
    });
    return prev as string;
  }, strategy);
}

async function dismissOverlays(page: Page): Promise<void> {
  for (let i = 0; i < 3; i++) {
    const overlay = page.getByTestId("propose-dialog-overlay");
    if (!(await overlay.isVisible().catch(() => false))) return;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
  }
}

/** Every rendered `/reload` command-feedback row, with its status label. */
async function reloadPills(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll("code"))
      .filter((c) => c.textContent?.trim() === "/reload")
      .map((c) => c.nextElementSibling?.textContent?.trim() ?? ""),
  );
}

async function sessionStatus(page: Page, sessionId: string): Promise<string> {
  return page.evaluate(async (sid: string) => {
    const body = (await (await fetch("/api/sessions")).json()) as { data?: Array<{ id: string; status?: string }> };
    return (body.data ?? []).find((s) => s.id === sid)?.status ?? "missing";
  }, sessionId);
}

async function headlessSession(page: Page): Promise<string> {
  const card = await spawnFreshGitSession(page);
  const sid = (await card.getAttribute("data-session-id")) ?? "";
  expect(sid).toBeTruthy();
  await card.click();
  await dismissOverlays(page);
  return sid;
}

test.describe("reload during a run (L3)", () => {
  test("#F1 reload while a flow runs is deferred; the flow ends normally; then one /reload completes", async ({ page }) => {
    test.setTimeout(300_000);
    await gotoDashboard(page);
    const previous = await setSpawnStrategy(page, "headless");
    try {
      const sid = await headlessSession(page);
      await page.evaluate((s) => localStorage.setItem(`dashboard:flow-dashboard-collapsed:${s}`, "false"), sid);

      await waitForFlowsChip(page);
      await chipRun(page).click();
      await pickFlow(page, "slow");
      await byTestId(page, "flowLaunchRun").click();
      await expect(page.locator('[data-testid="flow-dashboard"][data-flow-mode="live"]')).toHaveCount(1, { timeout: 30_000 });
      // Give the bridge's immediate heartbeat time to report the running flow.
      await page.waitForTimeout(2_000);

      await sendPrompt(page, "/reload");

      // One pending row, no error while the flow runs.
      await expect.poll(() => reloadPills(page), { timeout: 15_000 }).toEqual(["waiting for idle"]);
      await page.waitForTimeout(5_000);
      expect(await reloadPills(page)).toEqual(["waiting for idle"]);
      await expect(page.locator('[data-testid="flow-dashboard"][data-flow-mode="live"]')).toHaveCount(1);

      // The flow finishes on its own (summary, not aborted)…
      await expect(page.getByTestId("flow-dashboard")).toHaveAttribute("data-flow-mode", "summary", { timeout: 120_000 });
      await expect(page.getByTestId("flow-dashboard").getByText(/aborted/i)).toHaveCount(0);

      // …then exactly one /reload row, completed.
      await expect.poll(() => reloadPills(page), { timeout: 90_000 }).toEqual(["completed"]);
    } finally {
      await setSpawnStrategy(page, previous).catch(() => {});
    }
  });

  test("#F2 a respawn never renders an empty transcript and keeps every row", async ({ page }) => {
    test.setTimeout(300_000);
    await gotoDashboard(page);
    const previous = await setSpawnStrategy(page, "headless");
    try {
      const sid = await headlessSession(page);
      // The transcript is virtualized: wait on the session going idle, not on
      // an nth marker row that may be scrolled out of the rendered window.
      for (let i = 0; i < 10; i++) {
        await sendPrompt(page, `[[faux:plain-text]] turn ${i}`);
        await expect(page.getByText(PLAIN_TEXT_MARKER).last()).toBeVisible({ timeout: 60_000 });
        await expect.poll(() => sessionStatus(page, sid), { timeout: 60_000 }).not.toBe("streaming");
      }
      const rowKeys = () =>
        page.evaluate(() => Array.from(document.querySelectorAll("[data-row-key]")).map((e) => e.getAttribute("data-row-key") ?? ""));
      const before = (await rowKeys()).length;
      expect(before).toBeGreaterThan(0);

      // Sample the rendered row count every 50 ms in-page across the reload.
      await page.evaluate(() => {
        const w = window as unknown as { __minRows: number; __timer: number };
        w.__minRows = Number.POSITIVE_INFINITY;
        w.__timer = window.setInterval(() => {
          w.__minRows = Math.min(w.__minRows, document.querySelectorAll("[data-row-key]").length);
        }, 50);
      });

      await sendPrompt(page, "/reload");
      await expect.poll(() => reloadPills(page), { timeout: 120_000 }).toEqual(["completed"]);
      await page.waitForTimeout(5_000); // let the replay settle

      const minRows = await page.evaluate(() => {
        const w = window as unknown as { __minRows: number; __timer: number };
        window.clearInterval(w.__timer);
        return w.__minRows;
      });
      expect(minRows, "transcript never rendered empty").toBeGreaterThan(0);
      const after = await rowKeys();
      expect(after.length).toBeGreaterThanOrEqual(before);
      expect(new Set(after).size, "no duplicate row keys").toBe(after.length);
    } finally {
      await setSpawnStrategy(page, previous).catch(() => {});
    }
  });
});
