// @ts-check
// Server-side view of Vite's optimized-dependency `504`s on `/deps/…?v=` requests, plus the guarded forced restart.
// Vite emits three different 504s (statusMessage): "Outdated Optimize Dep" (the request carries an old `?v=`, EXPECTED for any
// open tab after a legitimate re-optimize), "Optimize Deps Processing Error" (a real bundling failure) and "Outdated Request"
// (server closed). Only an outdated-dep 504 whose `?v=` EQUALS the optimizer's CURRENT hash, on the same dep path twice ≥ 2 s
// apart, is a real cache inconsistency a reload did not fix: that (and only that) calls `restart(true)`, rate-limited.
// No client claim ever reaches this module. See change: harden-mock-site-lifecycle (design D5, D6).

export const OUTDATED_MSG = "Outdated Optimize Dep";
export const PROCESSING_MSG = "Optimize Deps Processing Error";
export const CLOSED_MSG = "Outdated Request";
/** How long a stale-hash 504 keeps `recentOutdated` true. */
const RECENT_MS = 30_000;
/** Two same-path current-hash 504s at least this far apart = a reload did not fix it. */
const REPEAT_GAP_MS = 2_000;
const RESTART_MIN_GAP_MS = 60_000;
const RESTART_MAX_PER_PROCESS = 3;
/** `mockSite()` is re-invoked by the generated config on every Vite restart, so the limiter lives on `globalThis`. */
const LIMITER_KEY = Symbol.for("mock-site.restart-limiter");

/** @returns {{ restarts: number[] }} */
export function restartLimiter() {
  const g = /** @type {any} */ (globalThis);
  return (g[LIMITER_KEY] ??= { restarts: [] });
}

/** @param {number} now @returns {{ ok: true } | { ok: false, reason: string }} */
function limiterCheck(now) {
  const r = restartLimiter().restarts;
  if (r.length >= RESTART_MAX_PER_PROCESS) return { ok: false, reason: `rate limit: ${RESTART_MAX_PER_PROCESS} forced re-optimizes already done in this process` };
  const last = r[r.length - 1];
  if (last !== undefined && now - last < RESTART_MIN_GAP_MS) return { ok: false, reason: `rate limit: one forced re-optimize per ${RESTART_MIN_GAP_MS / 1000} s` };
  return { ok: true };
}

/** The dep path (no query) and the `?v=` hash of a `/deps/` request URL, or null. @param {string} url */
export function parseDepRequest(url) {
  const q = url.indexOf("?");
  const pathPart = q < 0 ? url : url.slice(0, q);
  if (!/\/deps\/[^/]+$/.test(pathPart)) return null;
  const v = /[?&]v=([0-9a-f]+)(?:&|$)/i.exec(q < 0 ? "" : url.slice(q)); // the whole value: `?v=abc123-old` is not hash `abc123`
  return v ? { path: pathPart, v: v[1] } : null;
}

/**
 * @param {{ now?: () => number, currentHash?: (depPath: string) => string | undefined, restart?: () => unknown, cacheDir?: string }} deps
 */
export function createOptimizerWatch(deps = {}) {
  const now = deps.now ?? Date.now;
  let outdated = 0, processing = 0, closed = 0;
  let lastOutdatedAt = 0, restarts = 0;
  /** Unresolved bad 504s per dep path: a later 200 heals only ITS dependency. @type {Map<string, "processing" | "outdated-request">} */
  const bad = new Map();
  /** @type {string | null} */ let lastBadKind = null;
  /** @type {string | null} */ let limitReason = null;
  /** @type {string | null} */ let unreachableReason = null;
  /** @type {Map<string, number>} dep path -> first current-hash 504 time */
  const firstSeen = new Map();

  /**
   * A current-hash outdated 504 on `depPath`: the first one is remembered, the second ≥ 2 s later is a real cache inconsistency.
   * @param {string} depPath @param {number} t
   */
  function onCurrentHashOutdated(depPath, t) {
    const first = firstSeen.get(depPath);
    if (first === undefined) { firstSeen.set(depPath, t); return; }
    if (t - first < REPEAT_GAP_MS) return;
    firstSeen.delete(depPath);
    if (deps.currentHash?.(depPath) === undefined) {
      // The optimizer's current hash is not reachable on this Vite: no runtime restart, the site is only `degraded` (D6, T3).
      unreachableReason = `optimized dependency ${depPath.split("/").pop()} keeps answering 504; delete ${deps.cacheDir ?? "the optimizer cache"} and restart the site`;
      return;
    }
    const gate = limiterCheck(t);
    if (!gate.ok) { limitReason = gate.reason; return; }
    restartLimiter().restarts.push(t);
    restarts++;
    try { Promise.resolve(deps.restart?.()).catch(() => {}); } catch { /* restart failed: the next 504 reports it */ }
  }

  /** A real bundling error or a request answered after the server closed: counted, never a restart reason. @param {string} message @param {string} path */
  function noteBad(message, path) {
    if (message === PROCESSING_MSG) processing++; else closed++;
    lastBadKind = message === PROCESSING_MSG ? "processing" : "outdated-request";
    bad.set(path, lastBadKind);
  }

  /** @param {string} url @param {number} status @param {string} statusMessage */
  function observe(url, status, statusMessage) {
    const dep = parseDepRequest(url);
    if (!dep) return;
    const t = now();
    // A successful answer ends the episode for THIS dependency: the pending "same path twice" detection and its unresolved failure.
    if (status === 200 || status === 304) { bad.delete(dep.path); firstSeen.delete(dep.path); return; }
    if (status !== 504) return;
    if (statusMessage === PROCESSING_MSG || statusMessage === CLOSED_MSG) { noteBad(statusMessage, dep.path); return; }
    if (statusMessage !== OUTDATED_MSG) return;
    outdated++;
    lastOutdatedAt = t;
    const current = deps.currentHash?.(dep.path);
    if (current !== undefined && dep.v !== current) return; // a stale tab: expected after a re-optimize, never a restart reason
    onCurrentHashOutdated(dep.path, t);
  }

  /** The reason the optimizer makes the site `degraded`, most specific first. @param {boolean} badNow */
  function degradedReason(badNow) {
    if (limitReason) return `${limitReason}; delete ${deps.cacheDir ?? "the optimizer cache"} and restart the site`;
    if (badNow && [...bad.values()].includes("processing")) return "optimizer: a dependency failed to bundle (Optimize Deps Processing Error); see the site log";
    if (badNow) return "optimizer: request answered after the server closed (Outdated Request); reload the page";
    return unreachableReason;
  }

  function snapshot() {
    const t = now();
    const badNow = bad.size > 0;
    /** @type {string | null} */
    const degraded = degradedReason(badNow);
    return {
      outdated, processing, outdatedRequest: closed, restarts,
      recentOutdated: lastOutdatedAt > 0 && t - lastOutdatedAt <= RECENT_MS,
      lastKind: lastBadKind,
      degraded,
    };
  }
  return { observe, snapshot };
}
