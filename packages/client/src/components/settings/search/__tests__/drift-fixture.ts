/**
 * DOM glue for the rendered settings-index drift guard: a fetch stub for every endpoint the built-in
 * Settings pages request, the bounded block-expand helper and the field-row collector feeding
 * `checkIndexDrift`. Stubs copied from `settings/__tests__/settings-page-composition.test.tsx`.
 * See change: settings-search-coverage (design D1, D6).
 */
import { vi } from "vitest";
import type { PageRows, RenderedRow } from "./index-drift-check.js";

/** Config with the gated rows turned on where cheap (auto shutdown, tunnel, replay > 0). */
export const DRIFT_CONFIG = {
  port: 8000,
  piPort: 9999,
  autoStart: true,
  autoShutdown: true,
  shutdownIdleSeconds: 300,
  spawnStrategy: "headless",
  tunnel: { enabled: true, watchdog: { enabled: true, intervalMs: 30000, failureThreshold: 3, probeTimeoutMs: 5000 } },
  devBuildOnReload: false,
  dashboardName: "",
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304, maxReplayEvents: 500 },
  modelProxy: { enabled: true },
};

type Json = Record<string, unknown> | unknown[] | null;
const ok = (body: Json) => Promise.resolve({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: () => Promise.resolve(body), text: () => Promise.resolve(JSON.stringify(body)) });
const fail = (status: number) => Promise.resolve({ ok: false, status, headers: new Headers(), json: () => Promise.resolve(null), text: () => Promise.resolve("") });

/** Endpoint → JSON body. A path not listed answers 404 (the pages degrade, the "≥ 1 row" rule catches a broken page). */
export const DRIFT_ENDPOINTS: Record<string, Json> = {
  "/api/config": { success: true, data: DRIFT_CONFIG },
  "/api/plugins": { success: true, plugins: [] },
  "/api/pi-settings": { success: true, settings: { collapseChangelog: true }, raw: '{"collapseChangelog":true}', etag: "etag-1", themes: ["dark", "light"], legacyCredentials: [] },
  "/api/pi-retry": { success: true, data: { enabled: true, maxRetries: 3, baseDelayMs: 2000, maxAgentDelayMs: 60000, provider: { maxRetries: 0, maxRetryDelayMs: 60000 } } },
  "/api/access/pi-trust": { success: true, data: { available: true, config: {}, agentDir: "/home/u/.pi/agent", piEntries: [], effective: [], ignored: [], entries: [] } },
  "/api/access/grants": { success: true, data: { pathGrants: [], worktreeTrust: [], projectTrust: [], trustedNetworks: [], bypassHosts: [], corsOrigins: [], pinnedDirectories: [] } },
  "/api/known-servers": { success: true, data: [], canManage: true },
  "/api/health": {
    compatibility: { minimum: "0.78.0", recommended: "0.80.0", maximum: null, current: "0.80.0" },
    piRuntime: { spawnVersion: "0.84.1", moduleVersion: "0.84.1", consumerDiverged: false, consumerMessage: null },
  },
};

/** Paths the pages requested that the fixture does not stub (diagnostics when a page renders empty). */
export const DRIFT_MISSES = new Set<string>();

/**
 * `fetch` stub for the drift fixture. `fail500` makes every URL starting with one of its prefixes answer
 * 500 (fault injection, test-plan #X1).
 */
export function driftFetch(fail500: string[] = []) {
  return vi.fn().mockImplementation((url: string, options?: { method?: string }) => {
    const path = String(url).split("?")[0];
    if (fail500.some((p) => path.startsWith(p))) return fail(500);
    if (options?.method && options.method !== "GET") return ok({ success: true });
    if (path in DRIFT_ENDPOINTS) return ok(DRIFT_ENDPOINTS[path]);
    DRIFT_MISSES.add(path);
    return fail(404);
  });
}

/** The two collapsed-block selectors `jumpToField` opens (never HelpTips, pickers or menus). */
const COLLAPSED = '[data-testid="settings-advanced"] > button[aria-expanded="false"], button[aria-expanded="false"][data-reveals]';
export const EXPAND_CAP = 50;

/**
 * Click every collapsed block / folded card open, re-querying after each click (opening one may reveal
 * another). `flush` lets React commit between clicks. Returns an error when the cap is hit.
 */
export async function expandAll(root: ParentNode, flush: () => Promise<void>, cap = EXPAND_CAP): Promise<string | undefined> {
  for (let clicks = 0; clicks < cap; clicks++) {
    const next = root.querySelector<HTMLButtonElement>(COLLAPSED);
    if (!next) return undefined;
    next.click();
    await flush();
  }
  return root.querySelector(COLLAPSED) ? `expanding blocks did not converge after ${cap} clicks` : undefined;
}

/** Accessible name of a `role="radio"`: aria-label, else its text without the described-by summary. */
function radioName(el: Element): string {
  const aria = el.getAttribute("aria-label");
  if (aria) return aria.trim();
  const clone = el.cloneNode(true) as Element;
  const described = el.getAttribute("aria-describedby");
  if (described) for (const id of described.split(/\s+/)) clone.querySelector(`[id="${id}"]`)?.remove();
  return (clone.textContent ?? "").trim();
}

function collectRow(el: Element): RenderedRow {
  const options = [
    ...[...el.querySelectorAll("option")].map((o) => (o.textContent ?? "").trim()),
    ...[...el.querySelectorAll('[role="radio"]')].map(radioName),
  ].filter(Boolean);
  const block = el.closest('[data-testid="settings-advanced"]')?.getAttribute("data-block-title") ?? undefined;
  return {
    id: el.getAttribute("data-testid") ?? undefined,
    label: (el.getAttribute("aria-label") ?? "").trim(),
    options,
    block,
  };
}

/** Field rows + every test id on the page. */
export function collectPage(root: ParentNode, page: string, expandError?: string): PageRows {
  const rows = [...root.querySelectorAll("[data-field-row]")].map(collectRow);
  const testIds = new Set([...root.querySelectorAll("[data-testid]")].map((e) => e.getAttribute("data-testid") as string));
  return { page, rows, testIds, expandError };
}
