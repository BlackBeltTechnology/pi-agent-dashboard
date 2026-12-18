import { execFileSync } from "node:child_process";
import { expect, type Page, test } from "./fixtures.js";
import { resolveContainer } from "./helpers/container-proc.js";
import { inContainer } from "./helpers/folder-collapse.js";
import { byTestId, ensureFixtureGitGroup, FIXTURE_GIT, gotoDashboard, installFrameInjector, spawnFreshGitSession } from "./helpers/index.js";

/**
 * Add-ons hub (change: addons-hub-declutter).
 *
 * F5 — the legacy `/settings/packages` URL replace-redirects to
 *      `/settings/add-ons`; the rail shows `ADD-ONS › Add-ons` active, the
 *      heading reads `Add-ons`, and no dashboard-managed bridge row
 *      (`index.ts`) renders in the installed list.
 * F4 — at a 375px viewport the Plugins rail entry is collapsed by default with
 *      a child count, expands in place without navigating, and the choice
 *      survives a reload.
 *
 * The dashboard port comes from the Playwright baseURL (docker/test-up.sh →
 * .pi-test-harness.json); nothing is hardcoded here.
 */
/** `<FIXTURE_GIT>/.pi/settings.json` read inside the harness container (`null` when absent). */
function folderSettingsFile(): string | null {
  const out = execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", `[ -f ${FIXTURE_GIT}/.pi/settings.json ] && cat ${FIXTURE_GIT}/.pi/settings.json || echo __ABSENT__`], {
    encoding: "utf8",
  });
  return out === "__ABSENT__\n" ? null : out;
}

test.describe("Add-ons hub", () => {
  // An ended run stays open until answered (addons-queue-strip-and-result-banners), so every test
  // starts from a clean queue: wait for idle, then close any ended run without reloading.
  test.beforeEach(async ({ request }) => {
    type Q = { running: unknown; queued: unknown[]; run: { endId: string | null } | null };
    const read = async () => ((await (await request.get("/api/packages/queue")).json()) as { data: Q }).data;
    await expect
      .poll(async () => {
        const q = await read();
        return !q.running && q.queued.length === 0;
      }, { timeout: 180_000 })
      .toBe(true);
    const q = await read();
    if (q.run?.endId) await request.post("/api/packages/queue/reload", { data: { endId: q.run.endId, reload: false } });
    await expect.poll(async () => (await read()).run, { timeout: 10_000 }).toBeNull();
  });

  test("F5: /settings/packages lands on the Add-ons page without bridge rows", async ({ page }) => {
    await gotoDashboard(page);
    await page.goto("/settings/packages");

    await expect(page).toHaveURL(/\/settings\/add-ons$/, { timeout: 15_000 });
    await byTestId(page, "settingsContent").waitFor({ state: "visible", timeout: 15_000 });

    // The redesigned rail lists Add-ons under Extend. See change: redesign-settings-ux-and-onboarding.
    const group = page.getByTestId("settings-nav-group-extend");
    await expect(group).toBeVisible();
    await expect(group.getByTestId("nav-add-ons")).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("heading", { level: 2, name: "Add-ons" })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("Pi Ecosystem", { exact: true })).toHaveCount(0);

    // Dashboard-managed bridge entries (`<plugin>/src/bridge/index.ts`) are hidden.
    await expect(page.getByTestId("addons-filter")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText("index.ts", { exact: true })).toHaveCount(0);
  });

  test("the explainer is retired (kind chips carry the glossary); no recommended entry is both row and card", async ({ page }) => {
    await gotoDashboard(page);
    await page.goto("/settings/add-ons");
    // See change: rework-addons-browse-tab — no standalone explainer, no header link.
    await expect(page.getByTestId("addons-filter")).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("addons-explainer-toggle")).toHaveCount(0);
    await expect(page.getByTestId("addons-explainer-link")).toHaveCount(0);

    // Recommended once: an entry with an installed row has no card in the Discover tab.
    await page.getByTestId("addons-tab-installed").waitFor({ state: "visible", timeout: 30_000 });
    await expect(page.locator("[data-testid^='addon-row-']").first()).toBeVisible({ timeout: 30_000 });
    const catalogRes = await page.request.get("/api/addons/catalog");
    const rowNames = ((await catalogRes.json()) as { features: Array<{ packages: Array<{ source: string }> }> }).features.flatMap(
      (f) => f.packages.map((p) => p.source),
    );
    await page.getByTestId("addons-tab-discover").click();
    await page.getByTestId("package-browser").waitFor({ state: "visible", timeout: 30_000 });
    const cardIds = await page
      .locator("[data-testid^='rec-row-'][data-state='done']")
      .evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("rec-row-", "")));
    // A recommended row in the done state is an installed entry; installed-globally ones must not be listed.
    // (Folder-only installs legitimately keep a card, hence the harness has none.)
    expect(cardIds.filter((id) => rowNames.some((src) => src.includes(id)))).toEqual([]);
  });

  // The redesigned shell: the add-on settings group lives in the desktop rail (phones get the grouped
  // list), its toggle carries no count. See change: redesign-settings-ux-and-onboarding.
  test("F4: Add-on settings group is collapsed by default, expands in place, persists across reload", async ({ page }) => {
    await gotoDashboard(page);
    await page.goto("/settings/appearance");
    await byTestId(page, "settingsContent").waitFor({ state: "visible", timeout: 15_000 });

    const toggle = page.getByTestId("nav-plugins-toggle");
    await expect(toggle).toBeVisible({ timeout: 30_000 });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("[data-testid^='nav-plugin-']:not([data-testid^='nav-plugin-status-'])")).toHaveCount(0);

    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(page).toHaveURL(/\/settings\/appearance$/);
    await expect(page.locator("[data-testid^='nav-plugin-']:not([data-testid^='nav-plugin-status-'])").first()).toBeVisible();

    await page.reload();
    await byTestId(page, "settingsContent").waitFor({ state: "visible", timeout: 15_000 });
    await expect(page.getByTestId("nav-plugins-toggle")).toHaveAttribute("aria-expanded", "true", { timeout: 30_000 });
  });
  // See change: addons-hub-feature-catalog (test-plan #F6, #F7).
  test("F6: Goal off and on round-trips through the hub switch and the settings entry", async ({ page }) => {
    await gotoDashboard(page);
    const catalog = await page.request.get("/api/addons/catalog");
    const features = ((await catalog.json()) as { features: Array<{ id: string; packages: unknown[] }> }).features;
    const goal = features.find((f) => f.id === "plugin:goal");
    test.skip(!goal || goal.packages.length === 0, "Goal's pi-goal-hermes package is not installed in this harness");

    await page.goto("/settings/add-ons");
    const sw = page.getByTestId("addon-switch-plugin:goal");
    await expect(sw).toHaveAttribute("aria-checked", "true", { timeout: 30_000 });
    await sw.click();
    await page.getByTestId("addon-toggle-confirm-button").click();
    await expect(sw).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });

    await page.reload();
    await expect(page.getByTestId("addon-switch-plugin:goal")).toHaveAttribute("aria-checked", "false", { timeout: 30_000 });
    const off = ((await (await page.request.get("/api/addons/catalog")).json()) as { features: Array<{ id: string; state: string }> }).features;
    expect(off.find((f) => f.id === "plugin:goal")?.state).toBe("off");

    await page.getByTestId("addon-switch-plugin:goal").click();
    await expect(page.getByTestId("addon-switch-plugin:goal")).toHaveAttribute("aria-checked", "true", { timeout: 15_000 });
  });

  test("F7: the selected tab survives a reload", async ({ page }) => {
    await gotoDashboard(page);
    await page.goto("/settings/add-ons");
    await page.getByTestId("addons-tab-discover").click();
    await expect(page).toHaveURL(/\?tab=discover/);
    await page.reload();
    await expect(page.getByTestId("addons-tab-discover")).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
    await expect(page.getByTestId("package-browser")).toBeVisible({ timeout: 30_000 });
  });

  // See change: addons-hub-folder-view (test-plan #F16): the rail badge and the Issues tab
  // share one count, and the health panel lives inside the tab at both widths.
  for (const width of [1440, 375]) {
    test(`F16: Issues tab at ${width}px — rail badge equals the tab count, panel inside the tab`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoDashboard(page);
      // One stale entry guarantees a non-zero count whatever plugins the harness has.
      await page.route("**/api/packages/health", (route) =>
        route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            success: true,
            data: {
              entries: [{ source: "npm:gone", status: "stale-npm", reason: "not installed" }],
              summary: { ok: 0, staleNpm: 1, missingPath: 0, duplicateGroups: [] },
            },
          }),
        }),
      );
      await page.goto("/settings/add-ons?tab=issues");
      const tab = page.getByTestId("addons-tab-issues");
      await expect(tab).toHaveAttribute("aria-selected", "true", { timeout: 30_000 });
      await expect(tab).toContainText(/\d+/, { timeout: 30_000 }); // the count arrives with the health snapshot
      const count = Number(/(\d+)/.exec((await tab.textContent()) ?? "")?.[1]);
      expect(count).toBeGreaterThanOrEqual(1);
      await expect(page.getByTestId("addons-issues-tab").getByTestId("package-health-panel")).toBeVisible();
      if (width >= 768) {
        await expect(page.getByTestId("nav-addons-issues")).toContainText(String(count));
      } else {
        // Phone: the badge sits on the Add-ons row of the grouped list. See change: redesign-settings-ux-and-onboarding.
        await page.goto("/settings");
        await expect(page.getByTestId("phone-settings-row-add-ons")).toContainText(String(count), { timeout: 30_000 });
      }
    });
  }

  // See change: addons-hub-folder-view (test-plan #F11): off, reload, on at a trusted folder.
  test("F11: a From Global add-on turned off here persists across reload and restores the file on re-enable", async ({ page }) => {
    await gotoDashboard(page);
    await ensureFixtureGitGroup(page);
    const original = folderSettingsFile();
    // Trust the folder up front so no dialog interrupts the round trip.
    const url = `/folder/${Buffer.from(FIXTURE_GIT).toString("base64url")}/settings/add-ons`;
    await page.goto(url);
    await expect(page.getByTestId("folder-addons-strip")).toBeVisible({ timeout: 30_000 });
    const row = page.locator('[data-testid^="folder-addon-row-"]').first();
    await row.waitFor({ state: "visible", timeout: 30_000 }); // the harness ships global packages (docker/test-entrypoint.sh)
    const sw = row.locator('[data-testid^="folder-addon-switch-"]');
    const turnedOff = page.getByTestId("folder-strip-off");
    await expect(turnedOff).toContainText("0");

    await sw.click();
    // An untrusted folder asks first; approve it so the toggle is retried.
    const dialog = page.getByTestId("resource-trust-dialog");
    const offBadge = row.locator('[data-testid^="folder-addon-state-"]');
    // Wait for whichever comes first: the trust prompt or the completed off state (isVisible() does not wait).
    await expect(dialog.or(offBadge)).toBeVisible({ timeout: 15_000 });
    if (await dialog.isVisible()) await dialog.getByTestId("resource-trust-option-trust").click();
    await expect(offBadge).toHaveText("off in this folder", { timeout: 15_000 });
    await expect(turnedOff).toContainText("1");

    await page.reload();
    await expect(page.locator('[data-testid^="folder-addon-state-"]').first()).toHaveText("off in this folder", { timeout: 30_000 });
    await expect(page.getByTestId("folder-strip-off")).toContainText("1");

    await page.locator('[data-testid^="folder-addon-switch-"]').first().click();
    await expect(page.getByTestId("folder-strip-off")).toContainText("0", { timeout: 15_000 });
    // The delta is gone again: the catalog reports the feature as inherited.
    const cat = (await (await page.request.get(`/api/addons/catalog?scope=local&cwd=${encodeURIComponent(FIXTURE_GIT)}`)).json()) as {
      features: Array<{ folderState?: string }>;
    };
    expect(cat.features.filter((f) => f.folderState === "off-here")).toHaveLength(0);
    // ...and the folder's settings file is byte-for-byte what it was before the round trip.
    expect(folderSettingsFile()).toBe(original);
  });
  // See change: addons-browse-hide-installed (test-plan #E20): a folder-installed recommended entry leaves Browse.
  test("E20: a folder-installed recommended add-on is not in folder Browse and is listed in What loads here", async ({ page }) => {
    await gotoDashboard(page);
    await ensureFixtureGitGroup(page);
    const original = folderSettingsFile();
    const sh = (cmd: string) => execFileSync("docker", ["exec", resolveContainer(), "sh", "-c", cmd], { encoding: "utf8" });
    try {
      sh(`mkdir -p ${FIXTURE_GIT}/.pi && printf '%s' '{"packages":["npm:pi-simplify"]}' > ${FIXTURE_GIT}/.pi/settings.json`);
      const base = `/folder/${Buffer.from(FIXTURE_GIT).toString("base64url")}/settings/add-ons`;
      await page.goto(base);
      await expect(page.getByTestId("folder-addons-strip")).toBeVisible({ timeout: 30_000 });
      await expect(page.locator('[data-testid^="folder-addon-row-"]', { hasText: /pi-simplify/i }).first()).toBeVisible({ timeout: 30_000 });
      await page.getByTestId("folder-addons-tab-discover").click();
      await page.getByTestId("package-browser").waitFor({ state: "visible", timeout: 30_000 });
      await expect(page.getByTestId("rec-row-pi-simplify")).toHaveCount(0);
    } finally {
      sh(original === null ? `rm -f ${FIXTURE_GIT}/.pi/settings.json` : `printf '%s' '${original.replace(/'/g, "'\\''")}' > ${FIXTURE_GIT}/.pi/settings.json`);
    }
  });
  // See change: addons-browse-hide-installed (test-plan #F5): installing from Browse moves the add-on to Installed.
  test("F5: an installed add-on shows Installed, then leaves Browse and appears on the Installed tab", async ({ page }) => {
    test.setTimeout(240_000);
    await openBrowse(page);
    await expect(page.locator(SEEDED).first()).toBeVisible({ timeout: 30_000 });
    const id = ((await page.locator(SEEDED).first().getAttribute("data-testid")) ?? "").replace("rec-install-", "");
    await page.getByTestId(`rec-install-${id}`).click();
    const confirm = page.getByRole("button", { name: /^Install$/ });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(page.getByTestId(`rec-row-${id}`)).toHaveCount(0, { timeout: 180_000 });
    await page.goto("/settings/add-ons?tab=installed");
    await expect(page.getByTestId("addons-tabs")).toBeVisible({ timeout: 30_000 });
  });

  // See change: rework-addons-browse-tab (test-plan #F5, #F6, #F7, #X15). Need the harness with PI_E2E_SEED=1.
  // Row Install buttons only: the bulk Install menu uses `rec-bulk-install*`, outside this prefix.
  const SEEDED = "[data-testid^='rec-install-']";

  async function openBrowse(page: Page): Promise<void> {
    await gotoDashboard(page);
    await page.goto("/settings/add-ons?tab=discover");
    await page.getByTestId("package-browser").waitFor({ state: "visible", timeout: 30_000 });
  }

  /** The ids of the first `n` recommended rows that still offer Install. */
  async function firstInstallable(page: Page, n: number): Promise<string[]> {
    await expect(page.locator(SEEDED).nth(n - 1)).toBeVisible({ timeout: 30_000 });
    const ids = await page.locator(SEEDED).evaluateAll((els) => els.map((e) => (e.getAttribute("data-testid") ?? "").replace("rec-install-", "")));
    return ids.slice(0, n);
  }

  const rowState = (page: Page, id: string) => page.getByTestId(`rec-row-${id}`);

  test("F5: two tabs see the same install queue", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const ctxB = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const pageB = await ctxB.newPage();
    try {
      await openBrowse(page);
      await openBrowse(pageB);
      const [first, second] = await firstInstallable(page, 2);

      await page.getByTestId(`rec-install-${first}`).click();
      await page.getByTestId(`rec-install-${second}`).click();
      await expect(rowState(page, first)).toHaveAttribute("data-state", "running", { timeout: 15_000 });
      await expect(rowState(page, second)).toHaveAttribute("data-state", "queued", { timeout: 15_000 });
      // The mirrored queue reaches the other tab within 2 s.
      await expect(rowState(pageB, first)).toHaveAttribute("data-state", "running", { timeout: 2_000 });
      await expect(rowState(pageB, second)).toHaveAttribute("data-state", "queued", { timeout: 2_000 });

      // "done" is a 3 s sticky state and the finished row then leaves the list, so watch all four rows at once.
      await Promise.all(
        [page, pageB].flatMap((p) => [first, second].map((id) => expect(rowState(p, id)).toHaveAttribute("data-state", "done", { timeout: 180_000 }))),
      );
    } finally {
      await ctxB.close();
    }
  });

  test("F6: cancelling a queued install in one tab clears it in both; only one install runs", async ({ page, browser }) => {
    test.setTimeout(240_000);
    const ctxB = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const pageB = await ctxB.newPage();
    try {
      await openBrowse(page);
      await openBrowse(pageB);
      const [first, second] = await firstInstallable(page, 2);
      const before = ((await (await page.request.get("/api/packages/installed")).json()) as { data?: unknown[] }).data?.length ?? 0;

      await page.getByTestId(`rec-install-${first}`).click();
      await page.getByTestId(`rec-install-${second}`).click();
      await expect(rowState(pageB, second)).toHaveAttribute("data-state", "queued", { timeout: 5_000 });

      await rowState(pageB, second).getByTestId("install-action-cancel").click();
      for (const p of [page, pageB]) {
        await expect(rowState(p, second)).toHaveAttribute("data-state", "idle", { timeout: 5_000 });
        await expect(p.getByTestId(`rec-install-${second}`)).toBeVisible();
      }
      await expect(rowState(page, first)).toHaveAttribute("data-state", "done", { timeout: 180_000 });
      const after = ((await (await page.request.get("/api/packages/installed")).json()) as { data?: unknown[] }).data?.length ?? 0;
      expect(after - before).toBe(1);
    } finally {
      await ctxB.close();
    }
  });

  test("F7: the search box stays pinned while the settings content scrolls", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openBrowse(page);
    await page.getByTestId("rec-show-all").click();
    const search = page.getByTestId("package-search-input");
    await expect(search).toBeVisible();
    // Scroll the real pane (`.settings-scroll`, inside `settings-content`; strip + dock are its siblings) to the end.
    const pane = page.locator("[data-testid='settings-content'] .settings-scroll").first();
    const scrolled = await pane.evaluate((el) => {
      el.style.scrollBehavior = "auto";
      el.scrollTop = el.scrollHeight;
      return el.scrollTop;
    });
    expect(scrolled).toBeGreaterThan(100); // the content really scrolled
    // The tab bar scrolls away; the search bar stays pinned at the top of the pane.
    const paneTop = (await pane.boundingBox())?.y ?? 0;
    await expect.poll(async () => Math.round(((await page.getByTestId("search-bar").boundingBox())?.y ?? -9999) - paneTop)).toBeGreaterThanOrEqual(0);
    const offset = ((await page.getByTestId("search-bar").boundingBox())?.y ?? -9999) - paneTop;
    expect(offset).toBeLessThan(24);
    await expect(search).toBeInViewport();
  });

  // See change: fix-addons-browse-schema-drift (test-plan #10).
  test("#10: the Install menu queues every missing suggested row", async ({ page }) => {
    test.setTimeout(240_000);
    await openBrowse(page);
    await expect(page.locator(SEEDED).first()).toBeVisible({ timeout: 30_000 });
    const section = page.getByTestId("rec-section");
    // The menu covers the full list, so collect from the expanded one (missing suggested rows can sit past row 6).
    const showAll = section.getByTestId("rec-show-all");
    if ((await showAll.count()) > 0 && (await showAll.getAttribute("aria-expanded")) === "false") await showAll.click();
    // A row finished by an earlier test keeps its 3 s "done" state; let it settle before counting.
    await expect(section.locator("[data-testid^='rec-row-'][data-state='done']")).toHaveCount(0, { timeout: 15_000 });
    await section.getByTestId("rec-bulk-install").click();
    const suggested = page.getByTestId("rec-bulk-install-suggested");
    await expect(suggested).toBeVisible();
    test.skip((await suggested.getAttribute("aria-disabled")) === "true", "harness seed has no missing suggested entry");
    const count = Number((await suggested.textContent())?.match(/(\d+)\s*$/)?.[1] ?? 0);
    expect(count).toBeGreaterThan(0);
    // Missing suggested rows: idle rows carrying the Required / Suggested mark.
    const ids = await section.locator("[data-testid^='rec-row-'][data-state='idle']").evaluateAll((els) =>
      els.filter((e) => /\b(Required|Suggested)\b/.test(e.textContent ?? "")).map((e) => (e.getAttribute("data-testid") ?? "").replace("rec-row-", "")),
    );
    expect(ids).toHaveLength(count);
    await suggested.click();
    await expect(page.getByTestId("rec-bulk-install-menu")).toHaveCount(0);
    for (const id of ids) {
      await expect(rowState(page, id)).toHaveAttribute("data-state", /^(queued|running|done)$/, { timeout: 15_000 });
    }
    // Leave the shared harness clean: cancel what is still queued, let the running one finish.
    for (const id of ids) {
      if ((await rowState(page, id).getAttribute("data-state")) === "queued") await rowState(page, id).getByTestId("install-action-cancel").click();
    }
    for (const id of ids) {
      await expect(rowState(page, id)).toHaveAttribute("data-state", /^(idle|done)$/, { timeout: 180_000 });
    }
  });

  // See change: addons-queue-strip-and-result-banners — a finished run ASKS first (no automatic reload).
  test("X15: two installs back to back reload a running session once, only after Reload is pressed", async ({ page }) => {
    test.setTimeout(300_000);
    const seen: Array<{ status: string }> = [];
    let sessionId: string | undefined;
    // Live `command_feedback` frames can be wrapped (batches), so walk each frame like terminal-reload-inprocess.spec.ts.
    type Frame = { type?: string; sessionId?: string; event?: { eventType?: string; data?: { command?: string; status?: string } } };
    const visit = (node: unknown): void => {
      if (!node || typeof node !== "object") return;
      if (!Array.isArray(node)) {
        const f = node as Frame;
        const d = f.event?.data;
        if (f.type === "event" && f.event?.eventType === "command_feedback" && d?.command === "/reload" && (d.status === "completed" || d.status === "error")) {
          if (f.sessionId === sessionId) seen.push({ status: d.status });
          return;
        }
      }
      for (const v of Object.values(node)) visit(v);
    };
    page.on("websocket", (ws) => {
      ws.on("framereceived", ({ payload }) => {
        if (typeof payload !== "string" || !payload.includes("/reload")) return;
        try {
          visit(JSON.parse(payload));
        } catch {
          /* non-JSON frame */
        }
      });
    });
    await gotoDashboard(page);
    const card = await spawnFreshGitSession(page);
    sessionId = (await card.getAttribute("data-session-id")) ?? undefined;
    expect(sessionId).toBeTruthy();

    // Stay on the SPA: a full page load would drop the browser's subscription to the session,
    // and the live /reload feedback is only sent to subscribers.
    await card.click();
    await page.getByTestId("settings-btn").click();
    await page.getByTestId("nav-add-ons").click();
    await page.getByTestId("addons-tab-discover").click();
    await page.getByTestId("package-browser").waitFor({ state: "visible", timeout: 30_000 });
    const [first, second] = await firstInstallable(page, 2);
    await page.getByTestId(`rec-install-${first}`).click();
    await page.getByTestId(`rec-install-${second}`).click();
    await expect(rowState(page, first)).toHaveAttribute("data-state", "done", { timeout: 180_000 });
    await expect(rowState(page, second)).toHaveAttribute("data-state", "done", { timeout: 180_000 });

    // The run ends with a question; nothing reloads until it is answered.
    await expect(page.getByTestId("addons-queue-strip")).toContainText("2 done · Reload all sessions?", { timeout: 30_000 });
    await page.waitForTimeout(5_000);
    expect(seen).toEqual([]);

    await page.getByTestId("addons-queue-strip-reload").click();
    await expect.poll(() => seen.length, { timeout: 90_000, message: "Reload reloads the session" }).toBeGreaterThanOrEqual(1);
    await page.waitForTimeout(5_000); // settle: a second reload would land here
    expect(seen.map((f) => f.status)).toEqual(["completed"]);
  });
  // ── addons-queue-strip-and-result-banners ─────────────────────────────────────────────
  // NOT RUN until the docker harness is up (docker/test-up.sh). Test-plan ids in the titles.
  const idle = { id: "run-e2e", phase: "running", endId: null, total: 2, finished: 0, succeeded: 0, succeededActions: [], failed: [], failedCount: 0 };

  /** A synthetic `package_queue_state` frame carrying an open run (the strip renders from state alone). */
  const runFrame = (current: { label: string; action: string } | null, over: Record<string, unknown> = {}) => ({
    type: "package_queue_state",
    running: null,
    queued: [],
    run: { ...idle, current, ...over },
    reloadOffer: null,
  });

  test("F6: Save Bar, strip and a docked line stack below the page with no overlap (1440 × 900)", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const inject = await installFrameInjector(page);
    await gotoDashboard(page);
    // A plugin toast needs a live session (ToastSlot reads the session's decorators).
    const card = await spawnFreshGitSession(page);
    const sessionId = (await card.getAttribute("data-session-id")) ?? "";
    expect(sessionId).not.toBe("");
    // An unsaved change on another page; the draft (and its Save Bar) survives rail navigation.
    // Stay on the SPA (no page.goto): the frame injector feeds the socket of the first page load.
    await page.getByTestId("settings-btn").click();
    await page.getByTestId("nav-appearance").click();
    await page.getByRole("textbox", { name: "App name", exact: true }).fill("e2e dirty draft");
    await page.getByTestId("nav-add-ons").click();
    await expect(page.getByTestId("settings-save-bar")).toBeVisible({ timeout: 15_000 });

    inject.send(runFrame({ label: "pi-flows", action: "install" }));
    // A sticky plugin toast decorator (the source plugin-shell-toast F14 proves docks).
    inject.send({
      type: "ext_ui_decorator",
      sessionId,
      descriptor: { kind: "toast", namespace: "e2e", id: "f6-docked", payload: { level: "info", message: "E2E docked line", durationMs: 0 } },
    });
    const strip = page.getByTestId("addons-queue-strip");
    const line = page.getByTestId("notification-line").first();
    await expect(strip).toBeVisible({ timeout: 15_000 });
    await expect(line).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("notification-stack")).toHaveCount(0); // nothing floats while Settings is open

    const box = async (loc: ReturnType<Page["getByTestId"]>) => {
      const b = await loc.boundingBox();
      if (!b) throw new Error("element has no box");
      return b;
    };
    const pane = await box(page.locator("[data-testid='settings-content'] .settings-scroll").first());
    const bar = await box(page.getByTestId("settings-save-bar"));
    const stripBox = await box(strip);
    const lineBox = await box(line);
    // Page pane → Save Bar → strip → docked line, each starting where the previous one ends.
    expect(pane.y + pane.height).toBeLessThanOrEqual(bar.y + 0.5);
    expect(bar.y + bar.height).toBeLessThanOrEqual(stripBox.y + 0.5);
    expect(stripBox.y + stripBox.height).toBeLessThanOrEqual(lineBox.y + 0.5);
    expect(stripBox.height).toBeCloseTo(28, 0);
    expect(lineBox.height).toBeCloseTo(28, 0);

    // No banner covers the close/back button or the header actions.
    const guarded = [page.getByTitle("Back"), page.getByRole("button", { name: /check for updates/i })];
    for (const g of guarded) {
      if ((await g.count()) === 0) continue;
      const gb = await box(g.first());
      for (const b of [stripBox, lineBox]) {
        const overlaps = gb.x < b.x + b.width && gb.x + gb.width > b.x && gb.y < b.y + b.height && gb.y + gb.height > b.y;
        expect(overlaps).toBe(false);
      }
    }
  });

  test("F12: × on the run banner closes the question in both browsers; nothing reloads", async ({ page, browser }) => {
    test.setTimeout(300_000);
    const ctxB = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const pageB = await ctxB.newPage();
    // Only this test's log lines count: earlier tests on the shared harness may have answered Reload.
    const logFrom = inContainer('cat "$HOME/.pi/dashboard/server.log" 2>/dev/null || true').length;
    try {
      await gotoDashboard(pageB);
      await openBrowse(page);
      const [id] = await firstInstallable(page, 1);
      await page.getByTestId(`rec-install-${id}`).click();
      await expect(rowState(page, id)).toHaveAttribute("data-state", "done", { timeout: 180_000 });
      // Outside Settings the question is a banner (strip only on Add-ons).
      await gotoDashboard(page);
      const banner = (p: Page) => p.getByTestId("notification-item").filter({ hasText: "Reload all sessions?" });
      await expect(banner(page)).toBeVisible({ timeout: 30_000 });
      await expect(banner(pageB)).toBeVisible({ timeout: 30_000 });

      await banner(page).getByRole("button", { name: "Dismiss" }).click();
      await expect(banner(page)).toHaveCount(0, { timeout: 2_000 });
      await expect(banner(pageB)).toHaveCount(0, { timeout: 2_000 });
      const log = inContainer('cat "$HOME/.pi/dashboard/server.log" 2>/dev/null || true').slice(logFrom);
      expect(log).toMatch(/run closed .*reload=false/);
      expect(log).not.toMatch(/run closed .*reload=true/);
    } finally {
      await ctxB.close();
    }
  });

  test("F13: the strip reads the run on Installed and Browse, and is absent on other Settings pages", async ({ page }) => {
    test.setTimeout(240_000);
    await openBrowse(page);
    const [first, second] = await firstInstallable(page, 2);
    await page.getByTestId(`rec-install-${first}`).click();
    await page.getByTestId(`rec-install-${second}`).click();

    const strip = page.getByTestId("addons-queue-strip");
    await page.getByTestId("addons-tab-installed").click();
    await expect(strip).toContainText(/Installing .+ · 1 of 2 · 1 queued/, { timeout: 15_000 });
    await page.getByTestId("addons-tab-discover").click();
    await expect(strip).toContainText(/Installing .+ · 1 of 2 · 1 queued/);

    await page.goto("/settings/chat");
    await page.getByTestId("settings-content").waitFor({ state: "visible", timeout: 15_000 });
    await expect(page.getByTestId("addons-queue-strip")).toHaveCount(0);
    // Leave the shared harness clean: let the run finish and drop the held reload.
    await page.goto("/settings/add-ons?tab=discover");
    await expect(page.getByTestId("addons-queue-strip")).toContainText("Reload all sessions?", { timeout: 180_000 });
    await page.getByRole("button", { name: "Don't reload" }).click();
    await expect(page.getByTestId("addons-queue-strip")).toHaveCount(0, { timeout: 5_000 });
  });

  test.describe("phone 375 × 760 wraps", () => {
    test.use({ viewport: { width: 375, height: 760 } });

    for (const tab of ["installed", "discover", "updates"]) {
      test(`E17: ${tab} — title, tab labels and rows do not break per letter`, async ({ page }) => {
        await gotoDashboard(page);
        await page.goto(`/settings/add-ons?tab=${tab}`);
        await page.getByTestId("addons-tabs").waitFor({ state: "visible", timeout: 30_000 });

        const m = await page.evaluate(() => {
          const lines = (el: Element) => {
            const r = document.createRange();
            r.selectNodeContents(el);
            // Inline children (a count badge) start a rect at a slightly different top; count lines by
            // rects that start below the previous line's bottom.
            const rects = [...r.getClientRects()].filter((x) => x.width > 0).sort((a, b) => a.top - b.top);
            let count = 0;
            let bottom = -Infinity;
            for (const x of rects) if (x.top >= bottom - 1) {
              count++;
              bottom = x.bottom;
            } else bottom = Math.max(bottom, x.bottom);
            return count;
          };
          const bar = document.querySelector('[data-testid="addons-tabs"]') as HTMLElement;
          const title = document.querySelector('[data-testid="settings-page-header"] h2') as HTMLElement;
          const tooNarrow: string[] = [];
          const content = document.querySelector('[data-testid="settings-content"]') as HTMLElement;
          for (const el of content.querySelectorAll("*")) {
            const own = [...el.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent?.trim() ?? "").join("");
            const box = (el as HTMLElement).getBoundingClientRect();
            // Visible text only (E17): screen-reader-only spans are 1 px by design.
            const hidden = getComputedStyle(el).clip === "rect(0px, 0px, 0px, 0px)" || el.classList.contains("sr-only");
            if (!hidden && own.length > 1 && box.width > 0 && box.height > 0 && box.width < 24) tooNarrow.push(`${el.tagName}:${own}`);
          }
          return {
            titleLines: lines(title),
            tabLines: [...bar.querySelectorAll('[role="tab"]')].map((t) => lines(t)),
            scrolls: bar.scrollWidth > bar.clientWidth,
            // The tab set is data-driven ("Needs attention" shows only with problems), so compare with the room the tabs need.
            needs: (() => {
              const tabs = [...bar.querySelectorAll('[role="tab"]')];
              const gap = Number.parseFloat(getComputedStyle(bar).columnGap) || 0;
              return tabs.reduce((w, t) => w + t.getBoundingClientRect().width, 0) + gap * (tabs.length - 1) > bar.clientWidth;
            })(),
            css: { overflowX: getComputedStyle(bar).overflowX, flexWrap: getComputedStyle(bar).flexWrap },
            tooNarrow,
          };
        });
        expect(m.titleLines).toBe(1);
        expect(m.tabLines.every((n) => n === 1)).toBe(true);
        // Tabs that do not fit at 375 px scroll sideways instead of wrapping.
        expect(m.css).toEqual({ overflowX: "auto", flexWrap: "nowrap" });
        expect(m.scrolls).toBe(m.needs);
        expect(m.tooNarrow).toEqual([]);
      });
    }
  });

  test.describe("search pin surface (dark)", () => {
    test.use({ colorScheme: "dark" });

    /** The pin's background vs the nearest opaque ancestor behind it. */
    const pinMatchesHost = (page: Page) =>
      page.getByTestId("search-bar").evaluate((pin) => {
        const bg = getComputedStyle(pin).backgroundColor;
        let n = pin.parentElement;
        while (n && /rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(n).backgroundColor)) n = n.parentElement;
        return { pin: bg, host: n ? getComputedStyle(n).backgroundColor : "" };
      });
    const scrollPane = (page: Page) =>
      page.getByTestId("search-bar").evaluate((pin) => {
        for (let n = pin.parentElement; n; n = n.parentElement) if (n.scrollHeight > n.clientHeight + 50) n.scrollTop = n.scrollHeight;
      });

    test("E18a: desktop Settings window", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await openBrowse(page);
      await scrollPane(page);
      const { pin, host } = await pinMatchesHost(page);
      expect(pin).toBe(host);
    });

    test("E18b: 375 px phone page", async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 760 });
      await openBrowse(page);
      await scrollPane(page);
      const { pin, host } = await pinMatchesHost(page);
      expect(pin).toBe(host);
    });

    test("E18c: Folder settings window", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoDashboard(page);
      await ensureFixtureGitGroup(page);
      await page.goto(`/folder/${Buffer.from(FIXTURE_GIT).toString("base64url")}/settings/add-ons`);
      await page.getByTestId("folder-addons-tab-discover").click();
      await page.getByTestId("search-bar").waitFor({ state: "visible", timeout: 30_000 });
      await scrollPane(page);
      const { pin, host } = await pinMatchesHost(page);
      expect(pin).toBe(host);
    });
  });
});

// See change: addons-package-details-dialog (test-plan #F10, #F11): a Browse row opens the package details form.
test.describe("Add-ons Browse → package details form", () => {
  async function openBrowse(page: Page): Promise<void> {
    await gotoDashboard(page);
    await page.goto("/settings/add-ons?tab=discover");
    await page.getByTestId("package-browser").waitFor({ state: "visible", timeout: 30_000 });
  }

  test("F10: clicking a row's description opens the form; links open out; Escape returns focus to the title", async ({ page }) => {
    const id = "@blackbelt-technology/pi-dashboard-openspec-pipeline";
    await openBrowse(page);
    await page.getByTestId("package-search-input").fill("openspec-pipeline");
    const row = page.getByTestId(`rec-row-${id}`);
    await row.waitFor({ state: "visible", timeout: 30_000 });
    test.skip((await row.getAttribute("data-state")) !== "idle", "precondition: pi-dashboard-openspec-pipeline is not installed in the harness");

    // The title's stretched overlay covers the description, so a real pointer click there lands on the
    // title button (Playwright's locator.click would refuse: "intercepts pointer events").
    const desc = row.getByRole("group").locator("div.truncate").first();
    await desc.scrollIntoViewIfNeeded();
    const box = await desc.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
    const dialog = page.getByTestId("package-details-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("heading", { name: "pi-dashboard-openspec-pipeline" })).toBeVisible();
    await expect(dialog.locator("[data-testid^='details-skill-']").first()).toBeVisible({ timeout: 30_000 });
    for (const kind of ["npm", "repository", "issues"]) {
      const link = dialog.getByTestId(`details-link-${kind}`);
      await expect(link).toBeVisible({ timeout: 30_000 });
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", /noopener/);
    }

    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(row.getByTestId("item-row-open")).toBeFocused();
  });

  test("F11: on a phone the footer stays in reach while the form scrolls; links and copy buttons are 44 px", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 760 });
    await openBrowse(page);
    const row = page.locator("[data-testid^='rec-row-']").first();
    await row.waitFor({ state: "visible", timeout: 30_000 });
    await row.getByTestId("item-row-open").click();
    const dialog = page.getByTestId("package-details-dialog");
    await expect(dialog).toBeVisible();
    const footer = dialog.getByTestId("install-action");
    await expect(footer).toBeVisible();

    const scrollTo = (where: "top" | "bottom") =>
      dialog.getByTestId("details-actions").evaluate((el, w) => {
        let n = el.parentElement;
        while (n && n.scrollHeight <= n.clientHeight) n = n.parentElement;
        if (n) n.scrollTop = w === "bottom" ? n.scrollHeight : 0;
      }, where);
    for (const where of ["bottom", "top"] as const) {
      await scrollTo(where);
      const box = await footer.boundingBox();
      expect(box, `footer at ${where}`).not.toBeNull();
      expect(box!.y).toBeGreaterThanOrEqual(0);
      expect(box!.y + box!.height).toBeLessThanOrEqual(760);
    }

    const targets = dialog.locator("[data-testid^='details-link-'], [data-testid^='details-copy-']");
    expect(await targets.count()).toBeGreaterThan(0);
    for (const box of await targets.evaluateAll((els) => els.map((e) => e.getBoundingClientRect().toJSON()))) {
      expect(box.width).toBeGreaterThanOrEqual(44);
      expect(box.height).toBeGreaterThanOrEqual(44);
    }
  });
});
