/**
 * Pure code-plane lifecycle for `codegraph-extension` (no pi imports — testable like kb-extension's
 * `reindex.ts`). Owns, per cwd:
 *   - the lazy BACKGROUND cold-start `init` (never awaited by a tool call; one in flight;
 *     failed-init retry-once-after-cooldown policy)
 *   - the debounced, coalesced `sync` triggered by agent source writes
 *   - the bounded freshness reconcile before `explore` is served
 *   - graceful degradation: absent binary / absent index → built-in-tools guidance, never a throw
 *
 * Readiness is judged by `codegraph status` (via the driver), NEVER by `.codegraph/` existing:
 * an interrupted `init` leaves the directory behind (design D5).
 *
 * See change: add-codegraph-code-plane (tasks 3.1–3.7).
 */
import { existsSync } from "node:fs";
import path from "node:path";
import {
  codegraphDir,
  codegraphDirName,
  type Driver,
  type IndexStatus,
  isCorruptionError,
  ownDatabaseSize,
} from "@blackbelt-technology/pi-dashboard-codegraph-driver";

/** Matches kb-extension's `DEFAULT_DEBOUNCE_MS` so there is one number to reason about. */
export const DEFAULT_DEBOUNCE_MS = 800;
/** A failed background init is retried ONCE, after this cooldown. */
export const FAILED_INIT_COOLDOWN_MS = 5 * 60_000;
/** How long `explore` waits for the pre-query reconcile before serving the (slightly stale) index. */
export const DEFAULT_RECONCILE_BUDGET_MS = 3_000;
const MAX_RESULT_CHARS = 60_000;

/** Directories whose writes must never schedule a sync (CodeGraph's own db lives in its data directory, `.codegraph/` by default). */
const EXCLUDED_DIRS = [".git", "node_modules", "dist", "build", "out", "coverage", ".next", ".turbo", ".cache", "__pycache__"];
const MARKDOWN = /\.(md|mdx|markdown)$/i;

/**
 * The sync gate. NOT kb-extension's `isNudgeEligible` (a DOX-nudge predicate that excludes no
 * directories): excluding CodeGraph's data directory (`CODEGRAPH_DIR`, else `.codegraph/`) here is load-bearing — `sync` writes `codegraph.db{,-wal,-shm}`
 * inside the cwd, so without it the hook would retrigger itself in an unbounded loop.
 */
export function isSourceWrite(cwd: string, filePath: string): boolean {
  if (MARKDOWN.test(filePath)) return false; // the docs plane's hook owns markdown
  const rel = path.relative(cwd, path.resolve(cwd, filePath));
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return false; // outside the worktree
  const excluded = new Set([codegraphDirName(), ...EXCLUDED_DIRS]); // read per call: CODEGRAPH_DIR is an env var
  return !rel.split(path.sep).some((seg) => excluded.has(seg));
}

/** `heal` is optional so a driver without it (older fakes) keeps today's behaviour. */
export type LifecycleDriver = Pick<Driver, "resolve" | "status" | "init" | "sync" | "explore" | "writerBusy"> & Partial<Pick<Driver, "heal">>;

export interface LifecycleOptions {
  debounceMs?: number;
  reconcileBudgetMs?: number;
  failedInitCooldownMs?: number;
  now?: () => number;
  /** Cheap hint that an index may exist (sync is pointless without one). Default: `<cwd>/.codegraph/codegraph.db`. */
  hasIndexFiles?: (cwd: string) => boolean;
  /** The folder's OWN `codegraph.db` exists and is non-empty (the heal trigger for a not-initialized status). */
  hasOwnDatabase?: (cwd: string) => boolean;
}

export type ExploreKind = "result" | "unavailable" | "building" | "init-failed" | "error" | "cancelled";

export interface ExploreOutcome {
  kind: ExploreKind;
  text: string;
  details: Record<string, unknown>;
}

export interface CwdState {
  /** A background init is running. */
  initRunning: boolean;
  failures: number;
  lastFailureAt?: number;
  lastError?: string;
}

export interface Lifecycle {
  explore(cwd: string, query: string, signal?: AbortSignal): Promise<ExploreOutcome>;
  /** Call from the `tool_result` write hook. Filters, debounces and coalesces. */
  scheduleSync(cwd: string, filePath: string): void;
  /** Surfaced on the settings surface: a failed init is recorded, never silently swallowed. */
  stateOf(cwd: string): CwdState;
  /** Drop all per-cwd state (cwd removed / session shutdown). Safe on an unknown cwd. */
  evict(cwd: string): void;
  shutdown(): void;
}

interface Entry extends CwdState {
  timer?: ReturnType<typeof setTimeout>;
  syncing: boolean;
  syncAgain: boolean;
  initPromise?: Promise<unknown>;
  /** A heal is running. */
  healRunning: boolean;
  /** The one automatic heal was refused or failed: stop routing this cwd to heal (until evicted). */
  healSpent: boolean;
}

/** Fold a heal outcome into the cwd's state: healed clears failures; a refusal other than a live lock (`no-own-db`, `not-corrupt`, `already-attempted`) spends the one heal. */
function applyHealResult(e: Entry, r: Awaited<ReturnType<NonNullable<LifecycleDriver["heal"]>>>, at: number): void {
  if (r.kind === "ok") {
    if (r.value.healed) {
      e.failures = 0;
      e.lastError = undefined;
    } else if (r.value.skipped !== "live-lock") e.healSpent = true;
    return;
  }
  if (r.kind !== "error" || r.code === "lock-held" || r.code === "busy") return;
  e.healSpent = true;
  e.failures++;
  e.lastFailureAt = at;
  e.lastError = r.reason;
}

const BUILTIN = "Use the built-in tools (rg / read / kb_search) for this question.";

export function createLifecycle(driver: LifecycleDriver, options: LifecycleOptions = {}): Lifecycle {
  const debounceMs = options.debounceMs ?? DEFAULT_DEBOUNCE_MS;
  const budgetMs = options.reconcileBudgetMs ?? DEFAULT_RECONCILE_BUDGET_MS;
  const cooldownMs = options.failedInitCooldownMs ?? FAILED_INIT_COOLDOWN_MS;
  const now = options.now ?? Date.now;
  const hasIndexFiles = options.hasIndexFiles ?? ((cwd: string) => existsSync(path.join(codegraphDir(cwd), "codegraph.db")));
  const hasOwnDatabase = options.hasOwnDatabase ?? ((cwd: string) => ownDatabaseSize(cwd) > 0);
  const entries = new Map<string, Entry>();

  const entryOf = (cwd: string): Entry => {
    const key = path.resolve(cwd);
    let e = entries.get(key);
    if (!e) {
      e = { initRunning: false, failures: 0, syncing: false, syncAgain: false, healRunning: false, healSpent: false };
      entries.set(key, e);
    }
    return e;
  };

  const out = (kind: ExploreKind, text: string, details: Record<string, unknown> = {}): ExploreOutcome => ({ kind, text, details: { kind, ...details } });

  /** Start the background init exactly once per cwd; never awaited by a tool call. */
  const startInit = (cwd: string, e: Entry): void => {
    if (e.initRunning) return;
    e.initRunning = true;
    e.initPromise = driver
      .init(cwd)
      .then((r) => {
        if (r.kind === "ok") {
          e.failures = 0;
          e.lastError = undefined;
        } else if (r.kind === "error" && (r.code === "lock-held" || r.code === "busy")) {
          // Another process (the dashboard's settings surface, another session) holds or is building this
          // index — not our failure, and not a latch: the next explore may start `init` again.
        } else {
          e.failures++;
          e.lastFailureAt = now();
          e.lastError = r.reason;
        }
      })
      .catch((err: unknown) => {
        e.failures++;
        e.lastFailureAt = now();
        e.lastError = err instanceof Error ? err.message : String(err);
      })
      .finally(() => {
        e.initRunning = false;
      });
  };

  /** Start the background heal once per cwd (never awaited by a tool call); any refusal except a live lock spends it. */
  const startHeal = (cwd: string, e: Entry, heal: NonNullable<LifecycleDriver["heal"]>): void => {
    e.healRunning = true;
    void heal(cwd)
      .then((r) => applyHealResult(e, r, now()))
      .catch((err: unknown) => {
        e.healSpent = true;
        e.lastError = err instanceof Error ? err.message : String(err);
      })
      .finally(() => {
        e.healRunning = false;
      });
  };

  /** Route a corrupt index (status failed with a corruption signature, or not-initialized over the folder's own db) to heal. */
  const routeToHeal = (cwd: string): ExploreOutcome | undefined => {
    const heal = driver.heal?.bind(driver);
    const e = entryOf(cwd);
    if (!heal || e.healSpent) return undefined;
    if (!e.healRunning) startHeal(cwd, e, heal);
    return out("building", `The CodeGraph index for this worktree looks corrupt; it is being rebuilt in the background. ${BUILTIN} Retry codegraph_explore shortly.`, { healScheduled: true });
  };

  const runSync = (cwd: string, e: Entry): void => {
    if (e.syncing) {
      e.syncAgain = true; // coalesce: exactly one more run after the current one
      return;
    }
    if (!existsSync(cwd)) {
      evict(cwd); // cwd removed → safe no-op
      return;
    }
    if (!hasIndexFiles(cwd)) return; // nothing to keep fresh yet; the first explore builds it
    e.syncing = true;
    void driver
      .sync(cwd)
      .catch(() => undefined)
      .finally(() => {
        e.syncing = false;
        if (e.syncAgain) {
          e.syncAgain = false;
          runSync(cwd, e);
        }
      });
  };

  const evict = (cwd: string): void => {
    const key = path.resolve(cwd);
    const e = entries.get(key);
    if (e?.timer) clearTimeout(e.timer);
    entries.delete(key);
  };

  const notInstalled = (installHint: string): ExploreOutcome => out("unavailable", `CodeGraph is not installed. ${installHint}. ${BUILTIN}`, { installHint });

  /** The index is not ready: building (ours or another process's), build just scheduled, or failed. */
  const notReady = (cwd: string, e: Entry, rebuildInProgress: boolean): ExploreOutcome => {
    if (e.initRunning || driver.writerBusy(cwd) || rebuildInProgress) {
      return out("building", `The CodeGraph index for this worktree is being built in the background. ${BUILTIN} Retry codegraph_explore shortly.`);
    }
    const retryDue = e.failures === 1 && e.lastFailureAt !== undefined && now() - e.lastFailureAt >= cooldownMs;
    if (e.failures === 0 || retryDue) {
      startInit(cwd, e); // fire and forget — the call returns immediately
      return out("building", `The CodeGraph index for this worktree was not ready; it is now being built in the background (the first build can take minutes). ${BUILTIN} Retry codegraph_explore later.`, { initScheduled: true });
    }
    const when = e.failures === 1 ? "will be retried once after a cooldown" : "will not be retried automatically";
    return out("init-failed", `CodeGraph indexing failed for this worktree (${e.lastError ?? "unknown error"}); it ${when}. ${BUILTIN}`, { failures: e.failures, lastError: e.lastError });
  };

  /** Sync before the query, bounded: past the budget (or on failure) serve the slightly stale index, never error. */
  const reconcile = async (cwd: string): Promise<{ stale: boolean; reconciled: boolean }> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const budget = new Promise<"budget">((r) => {
      timer = setTimeout(() => r("budget"), budgetMs);
      timer.unref?.();
    });
    const raced = await Promise.race([driver.sync(cwd), budget]);
    if (timer) clearTimeout(timer);
    const done = raced !== "budget" && raced.kind === "ok";
    return { stale: !done, reconciled: done };
  };

  /** Status → either an early guidance outcome, or the ready index's status. */
  const gate = (cwd: string, st: Awaited<ReturnType<LifecycleDriver["status"]>>): ExploreOutcome | IndexStatus => {
    if (st.kind === "unavailable") return notInstalled(st.installHint);
    if (st.kind === "error") {
      return (isCorruptionError(st) ? routeToHeal(cwd) : undefined) ?? out("error", `CodeGraph could not report index status (${st.reason}). CodeGraph is installed — this is a failure, not an absence. ${BUILTIN}`, { code: st.code });
    }
    if (st.value.ready) return st.value;
    const healing = !st.value.initialized && !st.value.rebuildInProgress && hasOwnDatabase(cwd) ? routeToHeal(cwd) : undefined;
    return healing ?? notReady(cwd, entryOf(cwd), st.value.rebuildInProgress);
  };

  /** Ready index: bounded reconcile for out-of-band edits (IDE, git checkout) the write hook never sees, then the query. */
  const serve = async (cwd: string, query: string, t0: number, pendingTotal: number): Promise<ExploreOutcome> => {
    const rec = pendingTotal > 0 ? await reconcile(cwd) : { stale: false, reconciled: false };
    const reconcileMs = now() - t0;
    const r = await driver.explore(cwd, query);
    if (r.kind === "unavailable") return notInstalled(r.installHint);
    if (r.kind === "error") {
      return out("error", `CodeGraph query failed (${r.reason}). CodeGraph is installed — this is a failure, not an absence; retry or ${BUILTIN.toLowerCase()}`, { code: r.code });
    }
    const truncated = r.value.length > MAX_RESULT_CHARS;
    let text = truncated ? `${r.value.slice(0, MAX_RESULT_CHARS)}\n… (truncated)` : r.value;
    if (rec.stale) text += "\n\n(note: the index may be slightly stale — the pre-query sync did not finish in time.)";
    return out("result", text, { reconcileMs, ...rec, truncated });
  };

  return {
    scheduleSync(cwd, filePath) {
      if (!isSourceWrite(cwd, filePath)) return;
      const e = entryOf(cwd);
      if (e.timer) clearTimeout(e.timer);
      e.timer = setTimeout(() => {
        e.timer = undefined;
        runSync(cwd, e);
      }, debounceMs);
      e.timer.unref?.();
    },

    stateOf(cwd) {
      const e = entries.get(path.resolve(cwd));
      return e ? { initRunning: e.initRunning, failures: e.failures, lastFailureAt: e.lastFailureAt, lastError: e.lastError } : { initRunning: false, failures: 0 };
    },

    evict,

    shutdown() {
      for (const e of entries.values()) if (e.timer) clearTimeout(e.timer);
      entries.clear();
    },

    async explore(cwd, query, signal) {
      if (signal?.aborted) return out("cancelled", "codegraph_explore was cancelled.");
      const resolved = await driver.resolve();
      if (resolved.kind !== "ok") return notInstalled(resolved.installHint);
      const t0 = now(); // reconcile latency = status probe + (optional) sync — everything added before the query
      const gated = gate(cwd, await driver.status(cwd));
      return "text" in gated ? gated : serve(cwd, query, t0, gated.pendingTotal);
    },
  };
}
