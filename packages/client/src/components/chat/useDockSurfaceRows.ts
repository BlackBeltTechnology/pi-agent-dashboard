/**
 * Surface bookkeeping of `ComposerDock` (eager; the rows themselves are a lazy chunk).
 *
 * - `useRenderableSurfaces`: the bound session's active surfaces, newest first; a host surface
 *   (`host:<lane>`) only while its lane has visible content (it renders with the lane's row); plus
 *   whether rows may render at all (live dock, visible pane, bound session).
 * - `useSurfaceRowState`: the "+N more" reveal (ends when the dock expands or another session binds)
 *   and the live-region text that announces each surface's title once, the first time its row renders
 *   (never again after an expand / collapse, nor on a same-key replacement with the same title).
 *
 * See change: move-canvas-server-chip-to-dock-lane (D1, D8).
 */
import { useEffect, useState } from "react";
import { type DockSurface, type DockSurfaceStore, SURFACE_VISIBLE_CAP, useDockSurfaces } from "../../lib/util/dock-surfaces.js";
import type { DockLane, DockLaneKey } from "./composer-dock-model.js";

export function useRenderableSurfaces({
  sessionId,
  store,
  lanes,
  emptyLanes,
  live,
  paneVisible,
}: {
  sessionId: string;
  store: DockSurfaceStore;
  lanes: readonly DockLane[];
  emptyLanes: ReadonlySet<DockLaneKey>;
  live: boolean;
  paneVisible: boolean;
}): { surfaces: readonly DockSurface[]; eligible: boolean } {
  const all = useDockSurfaces(sessionId, store);
  const surfaces = all.filter((s) => !s.source.startsWith("host:") || lanes.some((l) => `host:${l.key}` === s.source && !emptyLanes.has(l.key)));
  // Rows may render only in a live dock, in a visible chat pane, for a bound session.
  return { surfaces, eligible: live && paneVisible && sessionId !== "" && surfaces.length > 0 };
}

export function useSurfaceRowState({
  sessionId,
  store,
  surfaces,
  collapsed,
  rowsShown,
}: {
  sessionId: string;
  store: DockSurfaceStore;
  surfaces: readonly DockSurface[];
  collapsed: boolean;
  rowsShown: boolean;
}) {
  const [reveal, setReveal] = useState<string | null>(null);
  const revealAll = reveal === sessionId && collapsed;
  // biome-ignore lint/correctness/useExhaustiveDependencies: an expand or a rebind ends the reveal
  useEffect(() => {
    setReveal(null);
  }, [collapsed, sessionId]);

  const [announce, setAnnounce] = useState<{ sessionId: string; text: string } | null>(null);
  const shownIds = rowsShown ? (revealAll ? surfaces : surfaces.slice(0, SURFACE_VISIBLE_CAP)).map((s) => s.id).join("\n") : "";
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the shown surface ids
  useEffect(() => {
    if (!shownIds) return;
    const ids = shownIds.split("\n");
    const fresh = surfaces.filter((s) => !s.announced && ids.includes(s.id));
    if (fresh.length === 0) return;
    for (const s of fresh) store.markAnnounced(sessionId, s.id);
    const text = fresh.map((s) => s.title).filter(Boolean).join(". ");
    if (text) setAnnounce({ sessionId, text });
  }, [shownIds, sessionId, store]);

  return {
    revealAll,
    revealAllNow: () => setReveal(sessionId),
    announceText: announce?.sessionId === sessionId ? announce.text : undefined,
  };
}
