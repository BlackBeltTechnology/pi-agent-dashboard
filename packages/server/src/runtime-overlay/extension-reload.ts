/**
 * D8 convergent bridge reload. On every bridge (re-)register the server
 * compares the bridge's reported extension identity (realpath'd dir +
 * version) with the ACTIVE runtime's extension (`PI_DASHBOARD_EXTENSION_DIR`,
 * set by Electron at spawn). A mismatch schedules ONE `/reload` for that
 * session per active runtime id, so a failed re-point cannot loop. A mismatch
 * that persists after the reload is recorded (`extension_mismatch`) for the
 * Doctor row.
 *
 * Timing: the reload is never sent at register time — it waits `settleMs`
 * (replay restores the real streaming status) and then until the session is
 * idle (`isBusy`), retrying a refused/failed dispatch, bounded by `maxWaitMs`.
 * Only a dispatch that lands consumes the one reload. A later register
 * (converged or not) supersedes a pending attempt.
 *
 * The "reloaded once" record is keyed by the session's transcript file when
 * known: pi may re-register after `/reload` under a NEW session id (same
 * file), and an id-keyed record let that loop forever.
 *
 * See change: electron-runtime-overlay-updates.
 */
import fs from "node:fs";
import type { BridgeExtensionIdentity } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { createDeferredReloader } from "./deferred-reloader.js";

export interface ActiveExtension {
  runtimeId: string;
  dir: string;
  version?: string;
}

interface ExtensionMismatch {
  sessionId: string;
  runtimeId: string;
  expected: string;
  reported: string | null;
  at: number;
}

type RegisterOutcome = "skipped" | "match" | "scheduled" | "mismatch";

export interface ExtensionReloadGuard {
  /** `sessionFile` links a post-reload re-register under a new id to its predecessor. */
  onRegister(sessionId: string, identity: BridgeExtensionIdentity | undefined, sessionFile?: string): RegisterOutcome;
  /** Persisting mismatches (after the one reload). */
  mismatches(): ExtensionMismatch[];
}

function safeRealpath(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

const EXTENSION_PACKAGE = "@blackbelt-technology/pi-dashboard-extension";

/**
 * The active runtime's extension from the Electron spawn env, validated:
 * Electron owner token (`PI_DASHBOARD_ELECTRON_INSTANCE`) set, `PI_DASHBOARD_EXTENSION_DIR` is a real dir whose
 * package.json names the dashboard extension. Anything else → null (fail
 * closed: no override, no convergence), so a stale / inherited env var can
 * never be written into settings.json.
 */
export function activeExtensionFromEnv(env: NodeJS.ProcessEnv = process.env): ActiveExtension | null {
  const dir = env.PI_DASHBOARD_EXTENSION_DIR;
  const runtimeId = env.PI_DASHBOARD_RUNTIME_ID;
  if (!env.PI_DASHBOARD_ELECTRON_INSTANCE || !dir || !runtimeId) return null;
  try {
    const real = fs.realpathSync(dir);
    const pkg = JSON.parse(fs.readFileSync(`${real}/package.json`, "utf8")) as { name?: unknown; version?: unknown };
    if (pkg.name !== EXTENSION_PACKAGE) return null;
    return { runtimeId, dir: real, ...(typeof pkg.version === "string" ? { version: pkg.version } : {}) };
  } catch {
    return null;
  }
}

export function createExtensionReloadGuard(opts: {
  active: () => ActiveExtension | null;
  /** Dispatch `/reload`; a `"refused"`/`"error"` outcome (or a throw) is retried. */
  reload: (sessionId: string) => void | Promise<unknown>;
  /** Mid-turn / compacting → wait. */
  isBusy?: (sessionId: string) => boolean;
  onMismatch?: (sessionId: string, detail: string) => void;
  realpath?: (p: string) => string;
  settleMs?: number;
  retryMs?: number;
  maxWaitMs?: number;
}): ExtensionReloadGuard {
  const realpath = opts.realpath ?? safeRealpath;
  const settleMs = opts.settleMs ?? 6_000;
  const retryMs = opts.retryMs ?? 2_000;
  const maxWaitMs = opts.maxWaitMs ?? 10 * 60_000;
  /** lineage key (sessionFile ?? sessionId) → runtime id whose one reload has landed. */
  const reloadedFor = new Map<string, string>();
  const mismatched = new Map<string, ExtensionMismatch>();
  const reloader = createDeferredReloader({
    reload: opts.reload,
    isBusy: (sid) => opts.isBusy?.(sid) ?? false,
    retryMs,
    maxWaitMs,
  });

  const cancel = (sessionId: string) => reloader.cancel(sessionId);

  const schedule = (sessionId: string, key: string, runtimeId: string, delay: number) =>
    reloader.schedule(sessionId, {
      delayMs: delay,
      shouldRun: () => opts.active()?.runtimeId === runtimeId, // superseded runtime
      onReloaded: () => reloadedFor.set(key, runtimeId),
    });

  return {
    onRegister(sessionId, identity, sessionFile) {
      const active = opts.active();
      if (!active) return "skipped";
      const key = sessionFile || sessionId;
      const expected = realpath(active.dir);
      const reported = identity?.dir ? realpath(identity.dir) : null;
      const versionDiffers = !!active.version && !!identity?.version && identity.version !== active.version;
      if (reported === expected && !versionDiffers) {
        cancel(sessionId);
        mismatched.delete(key);
        return "match";
      }
      if (reloadedFor.get(key) === active.runtimeId) {
        cancel(sessionId);
        mismatched.set(key, { sessionId, runtimeId: active.runtimeId, expected, reported, at: Date.now() });
        opts.onMismatch?.(
          sessionId,
          `extension_mismatch runtime=${active.runtimeId} expected=${expected}@${active.version ?? "?"} reported=${reported ?? "(none)"}@${identity?.version ?? "?"}`,
        );
        return "mismatch";
      }
      schedule(sessionId, key, active.runtimeId, settleMs);
      return "scheduled";
    },
    mismatches: () => [...mismatched.values()],
  };
}
