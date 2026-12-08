/**
 * Module-level tracker for a just-started stale-row resolver session.
 *
 * `POST /api/kb/resolve-stale` answers before the session registers, so its id is not known yet. This tracker
 * (NOT a component: it must outlive the dialog, the page and any navigation) polls `/api/kb/stats` every
 * second for at most 30 s until `resolver.sessionId` appears, then raises a host toast `Started "<name>"` with
 * an Open action. With no id after 30 s the toast has no action and says the session will appear in the
 * folder's sessions. Sessions are never matched by name.
 *
 * See change: redesign-kb-folder-page-and-stale-resolver (design D7).
 */
import type { ShellToast } from "@blackbelt-technology/dashboard-plugin-runtime";
import { fetchKbStats } from "./kb-api.js";
import { getKbStatsStore } from "./kb-stats-store.js";

export const TRACK_POLL_MS = 1000;
export const TRACK_MAX_MS = 30_000;

export interface ResolverTrackerOptions {
  cwd: string;
  /** Session name returned by the start route. */
  name: string;
  /** `useShellToast()` of the starter (the host sink is stable, so it stays valid after unmount). */
  toast: ShellToast;
  /** Router navigate of the starter. */
  navigate: (to: string) => void;
  /** Pre-translated strings (a module cannot call `useT`). */
  texts: { started: string; startedLater: string; open: string };
}

/** One live tracker per folder: a newer start replaces the older one. */
const active = new Map<string, () => void>();

export function sessionHref(sessionId: string): string {
  return `/session/${encodeURIComponent(sessionId)}`;
}

export function trackResolverStart(o: ResolverTrackerOptions): void {
  active.get(o.cwd)?.();
  const startedAt = Date.now();
  let inFlight = false;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stop = (): void => {
    if (timer) clearInterval(timer);
    timer = null;
    if (active.get(o.cwd) === stop) active.delete(o.cwd);
  };
  active.set(o.cwd, stop);

  const tick = (): void => {
    if (!timer) return;
    if (Date.now() - startedAt >= TRACK_MAX_MS) {
      stop();
      o.toast({ text: o.texts.startedLater, variant: "info" });
      return;
    }
    if (inFlight) return;
    inFlight = true;
    fetchKbStats(o.cwd)
      .then((s) => {
        const id = s.resolver?.sessionId;
        if (!timer || !id) return;
        stop();
        getKbStatsStore(o.cwd).refetch(); // the card/page learn the id now, not at the next 5 s poll
        o.toast({
          text: o.texts.started,
          variant: "success",
          noAutoDismiss: true,
          action: { label: o.texts.open, onClick: () => o.navigate(sessionHref(id)) },
        });
      })
      .catch(() => {}) // transient: the next tick retries until the 30 s window closes
      .finally(() => {
        inFlight = false;
      });
  };

  timer = setInterval(tick, TRACK_POLL_MS);
  tick();
}

/** Test-only: drop every running tracker. */
export function resetResolverTrackers(): void {
  for (const stop of [...active.values()]) stop();
  active.clear();
}
