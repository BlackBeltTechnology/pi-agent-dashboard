import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { contrastFailures, measureText, setThemeMode, sizeFailures } from "./helpers/computed-contrast.js";
import { KB_FIXTURE, openKbPage, openResolveConfirm, type SUMMARY, stubStats, stubSummary } from "./helpers/kb-page.js";
import { RETRO_UX_THEMES } from "./helpers/ui-capture.js";

/**
 * The resolve confirm in every state × `{base,dark}`, `{base,light}`, `{nord,dark}`: every severity foreground
 * sits on its severity background and meets the text contrast floor (notices, pills, links, RoleRef, facts).
 *
 * Covers test-plan #F15. Exemplar: folder-card-related-pills-contrast.spec.ts.
 * NOT RUN until the docker harness is up (`docker/test-up.sh`).
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D4).
 */
type Summary = Partial<typeof SUMMARY>;

interface ConfirmState {
  id: string;
  summary: () => Summary | Promise<Summary>;
  status?: number;
  /** Extra setup once the dialog is open (e.g. go offline). Returns a teardown. */
  after?: (page: Page) => Promise<() => Promise<void>>;
}

/** Shell websockets owned by the spec (see the `offline` state). */
const shell: { refuse: boolean; live: Array<{ close: () => void }> } = { refuse: false, live: [] };
async function installShellSocket(page: Page): Promise<void> {
  shell.refuse = false;
  shell.live = [];
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    if (shell.refuse) {
      ws.close();
      return;
    }
    const server = ws.connectToServer();
    ws.onMessage((m) => server.send(m));
    server.onMessage((m) => ws.send(m));
    shell.live.push(ws);
  });
}

const states: ConfirmState[] = [
  { id: "ready", summary: () => ({}) },
  { id: "no-fast-role", summary: () => ({ fastModel: null as unknown as string }) },
  { id: "no-baseline-only", summary: () => ({ withDiff: 0, noBaseline: 37 }) },
  { id: "no-subagents", summary: () => ({ subagentsInstalled: false }) },
  { id: "subagents-unknown", summary: () => ({ subagentsInstalled: null }) },
  { id: "low-limit", summary: () => ({ subagentLimit: 4 }) },
  { id: "counting", summary: () => new Promise<Summary>(() => {}) },
  { id: "failed", summary: () => ({ error: "triage timed out" }) as unknown as Summary, status: 504 },
  {
    id: "offline",
    summary: () => ({}),
    // The dialog's offline signal is the host websocket status; `setOffline` alone leaves an open socket alive,
    // so the route (installed in `installShellSocket`) closes the sockets and refuses every reconnect.
    after: async (page) => {
      shell.refuse = true;
      await page.context().setOffline(true);
      for (const ws of shell.live) ws.close();
      await expect(page.getByTestId("kb-resolve-offline")).toBeVisible({ timeout: 30_000 });
      return async () => {
        await page.context().setOffline(false);
      };
    },
  },
];

/** Let the summary settle into the state under test (counting never does). The accepted mock keeps the "Counting…"
 *  fact in the failed state, so that state settles on the error notice instead. */
async function settle(dialog: Locator, id: string, at: string): Promise<void> {
  if (id === "counting") return;
  if (id === "failed") await expect(dialog.getByTestId("kb-resolve-failed"), at).toBeVisible({ timeout: 15_000 });
  else await expect(dialog.getByTestId("kb-resolve-counting"), at).toHaveCount(0, { timeout: 15_000 });
}

test("F15: every confirm state × theme — contrast floor met, text ≥ 12 px, no failure", async ({ page }) => {
  test.setTimeout(states.length * RETRO_UX_THEMES.length * 60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const failures: string[] = [];
  for (const state of states) {
    for (const tm of RETRO_UX_THEMES) {
      const at = `${state.id} ${tm.theme}-${tm.mode}`;
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await installShellSocket(page);
      await stubStats(page, { staleCount: 37 });
      await stubSummary(page, state.summary, state.status ?? 200);
      await openKbPage(page, KB_FIXTURE);
      await setThemeMode(page, tm.mode, tm.theme);
      await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 20_000 });
      const dialog = await openResolveConfirm(page);
      await settle(dialog, state.id, at);
      const teardown = await state.after?.(page);
      try {
        const ms = await measureText(dialog);
        expect(ms.length, `${at} measured text nodes`).toBeGreaterThan(0);
        for (const f of contrastFailures(ms)) failures.push(`${at} contrast: ${f}`);
        for (const f of sizeFailures(ms)) failures.push(`${at} size: ${f}`);
      } finally {
        await teardown?.();
      }
    }
  }
  expect(failures).toEqual([]);
});
