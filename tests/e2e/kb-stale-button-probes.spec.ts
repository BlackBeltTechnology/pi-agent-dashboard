import type { Locator, Page } from "@playwright/test";
import { kbPillStates, statsAre } from "./fixtures/retro-ux/kb-pill.js";
import { stubApi } from "./fixtures/retro-ux/stubs.js";
import { expect, test } from "./fixtures.js";
import { contrastRatio, elementColors, setThemeMode } from "./helpers/computed-contrast.js";
import { createWorktreeCard, destroyWorktreeCard, requireSetup, showCard, type WorktreeCard } from "./helpers/kb-page.js";
import { type CaptureResult, captureStates, RETRO_UX_THEMES, RETRO_UX_WIDTHS, type UiState } from "./helpers/ui-capture.js";

/**
 * KB stale count — contrast / size / focus / overflow probes for the sidebar pill and the worktree-card
 * `kb-stale-resolve` button, in every KB state × `{base,dark}`, `{base,light}`, `{nord,dark}`.
 *
 * Sidebar rows run at 375/768/1440; the card rows at 768/1440 only: below 768 px the mobile card has no KB slot,
 * so the 44 px-below-`sm` size is pinned by the L1 class assertion (FolderKbSection.test.tsx) and this spec
 * measures the 32 px desktop size, the 12 px text and the severity-warning contrast.
 *
 * `RETRO_UX_CAPTURE=1` writes after-screenshots into this change's `mockups/after/`; a plain run writes nothing.
 * Covers test-plan #F14. Exemplar: fix-slot-pill-legend-overflow.spec.ts.
 * NOT RUN until the docker harness is up (`docker/test-up.sh`).
 *
 * See change: redesign-kb-folder-page-and-stale-resolver.
 */
const CHANGE = "redesign-kb-folder-page-and-stale-resolver";
const CARD_WIDTHS = [768, 1440] as const;
const LEGEND = "[data-slot-pill-legend]";

const cell = (r: CaptureResult) => `${r.state} ${r.theme}-${r.mode} ${r.width}px`;
const failures = (results: CaptureResult[]): string[] =>
  results.flatMap((r) => [
    ...r.contrast.map((f) => `${cell(r)} contrast: ${f}`),
    ...r.size.map((f) => `${cell(r)} size: ${f}`),
    ...r.focus.map((f) => `${cell(r)} focus: ${f}`),
    ...r.overflow.map((f) => `${cell(r)} overflow: ${f}`),
  ]);

test.describe("KB stale count probes — sidebar pill", () => {
  test("F14: every state × theme × width passes the probes (sidebar marker stays in the pill)", async ({ page }) => {
    test.setTimeout(kbPillStates.length * RETRO_UX_THEMES.length * RETRO_UX_WIDTHS.length * 3_000); // 90 cells at ~0.4 s; < 5 min so a stuck cell cannot hold the run
    await page.goto("/");
    const results = await captureStates(page, { change: CHANGE, surface: "kb-pill-stale", states: kbPillStates });
    expect(results).toHaveLength(kbPillStates.length * RETRO_UX_THEMES.length * RETRO_UX_WIDTHS.length);
    for (const r of results) expect(r.measured, `${cell(r)} measured text nodes`).toBeGreaterThan(0);
    expect(failures(results)).toEqual([]);
  });
});

const BRANCH = `e2e-stale-probe-${Date.now().toString(36)}`;

test.describe("KB stale count probes — worktree session card", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300_000);
  let card: WorktreeCard = { worktreePath: "", sessionId: "", setupError: "" };

  test.beforeAll(async () => {
    card = await createWorktreeCard(BRANCH);
  });
  test.afterAll(async () => {
    await destroyWorktreeCard(card, BRANCH);
  });

  const section = (page: Page): Locator => page.locator(`[data-session-id="${card.sessionId}"]`).getByTestId("folder-kb-section");
  const showingOnCard = (state: string) => async (page: Page) => {
    await showCard(page, card, state);
  };

  /** Card rows reuse the sidebar stubs, but every probe reads the card's own KB section. */
  const base = { stubs: ["/api/kb/stats"], root: section, overflowRoot: section, overflowTopExempt: LEGEND };
  const cardStates = (): UiState[] => {
    const stub = (over: Record<string, unknown>, status = 200) => statsAre(over, status);
    return [
      { id: "card-populated", label: "indexed", ...base, install: stub({}), open: showingOnCard("populated") },
      { id: "card-stale", label: "3 stale: button beside the pill", ...base, install: stub({ staleCount: 3 }), open: showingOnCard("stale") },
      {
        id: "card-stale-12345",
        label: "5-digit stale count",
        ...base,
        install: stub({ staleCount: 12345 }),
        open: showingOnCard("stale"),
      },
      {
        id: "card-resolving-starting",
        label: "resolver running, no session id yet",
        ...base,
        install: stub({ staleCount: 3, resolver: { running: true } }),
        open: showingOnCard("stale"),
      },
      {
        id: "card-resolving",
        label: "resolver running, session known, count 0",
        ...base,
        install: stub({ staleCount: 0, resolver: { running: true, sessionId: "s-kb" } }),
        open: showingOnCard("populated"),
      },
      { id: "card-indexing", label: "reindex running", ...base, install: stub({ staleCount: 3, indexing: true, jobStatus: "running" }), open: showingOnCard("indexing") },
      { id: "card-error", label: "failed job, retained count", ...base, install: stub({ staleCount: 3, jobStatus: "error", lastError: "boom" }), open: showingOnCard("error") },
      {
        id: "card-denied",
        label: "folder not admitted, retained count",
        ...base,
        install: stub({ error: "cwd not allowed", reason: "not pinned", hint: "pin the folder", staleCount: 3 }, 403),
        open: showingOnCard("denied"),
      },
      { id: "card-missing", label: "folder missing, retained count", ...base, install: stub({ staleCount: 3, folderMissing: true }), open: showingOnCard("missing") },
      { id: "card-not-indexed", label: "never indexed", ...base, install: stub({ chunks: 0, files: 0, indexed: false }), open: showingOnCard("not-indexed") },
      { id: "card-no-sources", label: "no sources", ...base, install: stub({ chunks: 0, files: 0, indexed: false, sourceCount: 0 }), open: showingOnCard("no-sources") },
      {
        id: "card-loading",
        label: "stats pending",
        ...base,
        install: (page) => stubApi(page, "/api/kb/stats", () => new Promise<void>(() => {}), "GET"),
        open: showingOnCard("loading"),
      },
    ];
  };

  test("X2: worktree session setup succeeded (else every card row fails with this cause)", () => {
    requireSetup(card);
    expect(card.sessionId).not.toBe("");
  });

  test("F14: every card state × theme × width passes the probes", async ({ page }) => {
    requireSetup(card);
    const states = cardStates();
    const results = await captureStates(page, { change: CHANGE, surface: "kb-card-stale", states, widths: CARD_WIDTHS });
    expect(results).toHaveLength(states.length * RETRO_UX_THEMES.length * CARD_WIDTHS.length);
    for (const r of results) expect(r.measured, `${cell(r)} measured text nodes`).toBeGreaterThan(0);
    expect(failures(results)).toEqual([]);
  });

  test("F14: the card stale button is 32 px high with 12 px text and a legible count, in every theme and width", async ({ page }) => {
    requireSetup(card);
    for (const width of CARD_WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      for (const tm of RETRO_UX_THEMES) {
        const at = `${tm.theme}-${tm.mode} ${width}px`;
        await page.unrouteAll({ behavior: "ignoreErrors" });
        await statsAre({ staleCount: 3 })(page);
        await page.goto("/");
        await setThemeMode(page, tm.mode, tm.theme);
        const el = await showCard(page, card, "stale");
        const button = el.getByTestId("kb-stale-resolve");
        await expect(button, at).toBeVisible();
        const geometry = await button.evaluate((b) => {
          const r = b.getBoundingClientRect();
          return { height: r.height, width: r.width, fontPx: parseFloat(getComputedStyle(b).fontSize) };
        });
        expect(geometry.height, `${at} height`).toBeGreaterThanOrEqual(32);
        expect(geometry.width, `${at} width`).toBeGreaterThanOrEqual(32);
        expect(geometry.fontPx, `${at} font size`).toBe(12);
        const { fg, bg } = await elementColors(button.locator('span[aria-hidden="true"]'));
        expect(contrastRatio(fg, bg), `${at} count contrast`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});
