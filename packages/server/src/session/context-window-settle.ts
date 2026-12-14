/**
 * Upgrade lower-tier context windows once the model registry has settled.
 *
 * At boot the registry builds lazily and its discovery is slow, so sessions are
 * first resolved from the name heuristic (or an untagged legacy value). When the
 * registry settles (and after every refresh), one pass re-decides every in-memory
 * session that is not at bridge rank, persisting and broadcasting only changes.
 * One deferred background `getModelRegistry()` after boot makes the registry settle
 * even before the first UI open; a failure there is logged, never fatal.
 *
 * See change: authoritative-context-window (design D4).
 */
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { getModelRegistry, onRegistrySettled } from "../model-proxy/registry-singleton.js";
import { getSettledModelWindows } from "../model-proxy/settled-model-windows.js";
import { decideContextWindow, resolveFallback } from "./context-window.js";
import type { SessionManager } from "./memory-session-manager.js";

export interface SettlePassDeps {
  sessionManager: Pick<SessionManager, "listAll" | "update">;
  broadcastSessionUpdated: (sessionId: string, updates: Partial<DashboardSession>) => void;
  /** Test seams; default to the registry singleton. */
  subscribe?: (cb: () => void) => () => void;
  buildRegistry?: () => Promise<unknown>;
  hasSettled?: () => boolean;
  /** Runs the background build after boot; may return a cancel. Default: a short unref'd timer. */
  defer?: (fn: () => void) => (() => void) | undefined;
}

/**
 * Delay before the background registry build: long enough that boot (and a short-lived server,
 * e.g. in tests) is not slowed by it, short enough that sessions are upgraded well before a user
 * looks. A stop cancels it.
 */
const DEFERRED_BUILD_DELAY_MS = 2000;

/** Walk in-memory non-bridge sessions and apply `decideContextWindow`; returns the ids changed. */
function runContextWindowSettlePass(
  deps: Pick<SettlePassDeps, "sessionManager" | "broadcastSessionUpdated">,
): string[] {
  const changed: string[] = [];
  for (const session of deps.sessionManager.listAll()) {
    if (session.contextWindowSource === "bridge" || !session.model) continue;
    const candidate = resolveFallback(session.model);
    if (!candidate) continue;
    // A heuristic never replaces an existing value; it only fills an empty slot.
    if (candidate.contextWindowSource === "heuristic" && session.contextWindow !== undefined) continue;
    const next = decideContextWindow(session, candidate, session.model);
    if (!next) continue;
    deps.sessionManager.update(session.id, next);
    deps.broadcastSessionUpdated(session.id, next);
    changed.push(session.id);
  }
  return changed;
}

/**
 * Subscribe the settle pass, run it once when the registry already settled, and trigger the
 * deferred background registry build. Returns a stop (unsubscribe + cancel the pending build).
 * Never throws.
 */
export function startContextWindowSettlePass(deps: SettlePassDeps): () => void {
  const subscribe = deps.subscribe ?? onRegistrySettled;
  const buildRegistry = deps.buildRegistry ?? getModelRegistry;
  const hasSettled = deps.hasSettled ?? (() => getSettledModelWindows() !== null);
  const defer =
    deps.defer ??
    ((fn: () => void) => {
      const timer = setTimeout(fn, DEFERRED_BUILD_DELAY_MS);
      timer.unref?.();
      return () => clearTimeout(timer);
    });

  const pass = () => {
    try {
      runContextWindowSettlePass(deps);
    } catch (err) {
      console.warn("[context-window] settle pass failed:", err);
    }
  };
  const unsubscribe = subscribe(pass);
  if (hasSettled()) pass();
  const cancelBuild = defer(() => {
    void Promise.resolve()
      .then(buildRegistry)
      .catch((err: unknown) => {
        console.error("[context-window] deferred registry build failed:", err);
      });
  });
  return () => {
    cancelBuild?.();
    unsubscribe();
  };
}
