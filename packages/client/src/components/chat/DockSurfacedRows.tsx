/**
 * Surfaced rows of a collapsed composer dock (`composer-dock-surfacing`): one row per active surface
 * of the bound session, newest first, at most 2 plus "+N more" (reveals the rest in place).
 *
 * - In flow inside the dock, above the summary bar; the container is the collapsed dock's scrollport
 *   (`overflow-y-auto`, `min-h-0`), so on a short pane the rows scroll and may shrink to nothing
 *   while the bar (the row-table bound) stays.
 * - A host surface (`host:<lane>`) renders with its lane's own header content (the same `DockLane`
 *   object, so state such as the Preview probe status is shared); a plugin surface renders its
 *   plain-text title / detail, MDI icon and one action.
 * - Close: "Dismiss <title>" (store `dismiss`); Escape inside a row closes it and focuses the bar.
 *   Clicking the row body does nothing. Rows never take focus.
 * - A time-limited row shows the remaining whole seconds (outside the live region) and counts only
 *   while rendered, unhovered and unfocused; auto-hide off → no limit (`remainingMs` null).
 *
 * See change: move-canvas-server-chip-to-dock-lane (D1, D3, D7, D9).
 */
import { mdiBellOutline, mdiClose } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useCallback, useEffect, useState } from "react";
import { t } from "../../lib/i18n/i18n.js";
import { type DockSurface, type DockSurfaceStore, SURFACE_VISIBLE_CAP } from "../../lib/util/dock-surfaces.js";
import type { DockLane } from "./composer-dock-model.js";

const TICK_MS = 1_000;
const LANE_ICON = "flex h-4 w-4 flex-none items-center justify-center text-[var(--text-secondary)] [&>svg]:h-4 [&>svg]:w-4";

function SurfacedRow({
  surface,
  lane,
  store,
  sessionId,
  barRef,
}: {
  surface: DockSurface;
  lane: DockLane | undefined;
  store: DockSurfaceStore;
  sessionId: string;
  barRef: { current: HTMLButtonElement | null };
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const { id, remainingMs } = surface;
  const timed = remainingMs !== null;
  const consume = useCallback(() => store.consume(sessionId, id, TICK_MS), [store, sessionId, id]);
  useEffect(() => {
    if (!timed || hovered || focused) return;
    const timer = setInterval(consume, TICK_MS);
    return () => clearInterval(timer);
  }, [timed, hovered, focused, consume]);

  const title = surface.title ?? lane?.label ?? "";
  const close = () => store.dismiss(sessionId, id);
  let icon: ReactNode;
  let titleNode: ReactNode;
  let meta: ReactNode;
  let actions: ReactNode;
  if (lane) {
    icon = lane.icon;
    titleNode = lane.title;
    meta = lane.meta;
    actions = lane.actions;
  } else {
    icon = <Icon path={surface.icon ?? mdiBellOutline} size={0.7} />;
    titleNode = title;
    meta = surface.detail;
    actions = surface.action && (
      <button
        type="button"
        data-testid="composer-dock-surface-action"
        onClick={surface.action.onActivate}
        className="focus-ring inline-flex min-h-6 items-center rounded px-2 text-xs font-medium text-[var(--accent-blue-text)] hover:bg-[var(--bg-hover)] max-md:min-h-11 max-md:min-w-11"
      >
        {surface.action.label}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label={title}
      title={title}
      data-testid="composer-dock-surface"
      data-surface-source={surface.source}
      data-surface-key={surface.key}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false);
      }}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.stopPropagation();
        close();
        barRef.current?.focus();
      }}
      className="border-t border-[var(--border-subtle)] first:border-t-0"
    >
      <div className="relative flex min-h-10 flex-none items-center gap-1.5 pl-3 pr-2 text-xs max-md:min-h-11">
        <div className="flex min-h-10 min-w-0 flex-1 items-center gap-2 max-md:min-h-11">
          <span aria-hidden="true" className={LANE_ICON}>
            {icon}
          </span>
          <span data-testid="composer-dock-surface-title" className="min-w-0 shrink-[0.5] truncate font-semibold">
            {titleNode}
          </span>
          {meta !== undefined && meta !== null && meta !== "" && (
            <span className="min-w-0 flex-1 truncate tabular-nums text-[var(--text-secondary)]">{meta}</span>
          )}
        </div>
        <div className="relative z-10 flex flex-none items-center gap-1">
          {timed && (
            <span data-testid="composer-dock-surface-remaining" className="tabular-nums text-[var(--text-tertiary)]">
              {t("dock.surface.remaining", { seconds: Math.ceil(remainingMs / 1000) }, "{seconds}s")}
            </span>
          )}
          {actions}
          <button
            type="button"
            data-testid="composer-dock-surface-dismiss"
            aria-label={t("dock.surface.dismiss", { title }, "Dismiss {title}")}
            onClick={close}
            className="focus-ring inline-flex min-h-6 min-w-6 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)] max-md:min-h-11 max-md:min-w-11"
          >
            <Icon path={mdiClose} size={0.6} aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function DockSurfacedRows({
  surfaces,
  lanes,
  store,
  sessionId,
  revealAll,
  onRevealAll,
  barRef,
}: {
  /** Renderable surfaces, newest first. */
  surfaces: readonly DockSurface[];
  lanes: readonly DockLane[];
  store: DockSurfaceStore;
  sessionId: string;
  revealAll: boolean;
  onRevealAll: () => void;
  barRef: { current: HTMLButtonElement | null };
}) {
  const shown = revealAll ? surfaces : surfaces.slice(0, SURFACE_VISIBLE_CAP);
  const more = surfaces.length - shown.length;
  return (
    <div data-testid="composer-dock-surfaces" className="flex min-h-0 shrink flex-col overflow-y-auto rounded-t-xl">
      {shown.map((s) => (
        <SurfacedRow
          key={s.id}
          surface={s}
          lane={s.source.startsWith("host:") ? lanes.find((l) => `host:${l.key}` === s.source) : undefined}
          store={store}
          sessionId={sessionId}
          barRef={barRef}
        />
      ))}
      {more > 0 && (
        <div className="flex-none border-t border-[var(--border-subtle)] px-3 py-1 text-xs text-[var(--text-secondary)]">
          <button
            type="button"
            data-testid="composer-dock-surfaces-more"
            onClick={onRevealAll}
            className="focus-ring min-h-6 rounded px-1 hover:bg-[var(--bg-hover)] max-md:min-h-11 max-md:min-w-11"
          >
            {t("dock.surface.more", { count: more }, "+{count} more")}
          </button>
        </div>
      )}
    </div>
  );
}
