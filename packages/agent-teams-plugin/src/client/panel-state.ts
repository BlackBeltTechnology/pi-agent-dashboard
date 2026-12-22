/**
 * UI state of the docked team surfaces (eager: the badge and the `content-view`
 * predicate need it before any lazy chunk loads; no React component, no `@mdi`).
 *
 * - collapse of the docked panel: per session, in `localStorage`, shared by the panel,
 *   the composer chip and the badge;
 * - the open member drill-down: module state like the blackhole detail view, one at a
 *   time, opened only by an explicit click.
 * See change: agent-teams-docked-panel.
 */
import { bumpSlotClaimsVersion, useUiPrimitiveOrNull } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
const subscribe = (cb: () => void): (() => void) => {
  listeners.add(cb);
  return () => void listeners.delete(cb);
};
const notify = (): void => {
  for (const cb of [...listeners]) cb();
};

// ── viewport ────────────────────────────────────────────────────────────────

const alwaysNarrow = (): boolean => true;

/** The host's phone predicate. Without the primitive every surface takes the route fallback, which always works. */
export function useNarrow(): boolean {
  const useIsMobile = useUiPrimitiveOrNull("ui:use-is-mobile") ?? alwaysNarrow;
  return useIsMobile();
}

// ── panel collapse ──────────────────────────────────────────────────────────

const collapseKey = (sessionId: string): string => `agent-teams:panel-collapsed:${sessionId}`;
/** Answers for this page when storage is unavailable or full. */
const memory = new Map<string, boolean>();

export function isPanelCollapsed(sessionId: string): boolean {
  const held = memory.get(sessionId);
  if (held !== undefined) return held;
  try {
    return globalThis.localStorage?.getItem(collapseKey(sessionId)) === "1";
  } catch {
    return false;
  }
}

export function setPanelCollapsed(sessionId: string, collapsed: boolean): void {
  memory.set(sessionId, collapsed);
  try {
    if (collapsed) globalThis.localStorage?.setItem(collapseKey(sessionId), "1");
    else globalThis.localStorage?.removeItem(collapseKey(sessionId));
  } catch {
    // Storage blocked or full: the in-memory value still holds for this page.
  }
  notify();
}

export function usePanelCollapsed(sessionId: string): boolean {
  return useSyncExternalStore(
    subscribe,
    () => isPanelCollapsed(sessionId),
    () => false,
  );
}

/** DOM id the chip's and the collapse button's `aria-controls` point at. */
export const panelId = (sessionId: string): string => `team-panel-${sessionId}`;

// ── member drill-down ───────────────────────────────────────────────────────

let openView: { sessionId: string; member: string } | undefined;

/** Show `member` read-only in the content area of `sessionId`. */
export function openMemberView(sessionId: string, member: string): void {
  openView = { sessionId, member };
  bumpSlotClaimsVersion();
  notify();
}

export function closeMemberView(): void {
  openView = undefined;
  bumpSlotClaimsVersion();
  notify();
}

const memberOf = (sessionId: string): string | undefined => (openView?.sessionId === sessionId ? openView.member : undefined);

/** Name of the member open in `sessionId`, if any. */
export function useOpenMember(sessionId: string): string | undefined {
  return useSyncExternalStore(
    subscribe,
    () => memberOf(sessionId),
    () => undefined,
  );
}

/** `content-view` claim predicate: false until the user opened a member of this session. */
export function isMemberViewOpen(session: unknown): boolean {
  const id = (session as { id?: unknown } | null | undefined)?.id;
  return typeof id === "string" && memberOf(id) !== undefined;
}

/** Test only. */
export function __resetPanelStateForTests(): void {
  memory.clear();
  openView = undefined;
}
