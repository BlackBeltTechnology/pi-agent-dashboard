/**
 * Context-ring popover: usage line, stacked bar, six category rows, `Details`.
 * Shared by the desktop ring button and the mobile ring button. The panel is
 * portaled (`LayerPortal` + `fixed z-popover`) and flip-positioned against the
 * trigger. Category colours are theme tokens, always paired with a text label.
 *
 * `CategoryRows` / `CategoryBar` / `UsageLine` are reused by the drawer + sheet.
 *
 * See change: add-context-breakdown-view (D9).
 */
import { LayerPortal } from "@blackbelt-technology/pi-dashboard-client-utils/LayerPortal";
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { type FocusEvent, type RefObject, useEffect, useRef } from "react";
import { usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { approxTokens, type CategoryKey, type DerivedRows, deriveRows, formatTokens } from "../../lib/context-breakdown-rows.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { type ContextUsageValue, contextPercent } from "./ring-math.js";

const CAT_COLOR: Record<CategoryKey, string> = {
  system: "var(--text-secondary)",
  tools: "var(--accent-blue-text)",
  project: "var(--accent-green-text)",
  skills: "var(--accent-orange-text)",
  messages: "var(--accent-purple-text)",
  free: "var(--border-secondary)",
};

const FOCUS = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]";

function catLabel(k: CategoryKey): string {
  switch (k) {
    case "system": return i18nT("contextBreakdown.cat.system", undefined, "System prompt");
    case "tools": return i18nT("contextBreakdown.cat.tools", undefined, "Tools");
    case "project": return i18nT("contextBreakdown.cat.project", undefined, "Project context");
    case "skills": return i18nT("contextBreakdown.cat.skills", undefined, "Skills catalogue");
    case "messages": return i18nT("contextBreakdown.cat.messages", undefined, "Messages");
    case "free": return i18nT("contextBreakdown.cat.free", undefined, "Free");
  }
}

function catHint(k: CategoryKey, n: number | undefined): string {
  if (n === undefined) return "";
  if (k === "tools") return i18nT("contextBreakdown.count.tools", { n }, `${n} tools`);
  if (k === "project") return i18nT("contextBreakdown.count.files", { n }, `${n} files`);
  if (k === "skills") return i18nT("contextBreakdown.count.skills", { n }, `${n} skills`);
  return "";
}

export const pctText = (f: number): string => (f === 0 ? "0%" : f < 0.0005 ? "<0.1%" : `${(f * 100).toFixed(1)}%`);

/** `13% · 127.0k of 1.0M tokens` (+ ` · $0.99` when `cost` > 0). */
function usageLineText(usage: ContextUsageValue, cost?: number): string {
  const pct = contextPercent(usage) ?? 0;
  const used = formatTokens(usage.tokens ?? 0);
  const window = formatTokens(usage.contextWindow);
  const tokens = i18nT("session.contextTokens", { used, window }, `${used} of ${window} tokens`);
  return `${pct}% · ${tokens}${cost !== undefined && cost > 0 ? ` · $${cost.toFixed(2)}` : ""}`;
}

export function UsageLine({ usage, cost, estimate }: { usage: ContextUsageValue; cost?: number; estimate: boolean }) {
  return (
    <div className="flex flex-wrap items-baseline gap-x-2" data-testid="context-breakdown-usage">
      <span className="tabular-nums text-[var(--text-primary)]">{usageLineText(usage, cost)}</span>
      {estimate ? (
        <span className="text-[var(--text-tertiary)]" title={i18nT("contextBreakdown.estimateTitle", undefined, "Categories are estimated from the last request")}>
          {i18nT("contextBreakdown.estimate", undefined, "≈ estimate")}
        </span>
      ) : null}
    </div>
  );
}

/** Stacked bar. Widths are shares of `max(window, used)`, so they never exceed 100%. */
export function CategoryBar({ rows }: { rows: DerivedRows }) {
  const label = i18nT(
    "contextBreakdown.barLabel",
    { list: rows.categories.map((c) => `${catLabel(c.key)} ${pctText(c.share)}`).join(", ") },
    `Context by category: ${rows.categories.map((c) => `${catLabel(c.key)} ${pctText(c.share)}`).join(", ")}`,
  );
  return (
    <div role="img" aria-label={label} data-testid="context-breakdown-bar" className="flex h-2 w-full gap-px overflow-hidden rounded-full bg-[var(--border-secondary)]">
      {rows.categories
        .filter((c) => c.key !== "free")
        .map((c) => (
          <span key={c.key} data-testid={`context-bar-${c.key}`} style={{ width: `${c.share * 100}%`, minWidth: c.tokens > 0 ? 2 : 0, background: CAT_COLOR[c.key] }} />
        ))}
    </div>
  );
}

export function CategoryRows({ rows }: { rows: DerivedRows }) {
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="context-breakdown-rows">
      {rows.categories.map((c) => (
        <li key={c.key} data-testid={`context-row-${c.key}`} className="grid grid-cols-[8px_minmax(0,1fr)_auto_3.5rem] items-center gap-x-2">
          <span aria-hidden="true" data-testid="context-swatch" className="h-2 w-2 shrink-0 rounded-sm" style={{ background: CAT_COLOR[c.key] }} />
          <span className="min-w-0 truncate text-[var(--text-primary)]">
            <span data-testid="context-row-label">{catLabel(c.key)}</span>
            {c.count !== undefined ? <span className="ml-1 text-[var(--text-tertiary)]">{catHint(c.key, c.count)}</span> : null}
          </span>
          <span data-testid="context-row-tokens" className="tabular-nums text-[var(--text-secondary)]">{approxTokens(c.tokens)}</span>
          <span className="text-right tabular-nums text-[var(--text-tertiary)]">{pctText(c.share)}</span>
        </li>
      ))}
    </ul>
  );
}

export interface ContextBreakdownPopoverProps {
  usage: ContextUsageValue;
  breakdown: ContextBreakdownMessage | undefined;
  /** Session cost; shown on the usage line when > 0 (phone popover). */
  cost?: number;
  /** 44 px Details target (phone). */
  touch?: boolean;
  triggerRef: RefObject<HTMLElement | null>;
  /** Dismiss (Escape or outside click). */
  onClose: () => void;
  /** `Details` activated (parent closes the popover and opens the drawer / sheet). */
  onDetails: () => void;
}

/** The non-modal `Context usage` dialog. Mount only while open. */
export function ContextBreakdownPopover({ usage, breakdown, cost, touch, triggerRef, onClose, onDetails }: ContextBreakdownPopoverProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const { flipUp, maxHeight, anchorRight, maxWidth, triggerRect } = usePopoverFlip(triggerRef, { open: true, estimatedWidth: 320, minPopoverHeight: 0 });

  useEffect(() => {
    const onOutside = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      onClose();
    };
    // Capture phase: runs before React's root listener, so one Escape closes
    // the popover without also reaching the composer's Escape handling.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
      triggerRef.current?.focus();
    };
    document.addEventListener("mousedown", onOutside);
    document.addEventListener("touchstart", onOutside);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onOutside);
      document.removeEventListener("touchstart", onOutside);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [onClose, triggerRef]);

  // The panel is portaled to the end of <body>: move focus into it so the
  // keyboard can reach `Details` (Tab from the trigger would skip it).
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true });
  }, []);

  // Tabbing out of the non-modal popover closes it and returns to the trigger.
  const onPanelBlur = (e: FocusEvent<HTMLDivElement>) => {
    const next = e.relatedTarget as Node | null;
    if (!next || panelRef.current?.contains(next) || triggerRef.current?.contains(next)) return;
    onClose();
  };

  const rows = breakdown ? deriveRows(breakdown, usage) : null;
  const place = triggerRect
    ? {
        ...(flipUp ? { bottom: Math.round(window.innerHeight - triggerRect.top + 4) } : { top: Math.round(triggerRect.bottom + 4) }),
        ...(anchorRight ? { right: Math.max(0, Math.round(window.innerWidth - triggerRect.right)) } : { left: Math.round(triggerRect.left) }),
      }
    : {};
  return (
    <LayerPortal>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="false"
        aria-label={i18nT("contextBreakdown.popoverTitle", undefined, "Context usage")}
        data-testid="context-ring-popover"
        tabIndex={-1}
        onBlur={onPanelBlur}
        style={{ width: 320, maxWidth: `min(${maxWidth}px, calc(100vw - 1rem))`, maxHeight, visibility: triggerRect ? "visible" : "hidden", ...place }}
        className="fixed z-popover overflow-y-auto outline-none rounded-lg border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-3 text-xs text-[var(--text-primary)] shadow-lg"
      >
        <div className="flex flex-col gap-2.5">
          <UsageLine usage={usage} cost={cost} estimate={!!rows} />
          {rows ? (
            <>
              <CategoryBar rows={rows} />
              <CategoryRows rows={rows} />
            </>
          ) : (
            <p className="m-0 text-[var(--text-secondary)]" data-testid="context-breakdown-pending">
              {i18nT("contextBreakdown.pending", undefined, "Breakdown appears after the next model request.")}
            </p>
          )}
          <button
            type="button"
            disabled={!breakdown}
            onClick={onDetails}
            data-testid="context-breakdown-details"
            className={`inline-flex w-full items-center justify-center rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS} ${touch ? "min-h-[44px]" : "min-h-8"}`}
          >
            {i18nT("contextBreakdown.details", undefined, "Details")}
          </button>
        </div>
      </div>
    </LayerPortal>
  );
}
