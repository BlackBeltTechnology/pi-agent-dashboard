import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { statsAre } from "./fixtures/retro-ux/kb-pill.js";
import { expect, type Page, test } from "./fixtures.js";
import { gotoDashboard, pinDirectory } from "./helpers/index.js";
import {
  createWorktreeCard,
  destroyWorktreeCard,
  json,
  KB_FIXTURE as KB_SAMPLE,
  kbPageUrl,
  requireSetup,
  showCard,
  type WorktreeCard,
} from "./helpers/kb-page.js";

// KB folder slot — browser E2E against the disposable Docker harness.
// Covers tasks 6.1/6.2 (session-less worktree index through the UI), 3.x (row +
// five-state + settings-reachable-in-every-state gap fix), 4.x/5.x (config read
// + settings page), and 7.3 (mockup-parity browser pass).
//
// Fixture: docker/fixtures/kb-sample → materialized writable at /fixtures/
// kb-sample by test-entrypoint.sh (same mechanism as sample-git). It carries a
// knowledge_base.json (origin=project, sources:["."]) + two .md files, so
// "Index now" produces chunks>0 fast and deterministically with NO attached pi
// session (server-owned reindex). See change: add-kb-folder-slot.
const KB_FIXTURE = "/fixtures/kb-sample";

// Copy-from-parent fixture pair: a parent repo carrying a knowledge_base.json
// (origin=project, sources:["."]) and a nested worktree with NO config. Uses a
// `worktrees/` segment (not `.worktrees/`) so the PathPicker lists it (no hidden
// dir) while `parentRepoOf` still derives the parent. See change: add-kb-folder-slot.
const KB_PARENT = "/fixtures/kb-parent";
const KB_WORKTREE = "/fixtures/kb-parent/worktrees/kb-wt";

/**
 * Open the folder's Knowledge base page from its sidebar KB row and return the page's ONE state-varying
 * KB action (`kb-reindex-now`: Pin folder / Folder missing / Configure sources / Index now / Reindex now).
 *
 * The cog menu no longer renders the Maintenance group (redesign-settings-ux-and-onboarding) and the KB item
 * is `homePage`, so the page control is the single place the action lives. The worktree card additionally
 * renders `folder-kb-card-reindex`. See change: redesign-kb-folder-page-and-stale-resolver (D9).
 */
async function openKbAction(page: Page, cwd: string) {
  await kbRowFor(page, cwd).getByTestId("folder-kb-open-settings").click();
  await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
  return page.getByTestId("kb-reindex-now");
}

/** Trigger the folder's KB index/reindex from the KB page's action (enabled once stats settled). */
async function reindexFromKbPage(page: Page, cwd: string): Promise<void> {
  const action = await openKbAction(page, cwd);
  await expect(action).toBeEnabled({ timeout: 15_000 });
  await action.click();
  // Back to the dashboard: the Folder settings overlay would cover the sidebar row the caller reads next.
  await page.goBack();
  await expect(page.getByTestId("kb-settings-page")).toHaveCount(0);
}

/** The folder-kb-section under the nearest folder-card of a cwd's header anchor. */
function kbRowFor(page: Page, cwd: string) {
  return page.locator(
    `xpath=//*[@data-testid="folder-actions-menu-${cwd}"]/ancestor::div[.//*[@data-testid="folder-kb-section"]][1]//*[@data-testid="folder-kb-section"]`,
  );
}

/**
 * Navigate to the dashboard, dismiss the first-launch modal, and settle into a
 * state that exposes an add-folder affordance. Handles BOTH modes: a fresh/empty
 * container shows the onboarding CTA; once a folder exists the sidebar button
 * shows instead (the seeded sample-git sessions end over a long container life,
 * so either mode can occur).
 */
async function prepareShell(page: Page): Promise<void> {
  await gotoDashboard(page);
  const skip = page.getByRole("button", { name: /^skip$/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(
    page.getByTestId("onboarding-step-2-cta").or(page.getByTestId("dashboard-add-folder-btn")).first(),
  ).toBeVisible({ timeout: 30_000 });
}

/**
 * Pin via the shared helper. This spec used to carry its own copy to settle the
 * PathPicker's mount-time re-list before filling; that hardening now lives in
 * `pinDirectory` itself, so every spec gets it and there is one flow to keep
 * correct rather than two that can drift.
 */
async function pinFixture(page: Page, absPath: string): Promise<void> {
  await pinDirectory(page, absPath);
}

test.describe("KB folder slot", () => {
  test("renders, indexes session-less, and opens settings", async ({ page }) => {
    await prepareShell(page);

    // Idempotent: pin the fixture only if it is not already in the sidebar.
    // Anchor scoping uses the unconditional per-folder header testid
    // `folder-actions-menu-<cwd>` (the folder group div carries no testid, and
    // the sidebar hosts the seeded sample-git folder too — a bare
    // folder-kb-section would be ambiguous). No app testids added for E2E.
    const cwdAnchor = `folder-actions-menu-${KB_FIXTURE}`;
    if ((await page.getByTestId(cwdAnchor).count()) === 0) await pinFixture(page, KB_FIXTURE);

    // The KB row for THIS folder = the folder-kb-section under the nearest
    // ancestor folder-card of the cwd anchor.
    const kbRow = kbRowFor(page, KB_FIXTURE);
    await expect(kbRow).toBeVisible({ timeout: 20_000 });

    // Settings is reachable in EVERY state (the reachability gap fix).
    await expect(kbRow.getByTestId("folder-kb-open-settings")).toBeVisible();

    // Settle out of the transient "loading" state before branching (the row
    // reports data-state="loading" until the first /stats fetch resolves; a
    // single read could otherwise race it and skip the index click).
    await expect(kbRow).not.toHaveAttribute("data-state", "loading", { timeout: 15_000 });

    // Drive the session-less index if not already populated: Index now → POST
    // /api/kb/reindex runs in the dashboard-server process (no pi session) →
    // chunks>0 → the row flips to populated live.
    if ((await kbRow.getAttribute("data-state")) === "not-indexed") {
      await reindexFromKbPage(page, KB_FIXTURE);
    }
    await expect(kbRow).toHaveAttribute("data-state", "populated", { timeout: 30_000 });
    await expect(kbRow.getByTestId("folder-kb-count")).toContainText(/chunks/i);

    // The label opens the folder's Knowledge base page in Folder settings (real click dispatch).
    await kbRow.getByTestId("folder-kb-open-settings").click();
    await expect(page).toHaveURL(/\/folder\/.+\/settings\/addon\/kb$/);
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
    // Origin is project: no "Settings file" bootstrap group.
    await expect(page.getByTestId("kb-section-bootstrap")).toHaveCount(0);
    // The fixture's single source is listed; the dbPath field is editable.
    await expect(page.getByTestId("kb-source-row")).toHaveCount(1);
    await expect(page.getByTestId("kb-dbpath")).toHaveValue(/index\.db$/);
    // fix-kb-settings-reindex-gate: with resolved sources and a clean form,
    // the standalone rebuild is enabled (no config edit needed).
    await expect(page.getByTestId("kb-reindex-now")).toBeEnabled();
  });

  test("worktree bootstrap: Copy from parent repo seeds config + indexes", async ({ page }) => {
    await prepareShell(page);

    // Pin the parent (must be a KNOWN folder for Copy-from-parent's GET
    // /api/kb/config?cwd=parent to pass the cwd guard) AND the worktree.
    if ((await page.getByTestId(`folder-actions-menu-${KB_PARENT}`).count()) === 0) await pinFixture(page, KB_PARENT);
    if ((await page.getByTestId(`folder-actions-menu-${KB_WORKTREE}`).count()) === 0) await pinFixture(page, KB_WORKTREE);

    // Pinning a worktree now seeds its project config (develop's project setup); drop it so the folder is the
    // config-less worktree this test is about, then reload so the row re-reads the stats.
    inHarness(`rm -f ${KB_WORKTREE}/.pi/dashboard/knowledge_base.json`);
    await page.reload();
    const skip1 = page.getByRole("button", { name: /^skip$/i });
    if (await skip1.isVisible().catch(() => false)) await skip1.click();

    // The worktree ships no config → zero resolved sources → `no-sources`
    // (Configure sources, never a dead Index now). See change:
    // kb-denied-folder-pin-state (design D11).
    const wtRow = kbRowFor(page, KB_WORKTREE);
    await expect(wtRow).toBeVisible({ timeout: 20_000 });
    await expect(wtRow).not.toHaveAttribute("data-state", "loading", { timeout: 15_000 });
    await expect(wtRow).toHaveAttribute("data-state", "no-sources");

    // Settings is reachable even not-indexed (gap fix) → opens bootstrap panel.
    await wtRow.getByTestId("folder-kb-open-settings").click();
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
    // No project file yet: the "Settings file" group names the fallback and the bootstrap affordances show.
    await expect(page.getByTestId("kb-section-bootstrap")).toBeVisible();
    await expect(page.getByTestId("kb-copy-parent")).toBeVisible();
    await expect(page.getByTestId("kb-create-config")).toBeVisible();

    // Copy from parent repo → fetch parent config, seed sources[], PUT a project
    // config for the worktree, kick a reindex.
    await page.getByTestId("kb-copy-parent").click();
    // The project config is now written (origin flips: the "Settings file" group goes away) with the copied source.
    await expect(page.getByTestId("kb-section-bootstrap")).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByTestId("kb-source-row")).toHaveCount(1);
    // The Index row's note reflects the reindex ("<files> files · <chunks> chunks from <n> sources").
    await expect(page.getByTestId("kb-row-index")).toContainText(/files/i, { timeout: 30_000 });

    // Back to the dashboard, then reload so the row re-fetches: the v1 sidebar row
    // refetches on mount/expand/poll, not on an index driven from the settings
    // page (design §4 defers a kb_stats_update broadcast to v1.1). The reload
    // proves the worktree KB is now persisted + populated.
    await gotoDashboard(page);
    const skip2 = page.getByRole("button", { name: /^skip$/i });
    if (await skip2.isVisible().catch(() => false)) await skip2.click();
    const wtRowReloaded = kbRowFor(page, KB_WORKTREE);
    await expect(wtRowReloaded).toHaveAttribute("data-state", "populated", { timeout: 30_000 });
    await expect(wtRowReloaded.getByTestId("folder-kb-count")).toContainText(/chunks/i);

    // fix-kb-settings-reindex-gate — F7 (the reported complaint): the worktree
    // card's ONLY KB path is the `→` pill; on the page it opens, `Reindex now`
    // must be ENABLED (resolved sources non-empty, clean form) and the trigger
    // POST must be ACCEPTED — a reachable rebuild without editing the config.
    await wtRowReloaded.getByTestId("folder-kb-open-settings").click();
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
    const reindexNow = page.getByTestId("kb-reindex-now");
    await expect(reindexNow).toBeEnabled({ timeout: 15_000 });
    const postAccepted = page.waitForResponse(
      (r) => r.url().includes("/api/kb/reindex") && r.request().method() === "POST" && r.status() === 202,
      { timeout: 15_000 },
    );
    await reindexNow.click();
    await postAccepted;
    // The job runs server-side; the action re-enables once it settles and the
    // page keeps showing the live count (no wedge, no contradiction).
    await expect(reindexNow).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByTestId("kb-row-index")).toContainText(/files/i, { timeout: 30_000 });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// add-folder-actions-menu — F8: the collapsed header cluster must stay pinned
// top-right at ANY sidebar width. This spec already pins a deliberately long
// fixture path (`/fixtures/kb-parent/worktrees/kb-wt`), which is exactly the
// squeeze case, so the scenario lands here rather than in a new file.
//
// Sidebar width is seeded through its persisted key rather than dragged: the
// resize seam's geometry is not the subject, the layout under 220px is.
// ─────────────────────────────────────────────────────────────────────────────
test.describe("folder header cluster at a narrow sidebar (F8)", () => {
  test("the trigger stays on one line top-right and the parent path yields first", async ({ page }) => {
    await prepareShell(page);
    if ((await page.getByTestId(`folder-actions-menu-${KB_WORKTREE}`).count()) === 0) {
      await pinFixture(page, KB_WORKTREE);
    }

    await page.evaluate(() => localStorage.setItem("dashboard:sidebar-width", "220"));
    await page.reload();
    const skip = page.getByRole("button", { name: /^skip$/i });
    if (await skip.isVisible().catch(() => false)) await skip.click();

    const cluster = page.getByTestId(`folder-header-cluster-${KB_WORKTREE}`).first();
    const trigger = page.getByTestId(`folder-actions-menu-${KB_WORKTREE}`).first();
    const name = page.getByTestId(`folder-header-name-${KB_WORKTREE}`).first();
    const parent = page.getByTestId(`folder-header-parent-${KB_WORKTREE}`).first();
    const leaf = page.getByTestId(`folder-header-leaf-${KB_WORKTREE}`).first();
    await expect(trigger).toBeVisible({ timeout: 20_000 });

    const [clusterBox, nameBox, triggerBox] = await Promise.all([
      cluster.boundingBox(),
      name.boundingBox(),
      trigger.boundingBox(),
    ]);
    if (!clusterBox || !nameBox || !triggerBox) throw new Error("header boxes not measurable");

    // One line: the cluster shares the name row's vertical band, and holds a
    // single control so it has nothing to wrap.
    expect(clusterBox.height).toBeLessThanOrEqual(nameBox.height + 8);
    expect(Math.abs(clusterBox.y - nameBox.y)).toBeLessThan(nameBox.height);
    expect(await cluster.locator("> *").count()).toBe(1);

    // Top-right: the cluster ends to the right of the name region.
    expect(clusterBox.x).toBeGreaterThanOrEqual(nameBox.x + nameBox.width - 2);

    // Truncation priority: the parent path is clipped, the leaf keeps its floor.
    const [parentClipped, leafWidth] = await Promise.all([
      parent.evaluate((n) => n.scrollWidth > n.clientWidth + 1),
      leaf.evaluate((n) => n.getBoundingClientRect().width),
    ]);
    expect(parentClipped).toBe(true);
    expect(leafWidth).toBeGreaterThan(0);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// fix-kb-card-refresh-and-shared-stats — F2 (the reported defect): a reindex
// triggered from the KB settings panel must be reflected in the SIDEBAR KB row
// WITHOUT a page reload. Before the shared per-cwd stats store the two surfaces
// each held a private copy of the state, so the sidebar row only learned about
// the rebuild on a remount/reload (the assertion the spec above still makes).
//
// The count is made to genuinely CHANGE by dropping an extra markdown file into
// the fixture out-of-band (docker exec), so "updated" is observable and not a
// re-render of the same number. The file is removed again in afterEach, keeping
// the spec re-runnable against the shared container.
// ─────────────────────────────────────────────────────────────────────────────
const EXTRA_DOC = `${KB_FIXTURE}/e2e-shared-stats-extra.md`;

function harnessContainer(): string {
  // Never a literal port: global-setup derives PW_E2E_PORT from the harness
  // state file, which is also the fallback source when it is read directly.
  const port =
    process.env.PW_E2E_PORT ??
    String(JSON.parse(readFileSync(new URL("../../.pi-test-harness.json", import.meta.url), "utf8")).dashboardPort);
  return execFileSync("docker", ["ps", "--filter", `publish=${port}`, "--format", "{{.Names}}"], { encoding: "utf8" })
    .split("\n")
    .filter(Boolean)[0];
}
function inHarness(sh: string): void {
  execFileSync("docker", ["exec", harnessContainer(), "sh", "-c", sh], { encoding: "utf8" });
}

/**
 * Rebuild the folder's KB through the REST API and wait for the job to settle.
 * Setup goes through the API, assertions through the DOM — and the settled
 * chunk count comes back, so the baseline the test compares against is a fact,
 * not a reading of whatever a previous run left in the persisted index.
 */
async function reindexViaApi(page: Page, cwd: string): Promise<{ chunks: number }> {
  return await page.evaluate(async (c: string) => {
    await fetch(`/api/kb/reindex?cwd=${encodeURIComponent(c)}`, { method: "POST" });
    for (let i = 0; i < 200; i++) {
      const s = (await (await fetch(`/api/kb/stats?cwd=${encodeURIComponent(c)}`)).json()) as { indexing: boolean; chunks: number };
      if (!s.indexing) return { chunks: s.chunks };
      await new Promise((r) => setTimeout(r, 300));
    }
    throw new Error("reindex never settled");
  }, cwd);
}

test.describe("KB stats shared across surfaces (F2)", () => {
  test.afterEach(() => {
    try { inHarness(`rm -f ${EXTRA_DOC}`); } catch { /* container already down */ }
  });

  test("a reindex from the settings panel updates the sidebar row without a reload", async ({ page }) => {
    test.setTimeout(180_000);
    inHarness(`rm -f ${EXTRA_DOC}`);
    await prepareShell(page);

    const cwdAnchor = `folder-actions-menu-${KB_FIXTURE}`;
    if ((await page.getByTestId(cwdAnchor).count()) === 0) await pinFixture(page, KB_FIXTURE);

    const kbRow = kbRowFor(page, KB_FIXTURE);
    await expect(kbRow).toBeVisible({ timeout: 20_000 });
    await expect(kbRow).not.toHaveAttribute("data-state", "loading", { timeout: 15_000 });

    // Deterministic baseline: rebuild WITHOUT the extra doc. The index is a
    // persisted volume shared by every run, so the row's current number cannot
    // be trusted as the pre-reindex value.
    const baseline = await reindexViaApi(page, KB_FIXTURE);

    // Grow the corpus out-of-band so the panel-driven rebuild produces a
    // DIFFERENT count — "the row changed" must not be satisfiable by a re-render.
    inHarness(
      `printf '# e2e shared stats\n\n%s\n' "$(yes 'shared stats store convergence probe paragraph.' | head -n 40)" > ${EXTRA_DOC}`,
    );

    // Open the settings overlay; the sidebar row stays mounted behind it, and
    // the panel joining the shared store revalidates it onto the baseline.
    await kbRow.getByTestId("folder-kb-open-settings").click();
    await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 15_000 });
    await expect(kbRow).toBeVisible();
    await expect(kbRow).toHaveAttribute("data-state", "populated", { timeout: 30_000 });
    await expect(kbRow.getByTestId("folder-kb-count")).toContainText(String(baseline.chunks), { timeout: 30_000 });
    const before = (await kbRow.getByTestId("folder-kb-count").textContent()) ?? "";

    const reindexNow = page.getByTestId("kb-reindex-now");
    await expect(reindexNow).toBeEnabled({ timeout: 15_000 });
    await reindexNow.click();

    // NO reload, NO remount: the shared store fans the job out to the sidebar row.
    // Both conditions must hold AT THE SAME TIME. Asserted separately either one
    // can pass on a transient frame: `populated` is also the PRE-click state, and
    // the optimistic `pending` rewrites folder-kb-count to "indexing… N files", so
    // a rebuild that settles back on the OLD chunk count would still pass.
    await expect(async () => {
      await expect(kbRow).toHaveAttribute("data-state", "populated", { timeout: 1_000 });
      await expect(kbRow.getByTestId("folder-kb-count")).not.toHaveText(before, { timeout: 1_000 });
    }).toPass({ timeout: 90_000 });
    await expect(kbRow.getByTestId("folder-kb-count")).toContainText(/chunks/i);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// kb-denied-folder-pin-state — F10 (denied → Pin → admitted) and F13 (missing /
// no-sources). `/api/kb/stats` is route-mocked: the harness cannot easily
// produce an archived-only (unadmitted) folder or a removed one, and the row's
// rendering + action routing is the subject, not the server guard (covered by
// kb-routes L1). Pattern: tests/e2e/mcp-client-folder-mobile.spec.ts (403 route).
// ─────────────────────────────────────────────────────────────────────────────
test.describe("KB row: denied / missing / no-sources", () => {
  const STATS_ROUTE = "**/api/kb/stats*";
  const baseStats = { files: 0, chunks: 0, indexed: false, staleCount: 0, indexing: false, jobStatus: "idle" };

  async function ensureFixturePinned(page: Page): Promise<void> {
    await prepareShell(page);
    if ((await page.getByTestId(`folder-actions-menu-${KB_FIXTURE}`).count()) === 0) await pinFixture(page, KB_FIXTURE);
  }

  /** Reload so the module-level stats store re-fetches through the route. */
  async function reloadShell(page: Page): Promise<void> {
    await page.reload();
    const skip = page.getByRole("button", { name: /^skip$/i });
    if (await skip.isVisible().catch(() => false)) await skip.click();
  }

  test("F10: a cwd refusal shows 'not allowed'; Pin folder converges to the real KB state without reload", async ({ page }) => {
    await ensureFixturePinned(page);
    const sentFrames: string[] = [];
    page.on("websocket", (ws) => ws.on("framesent", (f) => sentFrames.push(String(f.payload))));
    await page.route(STATS_ROUTE, (route) =>
      route.fulfill({
        status: 403,
        contentType: "application/json",
        body: JSON.stringify({ error: "cwd not allowed", reason: "cwd is not a known session or pinned directory.", hint: "Pin it." }),
      }),
    );
    await reloadShell(page);

    const row = kbRowFor(page, KB_FIXTURE);
    await expect(row).toHaveAttribute("data-state", "denied", { timeout: 20_000 });
    await expect(row.getByTestId("folder-kb-count")).toContainText("not allowed");
    await expect(row.getByTestId("folder-kb-count")).not.toContainText("index failed");

    // The KB page (still denied) carries the Pin folder action. Admission then resolves for real: drop the
    // mock BEFORE pinning so the post-pin refetch (broadcast or PIN_GUARD_MS elapse) reaches the server.
    const item = await openKbAction(page, KB_FIXTURE);
    await expect(item).toContainText("Pin folder");
    await page.unroute(STATS_ROUTE);
    await item.click();

    await expect.poll(() => sentFrames.some((f) => f.includes('"pin_directory"') && f.includes(KB_FIXTURE)), { timeout: 10_000 }).toBe(true);
    await expect(row).not.toHaveAttribute("data-state", /^(denied|pinning)$/, { timeout: 15_000 });
    await expect(row.getByTestId("folder-kb-count")).toContainText(/not indexed|chunks/i);
  });

  test("F13: 'folder missing' disables the action; 'no sources' routes Configure sources to settings", async ({ page }) => {
    await ensureFixturePinned(page);
    const reindexPosts: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().includes("/api/kb/reindex")) reindexPosts.push(r.url());
    });
    let body: Record<string, unknown> = { ...baseStats, folderMissing: true, sourceCount: 0 };
    await page.route(STATS_ROUTE, (route) =>
      route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) }),
    );
    await reloadShell(page);

    const row = kbRowFor(page, KB_FIXTURE);
    await expect(row).toHaveAttribute("data-state", "missing", { timeout: 20_000 });
    await expect(row.getByTestId("folder-kb-count")).toContainText("folder missing");
    const missingItem = await openKbAction(page, KB_FIXTURE);
    await expect(missingItem).toContainText("Folder missing");
    await expect(missingItem).toBeDisabled();

    body = { ...baseStats, folderMissing: false, sourceCount: 0 };
    await reloadShell(page);
    await expect(row).toHaveAttribute("data-state", "no-sources", { timeout: 20_000 });
    await expect(row.getByTestId("folder-kb-count")).toContainText("no sources");
    // The page is already open after the reload: Configure sources opens its Add source dialog (no reindex).
    const configure = page.getByTestId("kb-reindex-now");
    await expect(configure).toContainText("Configure sources");
    await configure.click();
    await expect(page.getByTestId("kb-source-input")).toBeVisible({ timeout: 10_000 });
    await expect(page).toHaveURL(/\/folder\/.+\/settings\/addon\/kb$/);
    expect(reindexPosts).toEqual([]);
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// redesign-kb-folder-page-and-stale-resolver — the stale count is its own sibling button on the worktree
// session card (test-plan #E40, #E41, #F5). The card needs a real worktree + session (beforeAll, as
// fix-slot-pill-legend-overflow.spec.ts); `/api/kb/stats` is stubbed for every cwd.
// Below `sm` (640 px) the desktop card is replaced by the mobile card, which has no KB slot, so the card
// runs at 768/1440 only; the 44 px touch size is pinned by the L1 class assertion.
// ─────────────────────────────────────────────────────────────────────────────
const STALE_BRANCH = `e2e-stale-btn-${Date.now().toString(36)}`;

test.describe("KB card — stale-resolve button", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(240_000);
  let card: WorktreeCard = { worktreePath: "", sessionId: "", setupError: "" };

  // Spawned in beforeAll ON PURPOSE: a session created inside a test body is reaped before the next test runs.
  test.beforeAll(async () => {
    card = await createWorktreeCard(STALE_BRANCH);
  });
  test.afterAll(async () => {
    await destroyWorktreeCard(card, STALE_BRANCH);
  });

  /** The card's kb section DOM order: [pill, kb-stale-resolve?, folder-kb-card-reindex]. */
  async function siblingOrder(section: import("@playwright/test").Locator): Promise<string[]> {
    return section.evaluate((root) =>
      [...root.children].map((el) => {
        const id = el.getAttribute("data-testid") ?? el.querySelector("[data-testid]")?.getAttribute("data-testid") ?? "";
        return id === "folder-kb-open-settings" || el.querySelector('[data-testid="folder-kb-open-settings"]') ? "pill" : id;
      }),
    );
  }

  test("E40: no stale button for denied/missing/error/indexing with retained staleCount:3; present between pill and reindex for stale", async ({ page }) => {
    requireSetup(card);
    const hidden: Array<[string, Record<string, unknown>, number]> = [
      ["denied", { error: "cwd not allowed", reason: "not pinned", hint: "pin it", staleCount: 3 }, 403],
      ["missing", { staleCount: 3, folderMissing: true }, 200],
      ["error", { staleCount: 3, jobStatus: "error", lastError: "boom" }, 200],
      ["indexing", { staleCount: 3, indexing: true, jobStatus: "running" }, 200],
    ];
    for (const [state, over, status] of hidden) {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await statsAre(over, status)(page);
      const el = await showCard(page, card, state);
      await expect(el.getByTestId("kb-stale-resolve"), state).toHaveCount(0);
    }
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await statsAre({ staleCount: 3 })(page);
    const el = await showCard(page, card, "stale");
    await expect(el.getByTestId("kb-stale-resolve")).toHaveCount(1);
    expect(await siblingOrder(el.getByTestId("folder-kb-section"))).toEqual(["pill", "kb-stale-resolve", "folder-kb-card-reindex"]);
  });

  test("E41: sidebar keeps folder-kb-stale inside the pill with no non-pill focusable; the card has two ordered siblings and no in-pill marker", async ({ page }) => {
    requireSetup(card);
    await statsAre({ staleCount: 3 })(page);
    const el = await showCard(page, card, "stale");

    // Card: the stale button + reindex control are siblings of the pill; the pill has no marker.
    const cardSection = el.getByTestId("folder-kb-section");
    expect(await siblingOrder(cardSection)).toEqual(["pill", "kb-stale-resolve", "folder-kb-card-reindex"]);
    await expect(cardSection.getByTestId("folder-kb-open-settings").getByTestId("folder-kb-stale")).toHaveCount(0);
    await expect(cardSection.getByTestId("folder-kb-open-settings")).toHaveAccessibleName(/3 stale/);
    await expect(cardSection.getByTestId("kb-stale-resolve")).toHaveAccessibleName("Resolve 3 stale rows");

    // Sidebar (the folder's own KB section, outside any session card): marker in the pill, no sibling control.
    const sidebar = page
      .locator(`[data-testid="folder-kb-section"][data-state="stale"]`)
      .filter({ hasNot: page.locator('[data-testid="kb-stale-resolve"]') })
      .first();
    await expect(sidebar.getByTestId("folder-kb-open-settings").getByTestId("folder-kb-stale")).toBeVisible();
    const nonPillFocusables = await sidebar.evaluate((root) => {
      const pill = root.querySelector('[data-testid="folder-kb-open-settings"]');
      return [...root.querySelectorAll<HTMLElement>('button, a[href], [tabindex]:not([tabindex="-1"]), input, select')].filter(
        (n) => !pill?.contains(n) && n !== pill,
      ).length;
    });
    expect(nonPillFocusables).toBe(0);
  });

  test("F5: stale → starting (disabled) → spinner opening the session → still shown at count 0 → gone, page 'None'", async ({ page }) => {
    requireSetup(card);
    let phase: "stale" | "starting" | "running" | "running-zero" | "idle" = "stale";
    const body = () => {
      switch (phase) {
        case "stale":
          return { staleCount: 3 };
        case "starting":
          return { staleCount: 3, resolver: { running: true } };
        case "running":
          return { staleCount: 3, resolver: { running: true, sessionId: "s-kb" } };
        case "running-zero":
          return { staleCount: 0, resolver: { running: true, sessionId: "s-kb" } };
        default:
          return { staleCount: 0 };
      }
    };
    await page.route(
      (url) => url.pathname === "/api/kb/stats",
      (route) => (route.request().method() === "GET" ? json(route, { files: 412, chunks: 19397, indexed: true, indexing: false, jobStatus: "idle", sourceCount: 2, ...body() }) : route.fallback()),
    );
    const el = await showCard(page, card, "stale");
    const button = el.getByTestId("kb-stale-resolve");
    await expect(button).toBeEnabled();

    // The store polls every 5 s while a resolver runs; allow two ticks per transition.
    phase = "starting";
    await page.reload();
    const again = await showCard(page, card);
    await expect(again.getByTestId("kb-stale-resolve")).toBeDisabled({ timeout: 20_000 });
    await expect(again.getByTestId("kb-stale-resolve")).toHaveAccessibleName("Starting…");

    phase = "running";
    await expect(again.getByTestId("kb-stale-resolve")).toBeEnabled({ timeout: 15_000 });
    await expect(again.getByTestId("kb-stale-resolve")).toHaveAccessibleName("Resolving stale rows - open the session");
    await expect(again.getByTestId("kb-stale-resolve").locator("svg").first()).toHaveClass(/animate-spin/);

    phase = "running-zero";
    await expect(again.getByTestId("kb-stale-resolve")).toContainText("0", { timeout: 15_000 });

    // The page shows the same state (opened from the card's folder).
    await page.goto(kbPageUrl(KB_SAMPLE));
    await expect(page.getByTestId("kb-row-stale")).toContainText("Resolving…", { timeout: 20_000 });
    await expect(page.getByTestId("kb-resolve-open")).toHaveText("Open session");

    // Clicking opens the session, not the confirm.
    await page.getByTestId("kb-resolve-open").click();
    await expect(page).toHaveURL(/\/session\/s-kb$/);
    await expect(page.getByTestId("kb-resolve-dialog")).toHaveCount(0);

    phase = "idle";
    await page.goto(kbPageUrl(KB_SAMPLE));
    await expect(page.getByTestId("kb-row-stale")).toContainText("None", { timeout: 20_000 });
    await expect(page.getByTestId("kb-resolve-open")).toHaveCount(0);
    const final = await showCard(page, card);
    await expect(final.getByTestId("kb-stale-resolve")).toHaveCount(0);
  });
});
