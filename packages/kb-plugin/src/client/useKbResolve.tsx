/**
 * `useKbResolve(cwd, stats)` — the stale-resolver control state shared by the worktree card's
 * `kb-stale-resolve` button and the Knowledge base page's Stale rows item.
 *
 * Follows `/api/kb/stats` `resolver` (design D8): while it runs, whatever the stale count, the control is
 * "running"; until `resolver.sessionId` is known it is `starting` (disabled, "Starting…"); after that
 * activating it shows the running session instead of opening the confirm. Otherwise activating it opens
 * {@link ResolveStaleDialog}. The caller renders `dialog` once.
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D3, D4, D7, D8).
 */
import type React from "react";
import { lazy, Suspense, useCallback, useState } from "react";
import { useLocation } from "wouter";
import type { KbStats } from "../shared/kb-plugin-types.js";
import { sessionHref } from "./kb-resolver-tracker.js";

// The confirm is only mounted once opened; keep its ~300 lines out of the eager index chunk.
const ResolveStaleDialog = lazy(() => import("./ResolveStaleDialog.js").then((m) => ({ default: m.ResolveStaleDialog })));

export interface KbResolveControl {
  /** A resolver session runs for the folder (any stale count). */
  running: boolean;
  /** Running, but its session id is not known yet. */
  starting: boolean;
  sessionId: string | undefined;
  /** Open the confirm, or show the running session. No-op while `starting`. */
  activate: () => void;
  /** The confirm (`null` while closed); render it once beside the control. */
  dialog: React.ReactElement | null;
}

export function useKbResolve(cwd: string, stats: KbStats | null): KbResolveControl {
  const [, navigate] = useLocation();
  const [open, setOpen] = useState(false);
  const running = stats?.resolver?.running === true;
  const sessionId = stats?.resolver?.sessionId;
  const starting = running && !sessionId;

  const activate = useCallback(() => {
    if (running) {
      if (sessionId) navigate(sessionHref(sessionId));
      return;
    }
    setOpen(true);
  }, [running, sessionId, navigate]);
  const close = useCallback(() => setOpen(false), []);

  return {
    running,
    starting,
    sessionId,
    activate,
    dialog: open ? (
      <Suspense fallback={null}>
        <ResolveStaleDialog cwd={cwd} onClose={close} staleHint={stats?.staleCount} />
      </Suspense>
    ) : null,
  };
}
