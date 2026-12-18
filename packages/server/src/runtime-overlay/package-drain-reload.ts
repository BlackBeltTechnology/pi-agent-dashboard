/**
 * Package drain reload: the `reloadSessions(skip)` the `PackageManagerWrapper`
 * calls ONCE when its queue drains after successful package jobs.
 *
 * Per target session (minus `skip`), in parallel (`Promise.allSettled`, so one
 * slow respawn never delays the rest), through `dispatchReload` (trigger
 * `package`), which owns the shared busy rule and the per-session queue:
 *   - `respawn`/`forwarded` = reloaded;
 *   - `deferred`/`merged` = deferred: the queue emits the ONE `deferred`
 *     notice and reloads once idle (or drops with one terminal `error` after
 *     10 min / on session end);
 *   - `error` = failed.
 * `onSettled` carries `package_reload_settled` for a deferred session's
 * terminal (landing or drop) and a forwarded reload's deadline failure.
 *
 * See change: rework-addons-browse-tab (D4, tasks 3.2-3.3); fix-reload-during-run.
 */
import type { DispatchReloadOptions, ReloadOutcome } from "../rpc-keeper/dispatch-reload.js";

export type DeferredOutcome = "reloaded" | "failed";

export interface PackageDrainReloadDeps {
  /** Every reloadable session id (connected ∪ registry). */
  targets(): string[];
  dispatch(sessionId: string, opts: DispatchReloadOptions): Promise<ReloadOutcome>;
  onSettled(sessionId: string, outcome: DeferredOutcome): void;
}

export interface DrainSummary {
  reloaded: number;
  deferred: number;
  failed: number;
}

export function createPackageDrainReload(deps: PackageDrainReloadDeps): (skip: ReadonlySet<string>) => Promise<DrainSummary> {
  return async (skip) => {
    const summary: DrainSummary = { reloaded: 0, deferred: 0, failed: 0 };
    const targets = deps.targets().filter((sid) => !skip.has(sid));
    await Promise.allSettled(
      targets.map(async (sid) => {
        // Set once the dispatch resolves; an immediate respawn's terminal
        // arrives before that and needs no settled event.
        let resolved: ReloadOutcome | undefined;
        const onTerminal = (s: string, ok: boolean) => {
          if (resolved === "deferred" || resolved === "merged") deps.onSettled(s, ok ? "reloaded" : "failed");
          else if (resolved === "forwarded" && !ok) deps.onSettled(s, "failed");
        };
        try {
          resolved = await deps.dispatch(sid, { trigger: "package", onTerminal });
          if (resolved === "respawn" || resolved === "forwarded") summary.reloaded++;
          else if (resolved === "deferred" || resolved === "merged") summary.deferred++;
          else summary.failed++;
        } catch (err) {
          console.warn(`[package-queue] drain reload failed session=${sid}: ${String(err)}`);
          summary.failed++;
        }
      }),
    );
    return summary;
  };
}
