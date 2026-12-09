import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.js";
import {
  KB_FIXTURE,
  openKbPage,
  openResolveConfirm,
  type SUMMARY,
  stubResolvePost,
  stubStats,
  stubSummary,
} from "./helpers/kb-page.js";

/**
 * Resolve confirm (`ui:dialog` `kb-resolve-dialog`) opened from the Knowledge base page's Stale rows item, and
 * the "stay put, toast with Open" start flow. Every wire body is the real server shape
 * (`GET /api/kb/stale-summary`, `POST /api/kb/resolve-stale`, `GET /api/kb/stats` with `resolver`).
 *
 * Covers test-plan #E16–#E19, #X11, #X12, #F1–#F3. Exemplar: kb-settings-sources-search.spec.ts.
 * NOT RUN until the docker harness is up (`docker/test-up.sh`).
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D4, D7).
 */

type Summary = Partial<typeof SUMMARY>;

/** KB page on `/fixtures/kb-sample` with 37 stale rows; `summary()` answers the confirm's GET. */
async function openPage(page: Page, summary: () => Summary | Promise<Summary>, status = 200): Promise<void> {
  await stubStats(page, { staleCount: 37 });
  await stubSummary(page, summary, status);
  await openKbPage(page, KB_FIXTURE);
}

test.describe("Resolve confirm", () => {
  test("E16: the parallel fact reads 8/1/4/7/8/8 for subagentLimit 0/1/4/7/8/12; the raise link only for 1, 4 and 7", async ({ page }) => {
    let limit = 0;
    await openPage(page, () => ({ subagentLimit: limit }));
    const cases: Array<[number, string, boolean]> = [
      [0, "8", false],
      [1, "1", true],
      [4, "4", true],
      [7, "7", true],
      [8, "8", false],
      [12, "8", false],
    ];
    for (const [subagentLimit, shown, link] of cases) {
      limit = subagentLimit;
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-parallel-count"), `limit ${subagentLimit}`).toHaveText(shown);
      await expect(dialog.getByTestId("kb-resolve-low-limit"), `link ${subagentLimit}`).toHaveCount(link ? 1 : 0);
      if (link) await expect(dialog.getByTestId("kb-resolve-low-limit")).toHaveAttribute("href", "/settings/plugins/subagents");
      await dialog.getByTestId("kb-resolve-cancel").click();
      await expect(dialog).toHaveCount(0);
    }
  });

  test("E17: title, rows, no-baseline warning, fast role, nothing committed, Cancel focused; Cancel and Escape send no resolve-stale request", async ({ page }) => {
    const posts = await stubResolvePost(page);
    await openPage(page, () => ({ stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14, fastModel: "anthropic/claude-haiku-5-5" }));
    const dialog = await openResolveConfirm(page);
    await expect(dialog).toContainText("Resolve 37 stale rows?");
    await expect(dialog.getByTestId("kb-resolve-facts")).toContainText("36 in 14 AGENTS.md files");
    const noBaseline = dialog.getByTestId("kb-resolve-no-baseline");
    await expect(noBaseline).toContainText("1 without a recorded version - left stale for you to check");
    await expect(noBaseline).toHaveAttribute("data-tone", "warning");
    await expect(dialog.locator("[data-role-ref-token]")).toHaveText("@fast");
    await expect(dialog.getByTestId("kb-resolve-model")).toContainText("claude-haiku-5-5");
    await expect(dialog).toContainText("Nothing is committed");
    await expect(dialog.getByTestId("kb-resolve-cancel")).toBeFocused();

    await dialog.getByTestId("kb-resolve-cancel").click();
    await expect(dialog).toHaveCount(0);
    await openResolveConfirm(page);
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("kb-resolve-dialog")).toHaveCount(0);
    expect(posts).toEqual([]);
  });

  test("E18: withDiff 50 shows '50'; withDiff 51 shows '50' and '1 more - run again'", async ({ page }) => {
    let withDiff = 50;
    await openPage(page, () => ({ withDiff }));
    let dialog = await openResolveConfirm(page);
    await expect(dialog.getByTestId("kb-resolve-facts")).toContainText(/^.*50 in 14 AGENTS\.md files/);
    await expect(dialog.getByTestId("kb-resolve-more")).toHaveCount(0);
    await dialog.getByTestId("kb-resolve-cancel").click();

    withDiff = 51;
    dialog = await openResolveConfirm(page);
    await expect(dialog.getByTestId("kb-resolve-facts")).toContainText("50 in 14 AGENTS.md files");
    await expect(dialog.getByTestId("kb-resolve-more")).toHaveText("1 more - run again");
  });

  test.describe("E19: Start session is disabled with a reason", () => {
    const start = (page: Page) => page.getByTestId("kb-resolve-start");

    test("pending summary → 'Counting…' and Start disabled", async ({ page }) => {
      await openPage(page, () => new Promise<Summary>(() => {}));
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-counting")).toHaveText("Counting…");
      await expect(start(page)).toBeDisabled();
    });

    test("summary 504 → error notice with Retry and Start disabled", async ({ page }) => {
      await openPage(page, () => ({ error: "triage timed out" }) as unknown as Summary, 504);
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-failed")).toContainText("triage timed out");
      await expect(start(page)).toBeDisabled();
    });

    test("null fast role → Start disabled and the link goes to Default model & roles", async ({ page }) => {
      await openPage(page, () => ({ fastModel: null as unknown as string }));
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-no-fast").getByRole("link")).toHaveAttribute("href", "/settings/default-model");
      await expect(start(page)).toBeDisabled();
    });

    test("withDiff 0 → Start disabled with the reason", async ({ page }) => {
      await openPage(page, () => ({ withDiff: 0 }));
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-nothing")).toBeVisible();
      await expect(start(page)).toBeDisabled();
    });

    test("subagents false → Start disabled, the extension is named and Add-ons is linked", async ({ page }) => {
      await openPage(page, () => ({ subagentsInstalled: false }));
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-no-subagents")).toContainText("pi-dashboard-subagents");
      await expect(dialog.getByTestId("kb-resolve-no-subagents").getByRole("link")).toHaveAttribute("href", "/settings/add-ons");
      await expect(start(page)).toBeDisabled();
    });

    test("subagents null → a warning, Start stays enabled", async ({ page }) => {
      await openPage(page, () => ({ subagentsInstalled: null }));
      const dialog = await openResolveConfirm(page);
      await expect(dialog.getByTestId("kb-resolve-subagents-unknown")).toHaveAttribute("data-tone", "warning");
      await expect(start(page)).toBeEnabled();
    });

    test("offline shell → alert and Start disabled", async ({ page }) => {
      // The dialog derives "offline" from the host's websocket status (`useShellConnectionStatus() !== "connected"`).
      // `context.setOffline` does not tear down an ESTABLISHED websocket, so the spec drives the real signal: it
      // owns the shell sockets through a route, closes them, and refuses every reconnect.
      const live: Array<{ close: () => void }> = [];
      let refuse = false;
      await page.routeWebSocket(/\/ws(\?|$)/, (ws) => {
        if (refuse) {
          ws.close();
          return;
        }
        const server = ws.connectToServer();
        ws.onMessage((m) => server.send(m));
        server.onMessage((m) => ws.send(m));
        live.push(ws);
      });
      await openPage(page, () => ({}));
      const dialog = await openResolveConfirm(page);
      await expect(start(page)).toBeEnabled();
      await expect(dialog.getByTestId("kb-resolve-offline")).toHaveCount(0);
      refuse = true;
      await page.context().setOffline(true);
      try {
        for (const ws of live) ws.close();
        await expect(dialog.getByTestId("kb-resolve-offline")).toBeVisible({ timeout: 30_000 });
        await expect(dialog.getByTestId("kb-resolve-offline")).toHaveAttribute("role", "alert");
        await expect(start(page)).toBeDisabled();
      } finally {
        await page.context().setOffline(false);
      }
    });
  });

  test("X11: a 504 summary shows an error with Retry; Start stays disabled; Retry issues a new GET", async ({ page }) => {
    let gets = 0;
    await stubStats(page, { staleCount: 37 });
    await page.route(
      (url) => url.pathname === "/api/kb/stale-summary",
      (route) => {
        gets += 1;
        return route.fulfill({ status: 504, contentType: "application/json", body: JSON.stringify({ error: "triage timed out" }) });
      },
    );
    await openKbPage(page, KB_FIXTURE);
    const dialog = await openResolveConfirm(page);
    const failed = dialog.getByTestId("kb-resolve-failed");
    await expect(failed).toBeVisible();
    await expect(page.getByTestId("kb-resolve-start")).toBeDisabled();
    const before = gets;
    await failed.getByRole("button", { name: /retry|try again/i }).click();
    await expect.poll(() => gets).toBeGreaterThan(before);
    await expect(page.getByTestId("kb-resolve-start")).toBeDisabled();
  });

  test("X12: a 409 { running } on Start shows 'Already running' with Open session and no toast", async ({ page }) => {
    await stubResolvePost(page, { status: 409, body: { running: { sessionId: "s-kb" } } });
    await openPage(page, () => ({}));
    const dialog = await openResolveConfirm(page);
    await page.getByTestId("kb-resolve-start").click();
    await expect(dialog.getByTestId("kb-resolve-already-running")).toContainText("Already running");
    await expect(dialog.getByTestId("kb-resolve-open-session")).toBeVisible();
    await expect(page.getByTestId("toast-action")).toHaveCount(0);
  });
});

test.describe("Start: stay put, then a toast with Open", () => {
  /** stats: 37 stale until the POST; then running without an id for `idAfterMs`, then (optionally) with `s-kb`. */
  async function arm(page: Page, opts: { idAfterMs: number | null }): Promise<{ posts: string[] }> {
    let startedAt: number | null = null;
    const posts = await stubResolvePost(page);
    await page.route(
      (url) => url.pathname === "/api/kb/resolve-stale",
      (route) => {
        if (route.request().method() === "POST") startedAt = Date.now();
        return route.fallback();
      },
    );
    await stubStats(page, () => {
      if (startedAt === null) return { staleCount: 37 };
      const withId = opts.idAfterMs !== null && Date.now() - startedAt >= opts.idAfterMs;
      return { staleCount: 37, resolver: withId ? { running: true, sessionId: "s-kb" } : { running: true } };
    });
    await stubSummary(page, {});
    return { posts };
  }

  test("F1: Start closes the dialog, leaves the URL alone, shows no toast before the id, then a toast whose Open goes to the session", async ({ page }) => {
    const { posts } = await arm(page, { idAfterMs: 3_000 });
    await openKbPage(page, KB_FIXTURE);
    const urlBefore = page.url();
    await openResolveConfirm(page);
    await page.getByTestId("kb-resolve-start").click();
    await expect(page.getByTestId("kb-resolve-dialog")).toHaveCount(0);
    expect(posts).toHaveLength(1);
    expect(page.url()).toBe(urlBefore);
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId("toast-action")).toHaveCount(0); // no toast before the id is known

    const action = page.getByTestId("toast-action");
    await expect(action).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Started "KB: resolve 36 stale rows"/)).toBeVisible();
    await action.click();
    await expect(page).toHaveURL(/\/session\/s-kb$/);
  });

  test("F2: navigating to / right after Start still raises the toast with Open once the id is known", async ({ page }) => {
    await arm(page, { idAfterMs: 3_000 });
    await openKbPage(page, KB_FIXTURE);
    await openResolveConfirm(page);
    await page.getByTestId("kb-resolve-start").click();
    await expect(page.getByTestId("kb-resolve-dialog")).toHaveCount(0);
    // A CLIENT-side navigation (a reload would drop the tracker with the page).
    await page.evaluate(() => {
      window.history.pushState({}, "", "/");
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByTestId("kb-settings-page")).toHaveCount(0);
    await expect(page.getByTestId("toast-action")).toBeVisible({ timeout: 25_000 });
    await page.getByTestId("toast-action").click();
    await expect(page).toHaveURL(/\/session\/s-kb$/);
  });

  test("F3: stats never report an id → after 30 s one toast without an action says it will appear in the folder's sessions", async ({ page }) => {
    await page.clock.install();
    await arm(page, { idAfterMs: null });
    await openKbPage(page, KB_FIXTURE);
    await openResolveConfirm(page);
    await page.getByTestId("kb-resolve-start").click();
    await expect(page.getByTestId("kb-resolve-dialog")).toHaveCount(0);
    await page.clock.runFor(31_000);
    await expect(page.getByText(/it will appear in the folder's sessions/i)).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("toast-action")).toHaveCount(0);
  });
});
