import { expect, type Page, test } from "./fixtures.js";
import { spawnFreshGitSession } from "./helpers/index.js";

// Browser E2E — Monaco loads on demand, never on cold landing
// (change: fix-monaco-eager-preload, test-plan #S5).
//
// Vite's `preload-helper` used to be placed inside the `monaco` manual chunk, so
// every cold page load statically imported ~1 MB gz of Monaco JS+CSS. The L1
// guard (`lazy-feature-preload.test.ts`) proves the built graph; this proves the
// rendered behaviour: no `/assets/monaco-*` request on cold load, both assets are
// fetched once a text file / markdown Edit mounts Monaco, and Monaco mounts clean.

/** The `monaco` manual chunk (JS + CSS). `monaco-setup-*` is a separate lazy module, matched too: it is also editor-only. */
const MONACO_ASSET_RE = /\/assets\/monaco-[^/]+\.(?:js|css)(?:\?|$)/;
const MONACO_JS_RE = /\/assets\/monaco-(?!setup-)[^/]+\.js(?:\?|$)/;
const MONACO_CSS_RE = /\/assets\/monaco-[^/]+\.css(?:\?|$)/;

/** Record asset URLs requested from now on. */
function trackMonacoRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on("request", (req) => {
    if (MONACO_ASSET_RE.test(req.url())) urls.push(req.url());
  });
  return urls;
}

test.describe("monaco lazy loading", () => {
  test("S5: no monaco asset on cold load; fetched on editor open; mounts with zero page errors", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    const monacoRequests = trackMonacoRequests(page);

    // Cold load of the dashboard shell.
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    expect(monacoRequests, `monaco asset(s) fetched on cold load: ${monacoRequests.join(", ")}`).toEqual([]);

    // Open a text file (MonacoBuffer) by deep link into the session's editor pane.
    const card = await spawnFreshGitSession(page);
    const sid = await card.getAttribute("data-session-id");
    if (!sid) throw new Error("session card has no data-session-id");
    await page.goto(`/session/${sid}/editor?file=${encodeURIComponent("hello.txt")}`);
    await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 30_000 });
    expect(monacoRequests.some((u) => MONACO_JS_RE.test(u)), "monaco-*.js fetched on editor open").toBe(true);
    expect(monacoRequests.some((u) => MONACO_CSS_RE.test(u)), "monaco-*.css fetched on editor open").toBe(true);

    // Markdown Edit toggle mounts the lazy MarkdownEditor (Monaco) too.
    await page.goto(`/session/${sid}/editor?file=${encodeURIComponent("README.md")}`);
    await page.getByTestId("md-edit-toggle").click();
    await expect(page.locator(".monaco-editor").first()).toBeVisible({ timeout: 30_000 });

    expect(pageErrors, `uncaught page errors: ${pageErrors.join(" | ")}`).toEqual([]);
  });
});
