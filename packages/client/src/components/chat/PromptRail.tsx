import { useEscapeDismiss } from "@blackbelt-technology/pi-dashboard-client-utils/escape-stack";
import { LayerPortal } from "@blackbelt-technology/pi-dashboard-client-utils/LayerPortal";
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { type RefObject, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type { BurstItem } from "../../lib/chat/group-tool-bursts.js";
import type { PromptRailItem, PromptRailModel, RailView } from "../../lib/chat/prompt-rail.js";
import { type PromptPreview, promptPreview, type RailPosition, railIndexFromPointer, railMarkCount, railMarkOf, resolveRailPosition } from "../../lib/chat/prompt-rail-view.js";
import { t } from "../../lib/i18n/i18n.js";

/**
 * Prompt rail: one mark per user prompt, in its own gutter left of the
 * transcript. Hover or focus previews a prompt, choosing one jumps to it.
 *
 * It owns its position state and re-reads the viewport itself, so scrolling
 * renders the rail and never the transcript. `ChatView` calls `refresh()` after
 * each commit for changes that move rows without a scroll event.
 *
 * See change: add-chat-prompt-rail (D4, D7, D8).
 */
export interface PromptRailHandle {
  refresh: () => void;
}

export interface PromptRailProps {
  model: PromptRailModel;
  scrollerRef: RefObject<HTMLElement | null>;
  getView: () => RailView | null;
  /** Current display rows; read only when a preview opens. */
  getRows: () => readonly BurstItem[];
  onJump: (key: string, kind: PromptRailItem["kind"]) => void;
  /** The wheel over the rail scrolls the transcript, like a wheel over the text. */
  onUserScroll: () => void;
}

const SPACING = 12;
/** Buttons, gaps and breathing room around the track. */
const CHROME = 120;
/** Slack above and below the track, so the first and last mark are easy to hit. */
const TRACK_PAD = 6;
const HOVER_GRACE_MS = 150;
const EDGE = 8;
const NOWHERE: RailPosition = { current: null, previous: null, next: null, firstVisible: 0, lastVisible: -1 };

const samePosition = (a: RailPosition, b: RailPosition) =>
  a.current === b.current && a.previous === b.previous && a.next === b.next && a.firstVisible === b.firstVisible && a.lastVisible === b.lastVisible;

function wheelPixels(e: WheelEvent, page: number): number {
  if (e.deltaMode === WheelEvent.DOM_DELTA_LINE) return e.deltaY * 16;
  return e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? e.deltaY * page : e.deltaY;
}

function itemLabel(item: PromptRailItem): string {
  if (item.kind === "gap") return t("chat.promptRail.gap", undefined, "Messages not loaded");
  return item.label || t("chat.promptRail.image", undefined, "Image");
}

function StepButton({ direction, disabled, onClick }: { direction: "previous" | "next"; disabled: boolean; onClick: () => void }) {
  const label =
    direction === "previous"
      ? t("chat.promptRail.previous", undefined, "Previous prompt")
      : t("chat.promptRail.next", undefined, "Next prompt");
  // `aria-disabled`, not `disabled`: stepping to the first prompt must not drop keyboard focus.
  return (
    <button
      type="button"
      data-testid={`prompt-rail-${direction}`}
      aria-label={label}
      title={label}
      aria-disabled={disabled}
      onClick={disabled ? undefined : onClick}
      className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[var(--text-secondary)] hover:bg-[var(--bg-tertiary)] hover:text-[var(--text-primary)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)] aria-disabled:cursor-default aria-disabled:opacity-40"
    >
      <Icon path={direction === "previous" ? mdiChevronUp : mdiChevronDown} size={0.7} />
    </button>
  );
}

/** Length carries the state as well as colour. */
function markStyle(state: { distance: number; current: boolean; visible: boolean; gap: boolean }): { scale: number; colour: string } {
  const strong = state.distance === 0 || state.visible || state.gap;
  const colour = strong ? "border-[var(--text-secondary)]" : "border-[var(--text-tertiary)]";
  if (state.current) return { scale: state.distance === 0 ? 1 : 0.8, colour: "border-[var(--accent-blue)]" };
  if (state.distance === 0 || state.gap) return { scale: 1, colour };
  if (state.distance === 1) return { scale: 0.7, colour };
  return { scale: state.visible ? 0.55 : 0.35, colour };
}

function Marks({ items, height, position, active }: { items: PromptRailItem[]; height: number; position: RailPosition; active: number | null }) {
  const count = railMarkCount(items.length, height);
  const markOf = (i: number) => railMarkOf(i, items.length, count);
  const gaps = new Set(items.flatMap((item, i) => (item.kind === "gap" ? [markOf(i)] : [])));
  const current = position.current === null ? -1 : markOf(position.current);
  const activeMark = active === null ? null : markOf(active);
  const firstVisible = position.firstVisible < items.length ? markOf(position.firstVisible) : count;
  const lastVisible = position.lastVisible >= 0 ? markOf(position.lastVisible) : -1;
  return Array.from({ length: count }, (_, mark) => {
    const isGap = gaps.has(mark);
    const { scale, colour } = markStyle({
      distance: activeMark === null ? Number.POSITIVE_INFINITY : Math.abs(mark - activeMark),
      current: mark === current,
      visible: mark >= firstVisible && mark <= lastVisible,
      gap: isGap,
    });
    return (
      <span
        key={mark}
        aria-hidden="true"
        data-testid="prompt-rail-mark"
        data-current={mark === current || undefined}
        data-gap={isGap || undefined}
        className={`pointer-events-none absolute left-0 w-6 origin-left border-t-2 transition-transform duration-150 motion-reduce:transition-none ${isGap ? "border-dotted" : ""} ${colour}`}
        style={{ top: TRACK_PAD - 1 + (count > 1 ? (mark / (count - 1)) * height : 0), transform: `scaleX(${scale})` }}
      />
    );
  });
}

function PreviewText({ item, preview, replyId, number, count }: { item: PromptRailItem; preview: PromptPreview | null; replyId: string; number: number; count: number }) {
  const title = "break-words text-sm font-medium text-[var(--text-primary)]";
  if (!preview) {
    return (
      <>
        <div className={title}>{itemLabel(item)}</div>
        <div className="mt-1 text-xs text-[var(--text-secondary)]">{t("chat.promptRail.gapHint", undefined, "Click to go to Load earlier.")}</div>
      </>
    );
  }
  return (
    <>
      <div className={`line-clamp-2 ${title}`}>{preview.text || itemLabel(item)}</div>
      {preview.reply && (
        <div id={replyId} className="mt-1 line-clamp-3 break-words text-xs text-[var(--text-secondary)]">
          {preview.reply}
        </div>
      )}
      <div className="mt-1.5 text-[11px] tabular-nums text-[var(--text-secondary)]">
        {t("chat.promptRail.position", { index: number, count }, `Prompt ${number} of ${count}`)}
      </div>
    </>
  );
}

/** Where the reader is among the prompts. At most one read per frame; state only when it changed. */
function useRailPosition(model: PromptRailModel, scrollerRef: PromptRailProps["scrollerRef"], getView: PromptRailProps["getView"]) {
  const [position, setPosition] = useState<RailPosition>(NOWHERE);
  const modelRef = useRef(model);
  modelRef.current = model;
  const frame = useRef<number | null>(null);
  const refresh = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const view = getView();
      if (!view) return;
      const next = resolveRailPosition(modelRef.current, view);
      setPosition((prev) => (samePosition(prev, next) ? prev : next));
    });
  }, [getView]);
  useEffect(() => {
    const scroller = scrollerRef.current;
    refresh();
    scroller?.addEventListener("scroll", refresh, { passive: true });
    return () => {
      scroller?.removeEventListener("scroll", refresh);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      frame.current = null;
    };
  }, [refresh, scrollerRef]);
  return { position, refresh };
}

function usePaneSize(scrollerRef: PromptRailProps["scrollerRef"]): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const measure = () => {
      const next = { width: scroller.clientWidth, height: scroller.clientHeight };
      setSize((prev) => (prev.width === next.width && prev.height === next.height ? prev : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    return () => ro.disconnect();
  }, [scrollerRef]);
  return size;
}

function PromptRailInner({ model, scrollerRef, getView, getRows, onJump, onUserScroll, ref }: PromptRailProps & { ref?: React.Ref<PromptRailHandle> }) {
  const { items } = model;
  const id = useId();
  const navRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { position, refresh } = useRailPosition(model, scrollerRef, getView);
  useImperativeHandle(ref, () => ({ refresh }), [refresh]);
  const pane = usePaneSize(scrollerRef);
  const height = Math.min((items.length - 1) * SPACING, Math.max(SPACING, pane.height - CHROME));

  // Native listener: React's root wheel listener is passive, and the page behind must not scroll.
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const onWheel = (e: WheelEvent) => {
      const scroller = scrollerRef.current;
      if (!scroller || e.ctrlKey) return;
      e.preventDefault();
      onUserScroll();
      scroller.scrollTop += wheelPixels(e, scroller.clientHeight);
    };
    nav.addEventListener("wheel", onWheel, { passive: false });
    return () => nav.removeEventListener("wheel", onWheel);
  }, [scrollerRef, onUserScroll]);

  // ── Active option and preview ───────────────────────────────────────────────
  const found = activeKey === null ? -1 : items.findIndex((i) => i.key === activeKey);
  const active = found < 0 ? null : found;
  const keepOpen = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  const show = (index: number) => {
    keepOpen();
    setActiveKey(items[index].key);
    setOpen(true);
  };
  const closeSoon = () => {
    keepOpen();
    closeTimer.current = setTimeout(() => setOpen(false), HOVER_GRACE_MS);
  };
  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);
  useEscapeDismiss(open, () => setOpen(false));

  const choose = (index: number) => onJump(items[index].key, items[index].kind);
  const start = position.current ?? position.next ?? 0;
  // `position` lags the model by a frame after older prompts were inserted; act on the current one.
  const positionNow = (): RailPosition => {
    const view = getView();
    return view ? resolveRailPosition(model, view) : position;
  };
  const step = (direction: "previous" | "next") => {
    const target = positionNow()[direction];
    if (target !== null) choose(target);
  };
  const startNow = () => {
    const now = positionNow();
    return now.current ?? now.next ?? 0;
  };
  const indexAt = (e: React.MouseEvent) => {
    const top = trackRef.current?.getBoundingClientRect().top ?? 0;
    return railIndexFromPointer(e.clientY - top - TRACK_PAD, height, items.length);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const from = active ?? startNow();
    const last = items.length - 1;
    const target = { ArrowDown: Math.min(last, from + 1), ArrowUp: Math.max(0, from - 1), Home: 0, End: last }[e.key];
    if (target !== undefined) show(target);
    else if (e.key === "Enter" || e.key === " ") choose(from);
    else return;
    e.preventDefault();
  };

  const activeItem = open && active !== null ? items[active] : null;
  const preview = activeItem?.kind === "prompt" && active !== null ? promptPreview(getRows(), model, active) : null;
  const promptNumber = active === null ? 0 : items.slice(0, active + 1).filter((i) => i.kind === "prompt").length;
  const promptCount = items.filter((i) => i.kind === "prompt").length;
  const activeTop = active === null || items.length < 2 ? 0 : (active / (items.length - 1)) * height;

  // Beside the track, centred on the mark, kept inside the window.
  const [place, setPlace] = useState({ left: 0, top: 0 });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `activeItem` changes the card's height, `pane` moves the track
  useLayoutEffect(() => {
    const track = trackRef.current;
    const card = previewRef.current;
    if (!open || !track || !card) return;
    const box = track.getBoundingClientRect();
    const h = card.getBoundingClientRect().height;
    const centred = box.top + TRACK_PAD + activeTop - h / 2;
    const next = { left: box.right + 4, top: Math.max(EDGE, Math.min(window.innerHeight - h - EDGE, centred)) };
    setPlace((prev) => (prev.left === next.left && prev.top === next.top ? prev : next));
  }, [open, activeItem, activeTop, pane]);

  return (
    <div className="pointer-events-none absolute inset-y-0 left-1 flex items-center">
      <nav ref={navRef} aria-label={t("chat.promptRail.label", undefined, "Prompts in this chat")} data-testid="prompt-rail" className="pointer-events-auto flex w-8 flex-col items-center gap-1">
        <StepButton direction="previous" disabled={position.previous === null} onClick={() => step("previous")} />
        <div
          ref={trackRef}
          role="listbox"
          tabIndex={0}
          data-testid="prompt-rail-track"
          aria-label={t("chat.promptRail.label", undefined, "Prompts in this chat")}
          aria-activedescendant={`${id}-${active ?? start}`}
          aria-describedby={preview?.reply ? `${id}-reply` : undefined}
          className="relative w-7 cursor-pointer rounded focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--focus-ring)]"
          style={{ height: height + TRACK_PAD * 2 }}
          // A mouse press must not move focus out of the composer; only the keyboard focuses the track.
          onMouseDown={(e) => e.preventDefault()}
          onPointerMove={(e) => show(indexAt(e))}
          onPointerLeave={closeSoon}
          onFocus={() => show(startNow())}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
          onClick={(e) => choose(indexAt(e))}
        >
          <Marks items={items} height={height} position={position} active={open ? active : null} />
          {/* Named by `aria-label` and empty, so Select All and copy do not pick up prompt text. */}
          {items.map((item, i) => (
            <div
              key={item.key}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === position.current}
              aria-label={itemLabel(item)}
              className="pointer-events-none absolute left-0 h-0.5 w-full"
              style={{ top: TRACK_PAD + (items.length > 1 ? (i / (items.length - 1)) * height : 0) }}
              onClick={(e) => {
                e.stopPropagation();
                choose(i);
              }}
            />
          ))}
        </div>
        <StepButton direction="next" disabled={position.next === null} onClick={() => step("next")} />
      </nav>
      {activeItem && (
        <LayerPortal>
          <div
            ref={previewRef}
            data-testid="prompt-rail-preview"
            onPointerEnter={keepOpen}
            onPointerLeave={closeSoon}
            className="fixed z-popover w-72 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3 shadow-lg"
            style={place}
          >
            <PreviewText item={activeItem} preview={preview} replyId={`${id}-reply`} number={promptNumber} count={promptCount} />
          </div>
        </LayerPortal>
      )}
    </div>
  );
}

export const PromptRail = React.memo(PromptRailInner);
