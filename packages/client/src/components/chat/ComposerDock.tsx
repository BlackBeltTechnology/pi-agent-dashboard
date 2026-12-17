/**
 * ComposerDock — the surface above the composer card that shows the bound
 * session's live context as collapsible lanes (Processes, Changes, OpenSpec,
 * Queue, Side thread, Context) plus the YOLO footer. A sibling of `CommandInput`, never part
 * of it: the visual join is CSS only (inset by `mx-5`, 8px inside the card's
 * edges so it reads as a drawer sliding out from behind it; bottom edge tucked
 * 12px under the card's rounded top with a negative margin; composer-root drops
 * its top border while the dock is visible — index.css).
 *
 * Owns, and only owns: lane layout, the one-open-lane accordion render, compact
 * mode, the YOLO footer and the single polite live region. Lanes are adapters:
 * Processes is built in (`useProcessesLane`); every other lane is a `DockLane`
 * built by its own hook and handed in through `lanes`. `openLane` is controlled
 * (`useDockAccordion(selectedId)` owns it in App, reset on every bind).
 *
 * - Row layout (≥ 32.5rem column): each lane is a `role="group"`; an expandable
 *   header is one stretched disclosure button (`aria-expanded`/`aria-controls`),
 *   its actions are siblings above it, never nested in it.
 * - Compact layout (< 32.5rem): one sticky chip per lane, every lane included except a
 *   `hideWhenEmpty` lane whose claims render nothing (no chip, no label);
 *   a chip opens a sheet below the chips (actions + body), one lane at a time.
 *   `openLane` survives a flip; focus moves to the lane's chip/toggle only if
 *   it was inside the open lane.
 * - Lanes scroll in `composer-dock-scroll`; the YOLO footer is `flex-none`
 *   outside it, so it never scrolls away and never sits under a live region.
 * - The live region announces count strings only (`DockLane.announce`); clock
 *   text lives in leaves outside it.
 * - Nothing renders for `readOnly` (archived) views, or when no lane and no
 *   YOLO footer has content (the always-mounted claim summary mounts add no DOM).
 * - Surfaced rows (live, collapsed, not peeked, visible pane): `DockSurfacedRows` above the bar, in
 *   flow; no peek arms while they show; the live region announces each surface's title once.
 *   See change: move-canvas-server-chip-to-dock-lane (D1, D8, D9).
 * - Collapse (live docks with a visible lane): a Hide handle on the top edge folds the lane
 *   region (kept mounted, `hidden`) into a one-line summary bar of each lane's `summaryText`.
 *   Resting on the bar (fine hover) peeks the region as an absolute overlay growing upward
 *   (the row never changes height); Pin / a click on the bar expands in flow. The collapsed
 *   bit is per session (`useDockCollapsed`); a peek is transient. The YOLO footer stays in flow.
 *
 * See change: add-composer-dock (design D1–D4, D10, D11, D23).
 * See change: composer-dock-collapse-and-file-open (D1–D5).
 */

import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { mdiChevronDown, mdiServerNetwork } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ComponentProps, Fragment, type ReactNode, Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { YoloStatusStore } from "../../lib/access-grants/yolo-status.js";
import { t } from "../../lib/i18n/i18n.js";
import { CHAT_PANE_ROW_TABLE, COLLAPSED_BAR_PX } from "../../lib/layout/chat-pane-row-class.js";
import { type DockSurfaceStore, dockSurfaces } from "../../lib/util/dock-surfaces.js";
import { useYoloLiveForCwd, YoloDockFooter } from "../access-grant/YoloIndicators.js";
import { type DockLane, type DockLaneKey, type MaybeDockLane, orderLanes } from "./composer-dock-model.js";
import { DockPeekContext } from "./dock-peek-context.js";
import { LazyDockSurfacedRows } from "./lazy-dock-surfaced-rows.js";
import { type ProcessesLaneInput, useProcessesLane } from "./ProcessesLane.js";
import { useDockCollapse } from "./useDockCollapse.js";
import { useDockCompactMode } from "./useDockCompactMode.js";
import { useRenderableSurfaces, useSurfaceRowState } from "./useDockSurfaceRows.js";

export interface ComposerDockProps {
  /** Bound session; `undefined` on the folder home (YOLO footer only). */
  session: DashboardSession | undefined;
  /** Archived read-only view: no composer, so no dock and no YOLO footer. */
  readOnly?: boolean;
  /** Directory the YOLO footer is scoped against (session or folder cwd). */
  cwd: string | undefined;
  /** The one expanded lane (controlled; `useDockAccordion`). */
  openLane: DockLaneKey | null;
  onOpenLaneChange: (next: DockLaneKey | null) => void;
  /** The composer column element measured for compact mode. */
  columnEl?: HTMLElement | null;
  /** Inputs of the built-in Processes lane (everything but the session). */
  processes?: Omit<ProcessesLaneInput, "session">;
  /** Lanes built by their own adapters (Changes, OpenSpec, Queue, Context). `null`/falsy = empty lane. */
  lanes?: readonly MaybeDockLane[];
  /** Test seam for the YOLO store. */
  yoloStore?: YoloStatusStore;
  /**
   * The dock is live for the session the editor pane serves (default `true`). A non-live dock (a
   * frozen transition underlay) renders the stored collapsed state read-only: no Hide, Pin or peek,
   * and it never writes the state.
   */
  live?: boolean;
  /** The chat pane is visible (not hidden by the editor's `full` mode). Default `true`. */
  paneVisible?: boolean;
  /** Test seam for the surface store (default: the app-wide `dockSurfaces`). */
  surfaceStore?: DockSurfaceStore;
}

/**
 * Chrome that sits inside the dock's box but outside its footer: the top border
 * (1px) and the bottom padding tucked under the card (`pb-6`, 24px: 12px of
 * composer-root padding + 12px under the card). The row table's bound is the
 * footer line; the CSS min-height must include this chrome.
 */
const DOCK_CHROME_PX = 25;

const NO_COMMANDS: ProcessesLaneInput["commands"] = [];
const noopKill = () => {};

const LANE_ICON = "flex h-4 w-4 flex-none items-center justify-center text-[var(--text-secondary)] [&>svg]:h-4 [&>svg]:w-4";
const LANE_BODY = "grid max-h-[200px] gap-0.5 overflow-auto pb-2 pr-2";

/** True when `el` holds something a user can see (a claim that renders `null` leaves nothing). */
function hasVisibleContent(el: HTMLElement): boolean {
  return Array.from(el.childNodes).some((node) => {
    if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").trim() !== "";
    if (!(node instanceof HTMLElement)) return false;
    // A host `ToolbarGroup` whose content element is empty hides itself (index.css).
    if (node.hasAttribute("data-group")) return (node.querySelector(":scope > [data-group-content]")?.childNodes.length ?? 0) > 0;
    return node.childNodes.length > 0;
  });
}

/** Row layout: whether the lane's actions region renders nothing visible. Watches DOM changes. */
function useActionsEmpty(enabled: boolean, onChange: (empty: boolean) => void) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [empty, setEmpty] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  useLayoutEffect(() => {
    const el = ref.current;
    const apply = (next: boolean) => {
      setEmpty(next);
      onChangeRef.current(next);
    };
    if (!enabled || !el) {
      apply(false);
      return;
    }
    const evaluate = () => apply(!hasVisibleContent(el));
    evaluate();
    const observer = new MutationObserver(evaluate);
    observer.observe(el, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      onChangeRef.current(false);
    };
  }, [enabled]);
  return { ref, empty };
}

function LaneRow({
  lane,
  open,
  onToggle,
  onEmptyChange,
}: {
  lane: DockLane;
  open: boolean;
  onToggle: () => void;
  /** Reports whether a `hideWhenEmpty` lane currently renders nothing visible. */
  onEmptyChange: (key: DockLaneKey, empty: boolean) => void;
}) {
  const baseId = useId();
  const bodyId = `${baseId}-body`;
  const laneKey = lane.key;
  const actionsEmpty = useActionsEmpty(
    !!lane.hideWhenEmpty,
    useCallback((empty: boolean) => onEmptyChange(laneKey, empty), [onEmptyChange, laneKey]),
  );
  const content = (
    <>
      <span aria-hidden="true" className={LANE_ICON}>
        {lane.icon}
      </span>
      <span className="min-w-0 shrink-[0.5] truncate font-semibold">{lane.title}</span>
      {lane.meta !== undefined && (
        <span className="min-w-0 flex-1 truncate tabular-nums text-[var(--text-secondary)]">{lane.meta}</span>
      )}
    </>
  );
  return (
    <div
      role="group"
      aria-label={lane.label}
      data-testid={lane.testId ?? `composer-dock-lane-${lane.key}`}
      data-dock-lane={lane.key}
      data-open={open}
      hidden={actionsEmpty.empty || undefined}
      // A lane with its own body cap (Side thread) shrinks as a flex column so the
      // body's pinned composer stays visible; its transcript scrolls, not the dock.
      // See change: add-btw-side-thread (design D7).
      className={`border-t border-[var(--border-subtle)] first:border-t-0 ${open && lane.bodyClassName ? "flex min-h-0 flex-col" : ""}`}
    >
      <div className="relative flex min-h-10 flex-none items-center gap-1.5 pl-3 pr-2 text-xs max-md:min-h-11">
        {lane.expandable ? (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={bodyId}
            data-dock-toggle={lane.key}
            onClick={onToggle}
            className="flex min-h-10 min-w-0 flex-1 items-center gap-2 text-left text-xs text-[var(--text-primary)] after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:-outline-offset-2 focus-visible:after:outline-2 focus-visible:after:outline-[var(--focus-ring)] max-md:min-h-11"
          >
            {content}
            <Icon
              path={mdiChevronDown}
              size={0.8}
              aria-hidden="true"
              className={`flex-none text-[var(--text-secondary)] transition-transform motion-reduce:transition-none ${open ? "" : "-rotate-90"}`}
            />
          </button>
        ) : (
          <div className="flex min-h-10 min-w-0 flex-1 items-center gap-2 max-md:min-h-11">{content}</div>
        )}
        {lane.actions !== undefined && (
          <div ref={actionsEmpty.ref} className="relative z-10 flex flex-none items-center gap-1">
            {lane.actions}
          </div>
        )}
      </div>
      {open && lane.expandable && lane.renderBody && (
        <div id={bodyId} className={`${lane.bodyClassName ?? LANE_BODY} pl-9`}>
          {lane.renderBody()}
        </div>
      )}
    </div>
  );
}

/**
 * One lane's compact sheet: header (title, meta, actions) plus body while open. A `hideWhenEmpty`
 * lane keeps its sheet mounted-but-`hidden` while closed so its claims can report whether they render
 * anything: the row layout learns this from the actions region, and the chip must follow the same
 * rule (an empty claim leaves no label, no focusable chip).
 */
function CompactSheet({
  lane,
  open,
  sheetId,
  onEmptyChange,
}: {
  lane: DockLane;
  open: boolean;
  sheetId: string;
  onEmptyChange: (key: DockLaneKey, empty: boolean) => void;
}) {
  const laneKey = lane.key;
  const actionsEmpty = useActionsEmpty(
    !!lane.hideWhenEmpty,
    useCallback((empty: boolean) => onEmptyChange(laneKey, empty), [onEmptyChange, laneKey]),
  );
  return (
    <div
      id={open ? sheetId : undefined}
      role="group"
      aria-label={lane.label}
      data-testid={open ? "composer-dock-sheet" : `composer-dock-sheet-probe-${lane.key}`}
      data-dock-lane={lane.key}
      hidden={!open || actionsEmpty.empty || undefined}
      className="border-t border-[var(--border-subtle)]"
    >
      <div className="flex min-h-10 items-center gap-1.5 pl-3 pr-2 text-xs max-md:min-h-11">
        <span className="min-w-0 shrink-[0.5] truncate font-semibold">{lane.title}</span>
        {lane.meta !== undefined && (
          <span className="min-w-0 flex-1 truncate tabular-nums text-[var(--text-secondary)]">{lane.meta}</span>
        )}
        {lane.actions !== undefined && (
          <div ref={actionsEmpty.ref} className="ml-auto flex flex-none items-center gap-1">
            {lane.actions}
          </div>
        )}
      </div>
      {open && lane.renderBody && <div className={`${lane.compactBodyClassName ?? lane.bodyClassName ?? LANE_BODY} pl-3`}>{lane.renderBody()}</div>}
    </div>
  );
}

function CompactDock({
  lanes,
  openLane,
  onOpenLaneChange,
  emptyLanes,
  onEmptyChange,
}: {
  lanes: readonly DockLane[];
  openLane: DockLaneKey | null;
  onOpenLaneChange: (next: DockLaneKey | null) => void;
  emptyLanes: ReadonlySet<DockLaneKey>;
  onEmptyChange: (key: DockLaneKey, empty: boolean) => void;
}) {
  const baseId = useId();
  const sheetId = `${baseId}-sheet`;
  return (
    <>
      <div
        role="group"
        aria-label={t("dock.chipsLabel", undefined, "Dock lanes")}
        data-testid="composer-dock-chips"
        className="sticky top-0 z-[2] flex flex-wrap items-center gap-1 bg-[var(--bg-secondary)] px-2 py-1.5"
      >
        {lanes
          .filter((lane) => !emptyLanes.has(lane.key))
          .map((lane) => {
            const expanded = lane.key === openLane;
            return (
              <button
                key={lane.key}
                type="button"
                aria-expanded={expanded}
                aria-controls={sheetId}
                aria-label={t("dock.chipName", { lane: lane.label, summary: lane.summaryText }, "{lane}: {summary}")}
                data-dock-toggle={lane.key}
                data-testid={`composer-dock-chip-${lane.key}`}
                onClick={() => onOpenLaneChange(expanded ? null : lane.key)}
                className="focus-ring inline-flex min-h-8 items-center gap-1.5 rounded-full border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-2.5 text-xs font-semibold tabular-nums text-[var(--text-primary)] aria-expanded:border-[var(--accent)] aria-expanded:bg-[var(--accent-soft)] max-md:min-h-11 max-md:min-w-11 max-md:justify-center"
              >
                <span aria-hidden="true" className={LANE_ICON}>
                  {lane.icon}
                </span>
                <span>{lane.summary}</span>
              </button>
            );
          })}
      </div>
      {lanes.map((lane) => {
        const open = lane.key === openLane;
        if (!open && !lane.hideWhenEmpty) return null;
        return <CompactSheet key={lane.key} lane={lane} open={open} sheetId={sheetId} onEmptyChange={onEmptyChange} />;
      })}
    </>
  );
}

const BarSeparator = () => (
  <span aria-hidden="true" className="px-1.5 text-[var(--text-secondary)]">
    {"\u00b7"}
  </span>
);

/** `Session context: a, b, c` bar + (while peeked) Pin. The bar is one button; Pin is its sibling. */
function SummaryBar({
  lanes,
  regionId,
  peeking,
  topBorder,
  readOnly,
  barRef,
  pinRef,
  onActivate,
  onPin,
}: {
  lanes: readonly DockLane[];
  regionId: string;
  peeking: boolean;
  /** Surfaced rows sit above the bar. */
  topBorder: boolean;
  /** Non-live dock: shows the bar but cannot expand it. */
  readOnly: boolean;
  barRef: { current: HTMLButtonElement | null };
  pinRef: { current: HTMLButtonElement | null };
  onActivate: () => void;
  onPin: () => void;
}) {
  const rest = lanes.filter((l) => l.key !== "preview");
  const preview = lanes.find((l) => l.key === "preview");
  const summary = [...rest, ...(preview ? [preview] : [])].map((l) => l.summaryText).join(", ");
  return (
    <div
      data-testid="composer-dock-bar-row"
      style={{ height: COLLAPSED_BAR_PX }}
      className={`flex flex-none items-stretch ${peeking || topBorder ? "border-t border-[var(--border-subtle)]" : ""}`}
    >
      <button
        ref={barRef}
        type="button"
        data-testid="composer-dock-bar"
        aria-expanded={false}
        aria-controls={regionId}
        aria-label={t("dock.barName", { summary }, "Session context: {summary}")}
        disabled={readOnly}
        onClick={onActivate}
        className={`focus-ring flex min-w-0 flex-1 items-center px-3 text-left text-xs text-[var(--text-primary)] ${peeking ? "" : "hover:bg-[var(--bg-hover)]"} focus-visible:outline-none focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]`}
      >
        <span className="min-w-0 truncate whitespace-nowrap">
          {rest.map((lane, i) => (
            <Fragment key={lane.key}>
              {i > 0 && <BarSeparator />}
              {lane.key === "processes" && (
                <span
                  aria-hidden="true"
                  data-testid="composer-dock-bar-working"
                  className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full bg-[var(--status-working)] motion-safe:animate-pulse"
                />
              )}
              <span data-dock-bar-segment={lane.key} className="tabular-nums">
                {lane.summaryText}
              </span>
            </Fragment>
          ))}
        </span>
        {/* Preview segment pinned at the bar's end: never shrinks, the others truncate before it.
            See change: move-canvas-server-chip-to-dock-lane (D4). */}
        {preview && (
          <span data-testid="composer-dock-bar-pinned" className="flex-none whitespace-nowrap">
            {rest.length > 0 && <BarSeparator />}
            <Icon path={mdiServerNetwork} size={0.5} aria-hidden="true" className="mr-1 inline-block align-[-2px] text-[var(--accent-blue-text)]" />
            <span data-dock-bar-segment="preview" className="tabular-nums">
              {preview.summaryText}
            </span>
          </span>
        )}
      </button>
      {peeking && (
        <button
          ref={pinRef}
          type="button"
          data-testid="composer-dock-pin"
          aria-label={t("dock.pinLabel", undefined, "Pin session context open")}
          onClick={onPin}
          className="focus-ring m-1 inline-flex min-h-6 min-w-6 flex-none items-center justify-center rounded px-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] max-md:min-h-11 max-md:min-w-11"
        >
          {t("dock.pin", undefined, "Pin")}
        </button>
      )}
    </div>
  );
}

/** The lazy surfaced rows above the collapsed bar (nothing while not shown). */
function SurfacedRowsSlot({ shown, ...props }: { shown: boolean } & ComponentProps<typeof LazyDockSurfacedRows>) {
  if (!shown) return null;
  return (
    <Suspense fallback={null}>
      <LazyDockSurfacedRows {...props} />
    </Suspense>
  );
}

function ComposerDockInner({
  session,
  cwd,
  openLane,
  onOpenLaneChange,
  columnEl,
  processes,
  lanes: extraLanes,
  yoloStore,
  live = true,
  paneVisible = true,
  surfaceStore = dockSurfaces,
}: Omit<ComposerDockProps, "readOnly">) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const regionRef = useRef<HTMLDivElement | null>(null);
  const barRef = useRef<HTMLButtonElement | null>(null);
  const pinRef = useRef<HTMLButtonElement | null>(null);
  const hideRef = useRef<HTMLButtonElement | null>(null);
  const regionId = `${useId()}-lanes`;
  const sessionId = session?.id ?? "";
  const [emptyLanes, setEmptyLanes] = useState<ReadonlySet<DockLaneKey>>(new Set());
  const onEmptyChange = useCallback((key: DockLaneKey, empty: boolean) => {
    setEmptyLanes((prev) => {
      if (prev.has(key) === empty) return prev;
      const next = new Set(prev);
      if (empty) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);
  const pendingFocusRef = useRef<DockLaneKey | null>(null);
  const openRef = useRef<DockLaneKey | null>(null);

  const { lane: processesLane, mounts } = useProcessesLane({
    session,
    commands: processes?.commands ?? NO_COMMANDS,
    onKill: processes?.onKill ?? noopKill,
    onShowTool: processes?.onShowTool,
    onNavigateToSession: processes?.onNavigateToSession,
  });
  const lanes = orderLanes([processesLane, ...(extraLanes ?? [])]);
  const yoloLive = useYoloLiveForCwd(cwd, yoloStore);
  const hasVisibleLane = lanes.some((l) => !emptyLanes.has(l.key));
  const store = surfaceStore;
  const { surfaces, eligible } = useRenderableSurfaces({ sessionId, store, lanes, emptyLanes, live, paneVisible });
  const { collapsed, peeking, surfacedRowsShown, expand, hide, endPeek, onRootKeyDown } = useDockCollapse({
    sessionId,
    live,
    hasVisibleLane,
    columnEl,
    els: { root: rootRef, region: regionRef, bar: barRef, pin: pinRef, hide: hideRef },
    hasSurfaces: eligible,
  });
  const surfaceRows = useSurfaceRowState({ sessionId, store, surfaces, collapsed, rowsShown: surfacedRowsShown });
  const dockPeekApi = useRef({ endPeek }).current;

  // A lane that left (its content is gone) is no longer "open": a later arrival
  // must render collapsed, never re-expand on its own.
  const effectiveOpen = lanes.some((l) => l.key === openLane) ? openLane : null;
  openRef.current = effectiveOpen;
  useEffect(() => {
    if (openLane !== null && effectiveOpen === null) onOpenLaneChange(null);
  }, [openLane, effectiveOpen, onOpenLaneChange]);

  // Side thread: closing the lane (Escape inside it) unmounts the body the focus sat in; hand focus
  // back to the lane's toggle/chip. Never steals focus that already landed elsewhere.
  // See change: add-btw-side-thread (design D7).
  const prevOpenRef = useRef(effectiveOpen);
  useLayoutEffect(() => {
    const prev = prevOpenRef.current;
    prevOpenRef.current = effectiveOpen;
    if (prev !== "btw" || effectiveOpen === "btw") return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    rootRef.current?.querySelector<HTMLElement>('[data-dock-toggle="btw"]')?.focus();
  }, [effectiveOpen]);

  // Compact flip: remember whether focus sat inside the open lane while the old
  // layout is still mounted; restore it to that lane's chip/toggle afterwards.
  const compact = useDockCompactMode(columnEl, () => {
    const key = openRef.current;
    const root = rootRef.current;
    if (!key || !root) return;
    const laneEl = root.querySelector(`[data-dock-lane="${key}"]`);
    if (laneEl?.contains(document.activeElement)) pendingFocusRef.current = key;
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once per layout flip
  useLayoutEffect(() => {
    const key = pendingFocusRef.current;
    if (!key) return;
    pendingFocusRef.current = null;
    rootRef.current?.querySelector<HTMLElement>(`[data-dock-toggle="${key}"]`)?.focus();
  }, [compact]);

  if (lanes.length === 0 && !yoloLive) return <>{mounts}</>;

  const announce = [
    ...lanes.map((l) => l.announce),
    surfaceRows.announceText,
  ]
    .filter((a): a is string => !!a)
    .join(". ");
  // Chat-pane row classification (App picks the static table entry by state): the
  // lower bound is the YOLO footer line, or 0 without it; lanes give height by scrolling.
  // A collapsed (or peeked) dock declares its own entry: the bar is never squeezed, and the peek
  // overlay is absolutely positioned, outside the budget.
  const rowKey = collapsed
    ? yoloLive
      ? "composer-dock:collapsed-yolo"
      : "composer-dock:collapsed"
    : lanes.length === 0
      ? "composer-dock:footer-only"
      : "composer-dock";
  const rowSpec = CHAT_PANE_ROW_TABLE[rowKey];
  const rowStyle =
    rowSpec?.rowClass === "shrinkable"
      ? { flexShrink: rowSpec.weight, minHeight: collapsed || yoloLive ? rowSpec.bound + DOCK_CHROME_PX : 0 }
      : undefined;
  const visibleLanes = lanes.filter((l) => !emptyLanes.has(l.key));
  const showHide = live && !collapsed && hasVisibleLane && lanes.length > 0;
  // Peek = ONE surface with the bar: the overlay owns the top corners/edge, its sides sit on
  // the root's 1px borders, its shadow points up only. Only the overlay is raised (z-popover,
  // above the chat's z-10 scroll controls); the root drops `z-0` so it forms no stacking
  // context, and the later-in-DOM composer root still covers its tucked foot.
  // See change: fix-dock-peek-join-and-view-menu-close.
  const regionClass = peeking
    ? "absolute -inset-x-px bottom-full z-popover min-h-0 overflow-y-auto rounded-t-xl border border-b-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] shadow-[0_-10px_24px_-12px_rgb(0_0_0/0.22)]"
    : "flex min-h-0 flex-initial flex-col overflow-y-auto rounded-t-xl";
  const rootEdgeClass = peeking
    ? "rounded-t-none border-t-transparent"
    : "z-0 rounded-t-xl shadow-[inset_0_1px_0_var(--elevation-rim)]";
  const toggle = (key: DockLaneKey) => onOpenLaneChange(effectiveOpen === key ? null : key);
  // Every lane renders nothing visible (claims that return `null`) and no footer: leave no chrome.
  const allEmpty = !yoloLive && lanes.every((l) => emptyLanes.has(l.key));

  return (
    <>
      {mounts}
      <div
        ref={rootRef}
        data-testid="composer-dock"
        data-tour="K-composer-status"
        data-layout={compact ? "compact" : "rows"}
        hidden={allEmpty || undefined}
        data-footer-only={lanes.length === 0 ? "true" : undefined}
        data-pane-row={rowKey}
        data-collapsed={collapsed || undefined}
        data-peek={peeking || undefined}
        onKeyDown={onRootKeyDown}
        style={rowStyle}
        className={`relative mx-5 -mb-6 flex min-h-0 shrink flex-col ${rootEdgeClass} border border-b-0 border-[var(--border-secondary)] bg-[var(--bg-secondary)] pb-6 ${lanes.length === 0 ? "overflow-hidden" : ""}`}
      >
        {showHide && (
          <button
            ref={hideRef}
            type="button"
            data-testid="composer-dock-hide"
            aria-label={t("dock.hideLabel", undefined, "Hide session context")}
            aria-controls={regionId}
            title={t("dock.hide", undefined, "Hide")}
            onClick={hide}
            className="focus-ring absolute left-1/2 top-0 z-raised inline-flex min-h-6 min-w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[var(--border-secondary)] bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] max-md:min-h-11 max-md:min-w-11"
          >
            <Icon path={mdiChevronDown} size={0.7} aria-hidden="true" />
          </button>
        )}
        {lanes.length > 0 && (
          <div
            ref={regionRef}
            id={regionId}
            data-testid="composer-dock-scroll"
            hidden={(collapsed && !peeking) || undefined}
            className={regionClass}
          >
            <DockPeekContext.Provider value={dockPeekApi}>
            {compact ? (
              <CompactDock
                lanes={lanes}
                openLane={effectiveOpen}
                onOpenLaneChange={onOpenLaneChange}
                emptyLanes={emptyLanes}
                onEmptyChange={onEmptyChange}
              />
            ) : (
              lanes.map((lane) => (
                <LaneRow
                  key={lane.key}
                  lane={lane}
                  open={effectiveOpen === lane.key}
                  onToggle={() => toggle(lane.key)}
                  onEmptyChange={onEmptyChange}
                />
              ))
            )}
            </DockPeekContext.Provider>
          </div>
        )}
        <SurfacedRowsSlot
          shown={surfacedRowsShown}
          surfaces={surfaces}
          lanes={lanes}
          store={store}
          sessionId={sessionId}
          revealAll={surfaceRows.revealAll}
          onRevealAll={surfaceRows.revealAllNow}
          barRef={barRef}
        />
        {collapsed && (
          <SummaryBar
            lanes={visibleLanes}
            regionId={regionId}
            peeking={peeking}
            topBorder={surfacedRowsShown}
            readOnly={!live}
            barRef={barRef}
            pinRef={pinRef}
            onActivate={expand}
            onPin={expand}
          />
        )}
        <YoloDockFooter cwd={cwd} store={yoloStore} />
        {/* Sibling of the lanes and the footer — never an ancestor of either. */}
        <div role="status" aria-live="polite" aria-atomic="true" data-testid="composer-dock-live" className="sr-only">
          {announce}
        </div>
      </div>
    </>
  );
}

export function ComposerDock({ readOnly, ...rest }: ComposerDockProps): ReactNode {
  if (readOnly) return null;
  return <ComposerDockInner {...rest} />;
}
