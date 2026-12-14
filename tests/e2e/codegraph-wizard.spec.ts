import { expect, type Page, test } from "./fixtures.js";
import { FIXTURE_GIT, gotoDashboard } from "./helpers/index.js";

/**
 * L3 browser behaviour for the Code graph config wizard, the set-up hint and the busy / owned states
 * (change: codegraph-project-config-wizard, test-plan rows F1–F6; tasks 3.6–3.11). F7 (visual quality at 375 px and
 * 1200 px) is manual-only.
 *
 * Same technique as `codegraph-surfaces.spec.ts`: the harness image is built WITHOUT the opt-in CodeGraph binary, and
 * what these rows prove is the RENDERED wiring (route → store → polling → DOM → network order), not the indexer. So the
 * whole `/api/codegraph/**` surface is served by ONE routed handler over a mutable in-spec host that models the server's
 * contract: `PUT config` writes the file only, `POST init` starts a job, a save that arrives during a running job queues
 * exactly one follow-up `init` (the job registry's rule, L1 `job-registry-followup.test.ts` / X13), and the status wire
 * carries `hasConfig` and `lockHolder` (what the real `buildStatus` derives from `codegraph.json` and `writer.pid`).
 * Everything else is real: the plugin client entry, the slot mounts, the stores, the shell, the router.
 *
 *   F1  unindexed, no codegraph.json   hint → wizard → Monorepo → edit exclude → Save → `PUT config` then `POST init`, then building → fresh
 *   F2  no binary                      folder page → install blocker, no wizard (even with ?setup=1)
 *   F3  indexed, no codegraph.json     hint exists OUTSIDE the pill; the pill still shows the index state
 *   F4  long-lived holder (daemon)     row says another process (pid) owns the index; Retry stays enabled
 *   F5  short-lived lock, 5 s          "busy" converges to the index state, no failure ever shown
 *   F6  sync running                   Save in the wizard → exactly one follow-up init, started after the sync ends
 *
 * The port is never hardcoded: `fixtures.ts` resolves the harness URL (`.pi-test-harness.json` `dashboardPort`).
 */

const CWD = FIXTURE_GIT;

interface Lists {
  exclude: string[];
  include: string[];
  deprioritize: string[];
}
interface Lock {
  pid: number;
  kind: "short-lived" | "long-lived";
  /** Short-lived locks release this long after the first status poll sees them (no value = never). */
  releaseAfterMs?: number;
  since?: number;
}
interface Job {
  kind: "init" | "sync" | "index";
  until: number;
  endedAt?: number;
}

interface Host {
  /** `false` = no binary resolves on any rung. */
  binary: boolean;
  hasConfig: boolean;
  config: Lists;
  indexed: boolean;
  job: Job | null;
  lock: Lock | null;
  /** A config save arrived while a job runs → the next `POST init` queues ONE follow-up. */
  savedDuringJob: boolean;
  followUp: boolean;
  /** Ordered network log of the mutating calls. */
  calls: string[];
  puts: Array<Record<string, unknown>>;
  /** `init` jobs that actually started (the follow-up counts when it starts, not when it is queued). */
  initStarts: number;
  initStartedAt: number[];
  syncEndedAt: number | null;
}

const PRESET = { id: "monorepo", label: "Monorepo", exclude: ["playwright-report/"], include: [], deprioritize: ["scripts/"] };
const BASE_ROWS: Array<[string, number]> = [
  ["packages/", 900],
  ["openspec/changes/", 120],
];
const READY_INDEX = {
  initialized: true,
  ready: true,
  rebuildInProgress: false,
  fileCount: 318,
  nodeCount: 12482,
  lastIndexed: "2026-01-01T00:00:00Z",
  pending: { added: 0, modified: 0, removed: 0 },
  pendingTotal: 0,
  languages: ["TypeScript"],
};
const BUILDING_INDEX = { ...READY_INDEX, ready: false, rebuildInProgress: true, fileCount: 40, nodeCount: 900 };

function newHost(over: Partial<Host> = {}): Host {
  return {
    binary: true,
    hasConfig: false,
    config: { exclude: [], include: [], deprioritize: [] },
    indexed: true,
    job: null,
    lock: null,
    savedDuringJob: false,
    followUp: false,
    calls: [],
    puts: [],
    initStarts: 0,
    initStartedAt: [],
    syncEndedAt: null,
    ...over,
  };
}

const JOB_MS = 2500;

function startJob(host: Host, kind: Job["kind"]): void {
  host.job = { kind, until: Date.now() + JOB_MS };
  if (kind === "init") {
    host.initStarts += 1;
    host.initStartedAt.push(Date.now());
  }
}

/** Advance the model to "now": finish a due job (then start the queued follow-up), release a due short-lived lock. */
function tick(host: Host): void {
  const now = Date.now();
  if (host.job && now >= host.job.until) {
    const done = host.job;
    host.job = null;
    if (done.kind !== "sync") host.indexed = true;
    if (done.kind === "sync") host.syncEndedAt = now;
    if (host.followUp) {
      host.followUp = false;
      startJob(host, "init");
    }
  }
  const lock = host.lock;
  if (lock?.since !== undefined && lock.releaseAfterMs !== undefined && now - lock.since >= lock.releaseAfterMs) host.lock = null;
}

const binaryBody = (host: Host) =>
  host.binary
    ? { available: true, path: "/usr/local/bin/codegraph", rung: "path", version: "codegraph 1.6.7", rejected: [] }
    : { available: false, reason: "no codegraph binary found", installHint: "npm install -g @colbymchenry/codegraph", rejected: [] };

function statusBody(host: Host) {
  const base = { folderMissing: false, indexing: host.job !== null, jobStatus: host.job ? "running" : "idle", ...(host.job ? { jobKind: host.job.kind } : {}), hasConfig: host.hasConfig };
  if (!host.binary) return { ...base, index: null, indexError: "unavailable" };
  if (host.lock && host.lock.since === undefined) host.lock.since = Date.now();
  const lockHolder = host.lock ? { pid: host.lock.pid, kind: host.lock.kind } : undefined;
  const index = host.job?.kind === "init" ? BUILDING_INDEX : host.indexed ? READY_INDEX : null;
  return { ...base, index, ...(lockHolder ? { lockHolder } : {}) };
}

function scanBody(lists: Lists) {
  const off = new Set(lists.exclude.map((e) => e.replace(/\/$/, "")));
  const rows = BASE_ROWS.map(([folder, count]) => ({ folder, count: off.has(folder.replace(/\/$/, "")) ? 0 : count, kind: "top" }));
  return { rows, total: rows.reduce((n, r) => n + r.count, 0), truncated: false, source: "git" };
}

type Reply = { status: number; body: unknown };

/** `PUT config`: writes the file only (never a job); an existing file needs `overwrite`. */
function putConfig(host: Host, body: Partial<Lists> & { overwrite?: boolean }): Reply {
  host.calls.push("PUT config");
  host.puts.push(body);
  if (host.hasConfig && body.overwrite !== true) return { status: 409, body: { error: "exists" } };
  const created = !host.hasConfig;
  host.config = { exclude: body.exclude ?? [], include: body.include ?? [], deprioritize: body.deprioritize ?? [] };
  host.hasConfig = true;
  if (host.job) host.savedDuringJob = true;
  const owner = host.lock?.kind === "long-lived" ? host.lock : null;
  return { status: 200, body: { saved: true, created, rebuildMustWait: owner !== null, ...(owner ? { lockHolder: { pid: owner.pid, kind: owner.kind } } : {}) } };
}

/** `POST init|sync|index`: starts a job, or joins the running one (a save during a job queues ONE follow-up init). */
function postJob(host: Host, kind: Job["kind"]): Reply {
  host.calls.push(`POST ${kind}`);
  const ack = { status: "running", jobId: "codegraph-1", kind };
  if (!host.job) {
    host.savedDuringJob = false;
    startJob(host, kind);
    return { status: 202, body: ack };
  }
  const queued = kind === "init" && host.savedDuringJob;
  if (queued) host.followUp = true;
  host.savedDuringJob = false;
  return { status: 202, body: { ...ack, ...(queued ? { queued: true } : {}) } };
}

/** The fake server's answer for one request (the model is advanced to "now" first). */
function answer(host: Host, method: string, path: string, body: unknown): Reply {
  tick(host);
  switch (`${method} ${path}`) {
    case "GET /api/codegraph/binary":
      return { status: 200, body: binaryBody(host) };
    case "GET /api/codegraph/status":
      return { status: 200, body: statusBody(host) };
    case "GET /api/codegraph/config":
      return { status: 200, body: { exists: host.hasConfig, ...host.config } };
    case "GET /api/codegraph/config/preset":
      return { status: 200, body: PRESET };
    case "POST /api/codegraph/config/scan":
      return { status: 200, body: scanBody(body as Lists) };
    case "PUT /api/codegraph/config":
      return putConfig(host, body as Partial<Lists> & { overwrite?: boolean });
    case "POST /api/codegraph/init":
    case "POST /api/codegraph/sync":
    case "POST /api/codegraph/index":
      return postJob(host, path.split("/").pop() as Job["kind"]);
    default:
      return { status: 404, body: { error: "not-found" } };
  }
}

/** ONE handler for the whole `/api/codegraph/*` surface; mutable `host` = the machine's real state. */
async function routeCodegraph(page: Page, host: Host): Promise<void> {
  await page.route("**/api/codegraph/**", async (route) => {
    const req = route.request();
    const reply = answer(host, req.method(), new URL(req.url()).pathname, req.postData() ? req.postDataJSON() : undefined);
    await route.fulfill({ status: reply.status, contentType: "application/json", body: JSON.stringify(reply.body) });
  });
}

/** The Code Graph row of ONE folder (the sidebar also hosts other seeded folders). */
function rowFor(page: Page, cwd: string) {
  return page.locator(
    `xpath=//*[@data-testid="folder-actions-menu-${cwd}"]/ancestor::div[.//*[@data-testid="folder-codegraph-section"]][1]//*[@data-testid="folder-codegraph-section"]`,
  );
}

async function openDashboard(page: Page): Promise<ReturnType<typeof rowFor>> {
  await gotoDashboard(page);
  const row = rowFor(page, CWD);
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row).not.toHaveAttribute("data-state", "loading", { timeout: 15_000 });
  return row;
}

/** Open the folder page through the pill (a real click → SPA navigation). */
async function openFolderPage(page: Page, row: ReturnType<typeof rowFor>): Promise<void> {
  await row.getByTestId("folder-codegraph-open").click();
  await expect(page).toHaveURL(/\/folder\/.+\/codegraph$/);
  await expect(page.getByTestId("codegraph-folder-page")).toBeVisible({ timeout: 15_000 });
}

test.describe("Code Graph config wizard, set-up hint and busy states", () => {
  test("F1: hint → wizard → Monorepo → edit exclude → Save writes the config THEN starts init; the panel converges to building then fresh", async ({ page }) => {
    const host = newHost({ indexed: false });
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "not-indexed");

    await row.getByTestId("folder-codegraph-setup-hint").click();
    await expect(page).toHaveURL(/\/folder\/.+\/codegraph\?setup=1$/);
    const wizard = page.getByTestId("codegraph-wizard");
    await expect(wizard).toBeVisible({ timeout: 15_000 });

    // The detected preset is the starting point; the counts are labelled approximate.
    const monorepo = wizard.getByRole("radio", { name: "Monorepo" });
    await wizard.locator("label", { hasText: "Monorepo" }).click(); // the visible chip (the native radio is visually hidden)
    await expect(monorepo).toBeChecked();
    await expect(wizard.getByTestId("codegraph-wizard-counts")).toContainText("Files (approx.)");
    await expect(wizard.getByTestId("codegraph-wizard-total")).toHaveText(/^≈ 1,020 files \(approximate/);

    // Editing the exclude list re-scans (debounced): the excluded folder drops to 0 and the total follows.
    await wizard.getByLabel("Exclude", { exact: true }).fill("playwright-report/\nopenspec/changes/");
    await expect(wizard.getByTestId("codegraph-wizard-total")).toHaveText(/^≈ 900 files/);
    await expect(wizard.getByTestId("codegraph-wizard-counts").locator("tbody tr").nth(1)).toContainText("excluded");

    await wizard.getByTestId("codegraph-wizard-save").click();
    await expect.poll(() => host.calls).toEqual(["PUT config", "POST init"]);
    expect(host.puts[0]).toMatchObject({ exclude: ["playwright-report/", "openspec/changes/"], deprioritize: ["scripts/"], overwrite: false });

    // The wizard closes and the panel follows the job it started: indexing, then an index state.
    await expect(page.getByTestId("codegraph-wizard")).toHaveCount(0);
    await expect(page).toHaveURL(/\/folder\/.+\/codegraph$/);
    await expect(page.getByTestId("codegraph-freshness")).toHaveText(/building/i, { timeout: 15_000 });
    await expect(page.getByTestId("codegraph-freshness")).toHaveText(/fresh/i, { timeout: 20_000 });
    expect(host.calls).toEqual(["PUT config", "POST init"]);
  });

  test("F2: with no binary the folder page shows the install blocker and no wizard — also with ?setup=1", async ({ page }) => {
    const host = newHost({ binary: false });
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "not-installed");
    await expect(row.getByTestId("folder-codegraph-setup-hint")).toHaveCount(0);
    await openFolderPage(page, row);
    await expect(page.getByTestId("codegraph-binary-blocker")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("codegraph-wizard")).toHaveCount(0);
    await expect(page.getByTestId("codegraph-setup-open")).toHaveCount(0);

    // A direct link to the wizard (the hint's target) must not conjure it either.
    await gotoDashboard(page, `${page.url()}?setup=1`);
    await expect(page.getByTestId("codegraph-binary-blocker")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("codegraph-wizard")).toHaveCount(0);
    expect(host.calls).toEqual([]);
  });

  test("F3: an indexed folder without codegraph.json keeps its index state in the pill; the hint is a separate control outside it", async ({ page }) => {
    const host = newHost();
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "fresh");

    const pill = row.getByTestId("folder-codegraph-open");
    const hint = row.getByTestId("folder-codegraph-setup-hint");
    await expect(hint).toBeVisible();
    await expect(pill.getByTestId("folder-codegraph-setup-hint")).toHaveCount(0); // not a descendant of the pill
    expect(await hint.evaluate((el) => el.closest('[role="button"]'))).toBeNull(); // and not inside any button root
    await expect(pill.getByTestId("folder-codegraph-symbols")).toHaveText("12,482"); // the pill still shows the index state
    await expect(hint).toHaveAccessibleName(/set up code graph/i);
  });

  test("F4: a live long-lived writer (daemon) owns the index: the row says another process (pid) owns it and Retry stays enabled", async ({ page }) => {
    const host = newHost({ hasConfig: true, lock: { pid: 4321, kind: "long-lived" } });
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "owned");
    await expect(row.getByTestId("folder-codegraph-count")).toContainText("pid 4321");
    await openFolderPage(page, row);

    const notice = page.getByTestId("codegraph-lock-notice");
    await expect(notice).toContainText("pid 4321");
    await expect(notice).toContainText(/owns this index/i);
    await expect(page.getByTestId("codegraph-retry")).toBeEnabled();
    await expect(page.getByTestId("codegraph-error")).toHaveCount(0); // an owner is not a failure
  });

  test("F5: a short-lived lock released after 5 s converges from busy to the index state without ever showing a failure", async ({ page }) => {
    const host = newHost({ hasConfig: true, lock: { pid: 4242, kind: "short-lived", releaseAfterMs: 5_000 } });
    // Record any moment a failure was rendered (a poll-driven transient would be invisible to a final assertion).
    await page.addInitScript(() => {
      const w = window as unknown as { __cgSawFailure?: boolean };
      new MutationObserver(() => {
        if (document.querySelector('[data-testid="codegraph-error"], [data-testid="folder-codegraph-section"][data-state="error"]')) w.__cgSawFailure = true;
      }).observe(document, { childList: true, subtree: true, attributes: true });
    });
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "busy");
    await expect(row.getByTestId("folder-codegraph-count")).toContainText("pid 4242");

    // The 1 s poll follows the lock until it is gone.
    await expect(row).toHaveAttribute("data-state", "fresh", { timeout: 20_000 });
    expect(host.lock).toBeNull();
    expect(await page.evaluate(() => (window as unknown as { __cgSawFailure?: boolean }).__cgSawFailure ?? false)).toBe(false);
    expect(host.calls).toEqual([]); // nothing was retried by the UI on its own
  });

  test("F6: Save in the wizard while a sync runs starts exactly ONE follow-up init, after the sync ends", async ({ page }) => {
    const host = newHost();
    host.job = { kind: "sync", until: Number.POSITIVE_INFINITY }; // held until the test releases it, so timing cannot race the Save
    await routeCodegraph(page, host);
    const row = await openDashboard(page);
    await expect(row).toHaveAttribute("data-state", "indexing");

    await row.getByTestId("folder-codegraph-setup-hint").click();
    const wizard = page.getByTestId("codegraph-wizard");
    await expect(wizard).toBeVisible({ timeout: 15_000 });
    await expect(wizard.getByTestId("codegraph-wizard-counts")).toBeVisible();
    await wizard.getByTestId("codegraph-wizard-save").click();

    // The UI sends one PUT and one POST init while the sync is still running (the running-job guard must not eat it)…
    await expect.poll(() => host.calls).toEqual(["PUT config", "POST init"]);
    expect(host.initStarts).toBe(0);
    expect(host.syncEndedAt).toBeNull();
    host.job.until = Date.now() + 500; // now let the sync finish

    // …and the follow-up init starts only once the sync is over, exactly once, then the panel settles.
    await expect.poll(() => host.initStarts, { timeout: 20_000 }).toBe(1);
    expect(host.syncEndedAt).not.toBeNull();
    expect(host.initStartedAt[0]).toBeGreaterThanOrEqual(host.syncEndedAt ?? Number.POSITIVE_INFINITY);
    await expect(page.getByTestId("codegraph-freshness")).toHaveText(/fresh/i, { timeout: 25_000 });
    expect(host.initStarts).toBe(1);
    expect(host.calls).toEqual(["PUT config", "POST init"]);
  });
});
