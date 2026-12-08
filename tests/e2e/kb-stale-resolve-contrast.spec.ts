import type { Page } from "@playwright/test";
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
    after: async (page) => {
      await page.context().setOffline(true);
      await expect(page.getByTestId("kb-resolve-offline")).toBeVisible({ timeout: 30_000 });
      return async () => page.context().setOffline(false);
    },
  },
];

test("F15: every confirm state × theme — contrast floor met, text ≥ 12 px, no failure", async ({ page }) => {
  test.setTimeout(states.length * RETRO_UX_THEMES.length * 60_000);
  await page.setViewportSize({ width: 1280, height: 900 });
  const failures: string[] = [];
  for (const state of states) {
    for (const tm of RETRO_UX_THEMES) {
      const at = `${state.id} ${tm.theme}-${tm.mode}`;
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await stubStats(page, { staleCount: 37 });
      await stubSummary(page, state.summary, state.status ?? 200);
      await openKbPage(page, KB_FIXTURE);
      await setThemeMode(page, tm.mode, tm.theme);
      await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 20_000 });
      const dialog = await openResolveConfirm(page);
      // Let the summary settle into the state under test (counting never does).
      if (state.id !== "counting") await expect(dialog.getByTestId("kb-resolve-counting")).toHaveCount(0, { timeout: 15_000 });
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
