import type { BusClient } from "@blackbelt-technology/pi-dashboard-bus-client";
import type { Locator, Page, Route } from "@playwright/test";
import { connectBus, expect, shutdownSession } from "../fixtures.js";
import { BASE_URL } from "../lifecycle.js";
import { inContainer } from "./folder-collapse.js";
import { expandFolder, FIXTURE_GIT, gotoDashboard, pinDirectory } from "./index.js";

/**
 * Shared L3 helpers for the Knowledge base page, the resolve confirm and the worktree-card stale button.
 * Fixtures: `docker/fixtures/kb-sample` (writable at /fixtures/kb-sample, origin=project, one "." source),
 * `/fixtures/kb-parent` (+ `worktrees/kb-wt`, no config of its own) and the sample-git worktree session card.
 * Every wire shape is the real server body (`/api/kb/stats`, `/api/kb/stale-summary`, `/api/kb/resolve-stale`).
 *
 * See change: redesign-kb-folder-page-and-stale-resolver. NOT RUN until the docker harness is up.
 */
export const KB_FIXTURE = "/fixtures/kb-sample";
export const KB_PARENT = "/fixtures/kb-parent";
export const KB_WORKTREE = "/fixtures/kb-parent/worktrees/kb-wt";

export const encodeCwd = (cwd: string): string => Buffer.from(cwd, "utf8").toString("base64url");
/** The folder's Knowledge base page in Folder settings. */
export const kbPageUrl = (cwd: string): string => `/folder/${encodeCwd(cwd)}/settings/addon/kb`;
/** The retired overlay route (kept one release as a replace-redirect). */
export const oldKbUrl = (cwd: string): string => `/folder/${encodeCwd(cwd)}/kb`;

/** Resolved stale-summary / stats bodies used across the specs. */
const STATS = { files: 412, chunks: 19397, indexed: true, staleCount: 37, indexing: false, jobStatus: "idle", sourceCount: 2 };
export const SUMMARY = {
  stale: 37,
  withDiff: 36,
  noBaseline: 1,
  agentsFiles: 14,
  fastModel: "anthropic/claude-haiku-5-5",
  subagentsInstalled: true as boolean | null,
  subagentLimit: 8,
  running: null as { sessionId?: string } | null,
};

export const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** First-launch modal dismissed and an add-folder affordance visible. */
export async function prepareShell(page: Page): Promise<void> {
  await gotoDashboard(page);
  const skip = page.getByRole("button", { name: /^skip$/i });
  if (await skip.isVisible().catch(() => false)) await skip.click();
  await expect(
    page.getByTestId("onboarding-step-2-cta").or(page.getByTestId("dashboard-add-folder-btn")).first(),
  ).toBeVisible({ timeout: 30_000 });
}

/** Pins `cwd` unless it is already in the sidebar. */
export async function ensurePinned(page: Page, cwd: string): Promise<void> {
  const menu = page.getByTestId(`folder-actions-menu-${cwd}`);
  // The pinned list arrives over the shell websocket; give it a beat (a proxied socket is slower) before pinning.
  const present = await menu.first().waitFor({ state: "attached", timeout: 5_000 }).then(() => true, () => false);
  if (!present) await pinDirectory(page, cwd);
}

/** Opens the folder's Knowledge base page (the shell is prepared and the folder pinned first). */
export async function openKbPage(page: Page, cwd = KB_FIXTURE): Promise<void> {
  await prepareShell(page);
  await ensurePinned(page, cwd);
  await page.goto(kbPageUrl(cwd));
  await expect(page.getByTestId("kb-settings-page")).toBeVisible({ timeout: 20_000 });
}

/** Answers `GET /api/kb/stats` with the real body shape; `over` may be a function of the request count. */
export async function stubStats(page: Page, over: Record<string, unknown> | (() => Record<string, unknown>)): Promise<void> {
  await page.route(
    (url) => url.pathname === "/api/kb/stats",
    (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      return json(route, { ...STATS, ...(typeof over === "function" ? over() : over) });
    },
  );
}

/** Answers `GET /api/kb/stale-summary`; `status` other than 200 sends `body` as the error. */
export async function stubSummary(
  page: Page,
  summary: Partial<typeof SUMMARY> | (() => Partial<typeof SUMMARY> | Promise<Partial<typeof SUMMARY>>),
  status = 200,
): Promise<void> {
  await page.route(
    (url) => url.pathname === "/api/kb/stale-summary",
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      // A function returning a never-settling promise keeps the summary pending ("Counting…").
      const body = await (typeof summary === "function" ? summary() : summary);
      return json(route, status === 200 ? { ...SUMMARY, ...body } : body, status);
    },
  );
}

/** Counts (and optionally answers) `POST /api/kb/resolve-stale`. Returns the live request list. */
export async function stubResolvePost(
  page: Page,
  answer: { status: number; body: unknown } = { status: 200, body: { status: "started", reservation: "r1", name: "KB: resolve 36 stale rows" } },
): Promise<string[]> {
  const seen: string[] = [];
  await page.route(
    (url) => url.pathname === "/api/kb/resolve-stale",
    (route) => {
      if (route.request().method() !== "POST") return route.fallback();
      seen.push(route.request().url());
      return json(route, answer.body, answer.status);
    },
  );
  return seen;
}

/** Opens the confirm from the Knowledge base page's Stale rows item. */
export async function openResolveConfirm(page: Page): Promise<Locator> {
  await page.getByTestId("kb-resolve-open").click();
  const dialog = page.getByTestId("kb-resolve-dialog");
  await expect(dialog).toBeVisible({ timeout: 15_000 });
  return dialog;
}

// ---------------------------------------------------------------------------
// Worktree session card (a real git worktree + a real spawned session, as
// fix-slot-pill-legend-overflow.spec.ts). `/api/kb/stats` is stubbed for every cwd by the callers.
// ---------------------------------------------------------------------------

interface SessionRow {
  id: string;
  cwd: string;
  gitWorktree?: { mainPath: string; name: string };
}

async function apiGet<T>(path: string): Promise<T> {
  return (await (await fetch(`${BASE_URL}${path}`)).json()) as T;
}

async function apiPost<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${BASE_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await res.json()) as T;
}

export interface WorktreeCard {
  worktreePath: string;
  sessionId: string;
  /** Set when setup failed; call `requireSetup()` first in every test. */
  setupError: string;
}

/** Creates a worktree of the sample-git fixture and spawns a session in it. Call from `beforeAll` (a session spawned inside a test body is reaped before the next test). */
export async function createWorktreeCard(branch: string): Promise<WorktreeCard> {
  const out: WorktreeCard = { worktreePath: "", sessionId: "", setupError: "" };
  try {
    const wts = await apiGet<{ data?: { worktrees?: Array<{ isMain?: boolean; branch?: string | null }> } }>(
      `/api/git/worktrees?cwd=${encodeURIComponent(FIXTURE_GIT)}`,
    );
    const base = (wts.data?.worktrees ?? []).find((w) => w.isMain)?.branch;
    if (!base) throw new Error(`no base branch: ${JSON.stringify(wts)}`);
    const created = await apiPost<{ success?: boolean; data?: { path?: string } }>("/api/git/worktree", {
      cwd: FIXTURE_GIT,
      base,
      newBranch: branch,
    });
    out.worktreePath = created.data?.path ?? "";
    if (!created.success || !out.worktreePath) throw new Error(`worktree create: ${JSON.stringify(created)}`);
    const spawned = await apiPost<{ success?: boolean; error?: string }>("/api/session/spawn", { cwd: out.worktreePath });
    if (spawned.success === false) throw new Error(`session spawn: ${JSON.stringify(spawned)}`);
    const deadline = Date.now() + 150_000;
    while (!out.sessionId && Date.now() < deadline) {
      const rows = (await apiGet<{ data?: SessionRow[] }>("/api/sessions")).data ?? [];
      out.sessionId = rows.find((s) => s.cwd === out.worktreePath && s.gitWorktree?.mainPath === FIXTURE_GIT)?.id ?? "";
      if (!out.sessionId) await new Promise((r) => setTimeout(r, 2_000));
    }
    if (!out.sessionId) throw new Error("worktree session never reported gitWorktree.mainPath");
  } catch (err) {
    out.setupError = String(err);
  }
  return out;
}

/** Setup failure is a FAILURE with the recorded cause — never a silent skip or a timeout. */
export function requireSetup(card: WorktreeCard): void {
  if (card.setupError) throw new Error(`worktree session setup failed: ${card.setupError}`);
}

export async function destroyWorktreeCard(card: WorktreeCard, branch: string): Promise<void> {
  let client: BusClient | undefined;
  try {
    client = await connectBus();
    if (card.sessionId) await shutdownSession(client, card.sessionId);
  } catch {
    /* best effort */
  } finally {
    client?.close();
  }
  try {
    inContainer(
      [
        card.worktreePath ? `git -C ${FIXTURE_GIT} worktree remove --force '${card.worktreePath}' 2>/dev/null || rm -rf '${card.worktreePath}'` : "true",
        `git -C ${FIXTURE_GIT} branch -D '${branch}' 2>/dev/null || true`,
        `git -C ${FIXTURE_GIT} worktree prune || true`,
      ].join("; "),
    );
  } catch {
    /* best effort */
  }
}

/** The dashboard with the worktree session's card laid out under the main folder; resolves to the card locator. */
export async function showCard(page: Page, card: WorktreeCard, state?: string): Promise<Locator> {
  await gotoDashboard(page);
  const home = page.getByTestId(`folder-home-row-${FIXTURE_GIT}`).first();
  // The pinned list arrives over the shell websocket: give it a beat before pinning (else "Already added").
  const homeShown = await home.waitFor({ state: "visible", timeout: 5_000 }).then(() => true, () => false);
  if (!homeShown) await pinDirectory(page, FIXTURE_GIT);
  await home.waitFor({ state: "visible", timeout: 30_000 });
  const el = page.locator(`[data-session-id="${card.sessionId}"]`);
  if ((await page.getByTestId(`folder-body-${FIXTURE_GIT}`).count()) === 0) await expandFolder(page, FIXTURE_GIT);
  await expect(el).toHaveCount(1, { timeout: 30_000 });
  const section = el.locator(state ? `[data-testid="folder-kb-section"][data-state="${state}"]` : '[data-testid="folder-kb-section"]');
  await section.waitFor({ state: "visible", timeout: 20_000 });
  return el;
}
