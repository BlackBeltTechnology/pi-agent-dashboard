import type { Page } from "@playwright/test";
import { expect } from "../../fixtures.js";
import { gotoDashboard, pinDirectory } from "../../helpers/index.js";
import type { UiState } from "../../helpers/ui-capture.js";
import { hold, stubApi } from "./stubs.js";

/**
 * KB folder pill states, reached by stubbing `GET /api/kb/stats` (every cwd gets
 * the same answer, so the first folder's pill shows the state). The pill is a
 * SlotPill in the sidebar folder card; `pinning` is the denied state with the
 * Pin action in flight. See change: retro-ux-plugin-settings-forms.
 * See change: fix-slot-pill-legend-and-stale-overflow (overflow probe root).
 */

const STATS = { files: 412, chunks: 19397, indexed: true, staleCount: 0, indexing: false, jobStatus: "idle", sourceCount: 2 };

const json = (route: import("@playwright/test").Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** While set, the `pinning` state's websocket route swallows the browser's `pin_directory` frame (and only then). */
let holdPin = false;

export const statsAre = (over: Record<string, unknown>, status = 200) => (page: Page) => {
  holdPin = false;
  return stubApi(page, "/api/kb/stats", (route) => json(route, status === 200 ? { ...STATS, ...over } : over, status), "GET");
};

const pill = (page: Page) => page.getByTestId("folder-kb-section").first();

/** Writable fixture folder with a knowledge_base.json (docker/fixtures/kb-sample); pinning it puts a KB pill in the sidebar. */
const KB_FIXTURE = "/fixtures/kb-sample";

/** Pins the fixture folder (idempotent) so a sidebar folder card with a KB pill exists. */
async function pinKbFixture(page: Page): Promise<void> {
  await gotoDashboard(page);
  const skip = page.getByRole("button", { name: /^skip$/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(page.getByTestId("onboarding-step-2-cta").or(page.getByTestId("dashboard-add-folder-btn")).first()).toBeVisible({
    timeout: 30_000,
  });
  if ((await page.getByTestId(`folder-actions-menu-${KB_FIXTURE}`).count()) === 0) await pinDirectory(page, KB_FIXTURE);
}

/** Brings the pill into view and waits for the stubbed state. */
export const showing = (state: string) => async (page: Page) => {
  // Below `sm` a not-yet-skipped first-run setup page covers the sidebar pane that holds the pill.
  const skipSetup = page.getByRole("button", { name: /^skip( setup)?$/i });
  if (await skipSetup.isVisible().catch(() => false)) await skipSetup.click();
  // The pinned list arrives over the shell websocket (slower through a proxied socket): wait before pinning.
  const present = await page.getByTestId("folder-kb-section").first().waitFor({ state: "attached", timeout: 5_000 }).then(() => true, () => false);
  if (!present) await pinKbFixture(page);
  await page.locator(`[data-testid="folder-kb-section"][data-state="${state}"]`).first().waitFor({ state: "visible", timeout: 20_000 });
};

/** Overflow probe root = the SlotPill itself (not the wrapper that also holds the card control); the capsule legend overhangs the top by design. */
const overflowRoot = (page: Page) => page.getByTestId("folder-kb-open-settings").first();

/** The KB fixture folder's section (a sidebar also holds other folders' sections, all stubbed alike). */
const fixturePill = (page: Page) =>
  page.locator(
    `xpath=//*[@data-testid="folder-actions-menu-${KB_FIXTURE}"]/ancestor::div[.//*[@data-testid="folder-kb-section"]][1]//*[@data-testid="folder-kb-section"]`,
  );
const pinningPill = (page: Page) => page.locator('[data-testid="folder-kb-section"][data-state="pinning"]').first();

const base = { stubs: ["/api/kb/stats"], root: pill, overflowRoot, overflowTopExempt: "[data-slot-pill-legend]" };

export const kbPillStates: UiState[] = [
  { id: "loading", label: "stats request pending", ...base, install: (page) => stubApi(page, "/api/kb/stats", hold, "GET"), open: showing("loading") },
  { id: "populated", label: "indexed folder", ...base, install: statsAre({}), open: showing("populated") },
  { id: "stale", label: "3 sources drifted", ...base, install: statsAre({ staleCount: 3 }), open: showing("stale") },
  { id: "indexing", label: "reindex running", ...base, install: statsAre({ indexing: true, jobStatus: "running" }), open: showing("indexing") },
  {
    id: "no-sources",
    label: "no sources configured",
    ...base,
    install: statsAre({ chunks: 0, files: 0, indexed: false, sourceCount: 0 }),
    open: showing("no-sources"),
  },
  { id: "not-indexed", label: "sources, never indexed", ...base, install: statsAre({ chunks: 0, files: 0, indexed: false }), open: showing("not-indexed") },
  {
    id: "denied",
    label: "folder not admitted",
    ...base,
    install: statsAre({ error: "cwd not allowed", reason: "not pinned", hint: "pin the folder" }, 403),
    open: showing("denied"),
  },
  {
    id: "pinning",
    label: "pin requested, awaiting the server",
    ...base,
    // The server would answer the Pin at once (the folder IS pinned) and clear the wait; swallow the
    // `pin_directory` frame so the in-flight state lasts its PIN_GUARD_MS window.
    install: async (page) => {
      // This state acts on the fixture folder itself, so it must be in the sidebar even when other folders already
      // show a KB pill. Pinned before the frame is held back, at the desktop width the last cell left behind.
      holdPin = false;
      await pinKbFixture(page);
      await statsAre({ error: "cwd not allowed", reason: "not pinned", hint: "pin the folder" }, 403)(page);
      holdPin = true;
      await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        const server = ws.connectToServer();
        ws.onMessage((m) => {
          if (holdPin && typeof m === "string" && m.includes('"pin_directory"')) return;
          server.send(m);
        });
        server.onMessage((m) => ws.send(m));
      });
    },
    // The cog menu no longer carries the KB item (Maintenance group removed); the Pin action now lives on the
    // Knowledge base page of the KB fixture folder. Pin there, then come back client-side so that folder's pill
    // shows the in-flight state (every other folder's pill stays `denied`, so the probes target the pinning one).
    root: pinningPill,
    overflowRoot: (page) => pinningPill(page).getByTestId("folder-kb-open-settings"),
    open: async (page) => {
      await showing("denied")(page);
      // dispatch the click: below `sm` the mobile shell stacks the setup page over the sidebar pane that holds the pill.
      await fixturePill(page).getByTestId("folder-kb-open-settings").dispatchEvent("click", undefined, { timeout: 10_000 });
      await page.getByTestId("kb-reindex-now").click({ timeout: 15_000 });
      await pinningPill(page).waitFor({ state: "attached", timeout: 10_000 });
      await page.goBack();
      await pinningPill(page).waitFor({ state: "visible", timeout: 10_000 });
    },
  },
  { id: "missing", label: "folder removed from disk", ...base, install: statsAre({ folderMissing: true, sourceCount: 0, chunks: 0, indexed: false }), open: showing("missing") },
  { id: "error", label: "last index failed", ...base, install: statsAre({ jobStatus: "error", lastError: "walk failed" }), open: showing("error") },
];
