import { execSync } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import { FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";
import { DASHBOARD_PORT } from "./lifecycle.js";

/**
 * Browser E2E — route views and specialized previewers load on demand.
 *
 * WHAT ONLY THIS LEVEL CAN PROVE
 * ------------------------------
 * The L1 guard (`mdi-chunk-size.test.ts`) proves from `dist/` that the route views, `EditorPane` and the
 * rich previewers are outside the landing graph. Only a real browser proves the runtime half: a cold
 * session load does NOT download them, navigating to the OpenSpec board / opening a file DOES fetch the
 * async chunk, and the surface renders with zero uncaught page errors.
 *
 * Each subsystem is identified by a minified-surviving string literal (its `data-testid`) that the L1
 * guard asserts is unique to its source file; a JS response body containing it IS that chunk.
 *
 * Covers test-plan #S5. See change: lazy-load-route-views-and-previews.
 */

const BOARD_MARKER = "board-add-group"; // OpenSpecBoardView
const EDITOR_PANE_MARKER = "editor-pane-cwd-pending"; // EditorPane
const ASCIIDOC_MARKER = "asciidoc-preview"; // AsciiDocPreview (a specialized previewer)

const FIXTURE_FILE = "lazy-previewer-e2e.adoc";

function containerName(): string {
  return execSync(`docker ps --filter publish=${DASHBOARD_PORT} --format '{{.Names}}'`, { encoding: "utf8" })
    .trim()
    .split("\n")[0];
}

function inContainer(script: string): void {
  execSync(`docker exec -i ${containerName()} node`, { input: script, encoding: "utf8" });
}

/** Collects the body of every JS response the page receives, tagged with when it arrived. */
function trackScripts(page: Page) {
  const bodies: Promise<{ url: string; body: string }>[] = [];
  page.on("response", (res) => {
    if (!/\.js(\?|$)/.test(res.url())) return;
    bodies.push(res.text().then((body) => ({ url: res.url(), body })).catch(() => ({ url: res.url(), body: "" })));
  });
  return {
    /** Snapshot: every JS body received so far. */
    async all() {
      return Promise.all([...bodies]);
    },
  };
}

/** Client-side navigation (no reload): wouter listens to `popstate`. */
async function navigateInApp(page: Page, path: string): Promise<void> {
  await page.evaluate((p) => {
    window.history.pushState({}, "", p);
    window.dispatchEvent(new PopStateEvent("popstate"));
  }, path);
}

/** The `:encodedCwd` route segment (the client's `encodeFolderPath`). */
const encodeFolder = (cwd: string): string => Buffer.from(cwd).toString("base64url");

test.describe("lazy route views and previewers", () => {
  test.beforeAll(() => {
    inContainer(
      `require("node:fs").writeFileSync(${JSON.stringify(`${FIXTURE_GIT}/${FIXTURE_FILE}`)}, "= Lazy previewer\\n\\nHello.\\n");`,
    );
  });

  test.afterAll(() => {
    inContainer(`try { require("node:fs").unlinkSync(${JSON.stringify(`${FIXTURE_GIT}/${FIXTURE_FILE}`)}); } catch {}`);
  });

  test("S5: board + previewer chunks are fetched on navigation/open, not on cold load, and render cleanly", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    const scripts = trackScripts(page);

    // Cold load of the dashboard (chat landing): no route view / previewer chunk is downloaded. (The pane
    // itself is not asserted here: a persisted open split would legitimately mount it.)
    await gotoDashboard(page);
    await page.waitForLoadState("networkidle");
    const cold = await scripts.all();
    for (const marker of [BOARD_MARKER, ASCIIDOC_MARKER]) {
      expect(
        cold.filter((r) => r.body.includes(marker)).map((r) => r.url),
        `cold landing downloaded a chunk carrying "${marker}"`,
      ).toEqual([]);
    }

    // Navigate to the OpenSpec board: its chunk is fetched now and the board renders.
    await navigateInApp(page, `/folder/${encodeFolder(FIXTURE_GIT)}/openspec`);
    await expect(page.getByTestId("openspec-board")).toBeVisible({ timeout: 20_000 });
    const afterBoard = await scripts.all();
    expect(afterBoard.some((r) => r.body.includes(BOARD_MARKER))).toBe(true);
    // The board is not the editor: the pane and the previewer are still not downloaded.
    expect(afterBoard.some((r) => r.body.includes(ASCIIDOC_MARKER))).toBe(false);

    // Folder editor route: `EditorPane` (behind `LazyEditorPane`) is fetched now, not before.
    await navigateInApp(page, `/folder/${encodeFolder(FIXTURE_GIT)}/editor`);
    await expect(page.getByTestId("editor-pane-body")).toBeVisible({ timeout: 30_000 });
    const afterPane = await scripts.all();
    expect(afterPane.some((r) => r.body.includes(EDITOR_PANE_MARKER))).toBe(true);
    // ...and the pane alone does not pull a rich previewer.
    expect(afterPane.some((r) => r.body.includes(ASCIIDOC_MARKER))).toBe(false);

    // Open a specialized previewer file (preview overlay route): its chunk loads on open and renders.
    await navigateInApp(page, `/folder/${encodeFolder(FIXTURE_GIT)}/view?path=${encodeURIComponent(FIXTURE_FILE)}`);
    await expect(page.getByTestId("asciidoc-preview")).toBeVisible({ timeout: 30_000 });
    const afterOpen = await scripts.all();
    expect(afterOpen.some((r) => r.body.includes(ASCIIDOC_MARKER))).toBe(true);

    // No retry card (chunk-load failure) and no uncaught page error across the whole journey.
    await expect(page.getByTestId("lazy-chunk-error")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
