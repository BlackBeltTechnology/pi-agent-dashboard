/**
 * Browser E2E — Stop asking is one session across surfaces, and the lockout screen unlocks itself.
 * 19.153 (AF20): start Stop asking in Folder settings, then Settings › Folder access and a session in that
 *   folder show the same "Not asking in <folder>" row / end time, with the session header pill.
 * 19.155 (AF22): lockout → on the next poll the status line reads "Unlocked. Opening setup…" and the app
 *   chrome loads, with no full-page navigation.
 * 19.156 (AF23): `/`, `/settings/server` and `/setup` all show the lockout screen alone — never the app
 *   chrome, a setup step or "Failed to load settings".
 * Needs the docker harness (`docker/test-up.sh`); the lockout rows stub `/api/health` and the socket in the page.
 * See change: redesign-settings-ux-and-onboarding (task 13.4).
 */
import path from "node:path";
import type { Page, WebSocketRoute } from "@playwright/test";
import { expect, narrowTrust, test } from "./fixtures.js";
import { ensureGitSession, FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";

const ENC = Buffer.from(FIXTURE_GIT).toString("base64url");
const FOLDER_ACCESS = `/folder/${ENC}/settings/folder-access`;
const LEAF = path.basename(FIXTURE_GIT);

test.describe.serial("Stop asking: one session on every surface", () => {
  test.setTimeout(180_000);

  test.beforeAll(async ({ request }) => {
    // Stop asking answers prompts, which need the host check to enforce.
    await narrowTrust(request, { hostGate: { mode: "enforce" } });
  });

  test.afterEach(async ({ request }) => {
    await request.delete("/api/access/yolo").catch(() => {});
  });

  test("AF20 / 19.153: Folder settings, Settings and the session header share one session and end time", async ({ page }) => {
    await ensureGitSession(page);
    await gotoDashboard(page, FOLDER_ACCESS);
    // Folder settings fixes Where: no select, this folder only.
    await expect(page.getByLabel("Where")).toHaveCount(0);
    await page.getByTestId("yolo-go").click();
    const folderRow = page.getByTestId("yolo-running");
    await expect(folderRow).toContainText(`Not asking in ${LEAF}`, { timeout: 15_000 });
    const endsAt = async (row: typeof folderRow) => ((await row.getByText(/ends /).first().textContent()) ?? "").split("ends ")[1];
    const ends = await endsAt(folderRow);
    expect(ends).toBeTruthy();

    await gotoDashboard(page, "/settings/folder-access");
    const settingsRow = page.getByTestId("yolo-running");
    await expect(settingsRow).toContainText(`Not asking in ${LEAF}`, { timeout: 15_000 });
    expect(await endsAt(settingsRow)).toBe(ends);

    // A session in that folder carries the countdown pill and Stop now.
    await gotoDashboard(page, "/");
    await page.getByTestId("session-card-desktop").first().click();
    await expect(page.getByTestId("yolo-session-bar")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("not-asking-pill")).toBeVisible();
  });
});

/** Make the shell treat this tab as locked: health says `required` and the socket never connects. */
async function lockTab(page: Page, proof: { current: "required" | "ok" }): Promise<WebSocketRoute[]> {
  const sockets: WebSocketRoute[] = [];
  // The OAuth-seeded harness answers `authenticated:false` to a cookieless tab, which would show the
  // sign-in prompt instead of the lockout; the simulated tab is a signed-in one that only lacks proof.
  await page.route("**/auth/status", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ authenticated: true }) }),
  );
  // The OAuth-seeded harness serves its server-rendered sign-in page for a cookieless deep-link navigation
  // (only `/` is bypassed); a real strict-default tab gets the SPA, so serve the app shell for those documents.
  await page.route(/\/(settings\/[^?]*|setup)(\?.*)?$/, async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const shell = await route.fetch({ url: new URL("/", route.request().url()).toString() });
    return route.fulfill({ response: shell });
  });
  await page.route("**/api/health", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(proof.current === "required" ? { ok: true, localProof: "required" } : { ok: true }) }),
  );
  await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    sockets.push(ws);
    if (proof.current === "required") void ws.close();
    else {
      const server = ws.connectToServer();
      ws.onMessage((m) => server.send(m));
      server.onMessage((m) => ws.send(m));
    }
  });
  return sockets;
}

test.describe("Lockout screen", () => {
  test.setTimeout(120_000);
  // The app's service worker would answer the deep-link navigations below itself, bypassing the shell route in `lockTab`.
  test.use({ serviceWorkers: "block" });

  test("AF23 / 19.156: the lockout replaces the app on /, /settings/server and /setup", async ({ page }) => {
    const proof = { current: "required" as const };
    await lockTab(page, proof);
    for (const route of ["/", "/settings/server", "/setup"]) {
      await page.goto(route);
      await expect(page.getByTestId("lockout")).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId("lock-command")).toHaveText("pi-dashboard open");
      for (const chrome of ["settings-nav-rail", "header-app-bar", "session-card-desktop", "setup-step"]) {
        await expect(page.getByTestId(chrome)).toHaveCount(0);
      }
      await expect(page.getByText("Failed to load settings")).toHaveCount(0);
    }
  });

  test("AF22 / 19.155: once proof arrives the next poll says Unlocked and loads the app without a navigation", async ({ page }) => {
    const proof: { current: "required" | "ok" } = { current: "required" };
    await lockTab(page, proof);
    let navigations = 0;
    page.on("framenavigated", (f) => { if (f === page.mainFrame()) navigations++; });
    await page.goto("/");
    await expect(page.getByTestId("lockout")).toBeVisible({ timeout: 20_000 });
    const afterLoad = navigations;
    proof.current = "ok";
    await expect(page.getByTestId("lock-wait")).toContainText("Unlocked. Opening setup…", { timeout: 6_000 });
    // The app chrome takes over once the socket reconnects, with no full-page navigation.
    await expect(page.getByTestId("lockout")).toHaveCount(0, { timeout: 30_000 });
    expect(navigations).toBe(afterLoad);
  });
});
