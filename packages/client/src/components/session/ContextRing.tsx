/**
 * Context-window ring for the session header (desktop meta line + mobile row).
 *
 * A 16 px SVG arc on a `--border-secondary` track. Arc colour is a pure
 * function of the ROUNDED percentage shown: neutral 0–30, blue 31–50, green
 * 51–70, orange 71–90, red 91+. The percentage is capped at 100; the tooltip
 * keeps the real token counts. Renders nothing when usage is unknown.
 *
 * `RingFace` is the shared, non-focusable arc (+ optional percentage).
 * `ContextRing` (desktop) is a ≥ 32 px button; `ContextRingButton` (mobile) is
 * a 44 px button. Both open the `ContextBreakdownPopover`; `Details` opens the
 * desktop drawer (via `onOpenDetails`) or the mobile full-screen sheet.
 *
 * See changes: reorganize-session-header, add-context-breakdown-view.
 */
import type { ContextBreakdownMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { formatTokens } from "../../lib/context-breakdown-rows.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { ContextBreakdownPopover } from "./ContextBreakdownPopover.js";
import { type ContextUsageValue, contextPercent, type RingTier, ringTier } from "./ring-math.js";

// Opened on demand; kept out of the entry chunk. See change: add-context-breakdown-view.
const ContextBreakdownDrawer = lazy(() => import("./ContextBreakdownDrawer.js").then((m) => ({ default: m.ContextBreakdownDrawer })));


const TIER_STROKE: Record<RingTier, string> = {
  neutral: "var(--text-secondary)",
  blue: "var(--accent-blue-text)",
  green: "var(--accent-green-text)",
  orange: "var(--accent-orange-text)",
  red: "var(--accent-red-text)",
};

function tokensText(usage: ContextUsageValue): string {
  const used = formatTokens(usage.tokens ?? 0);
  const window = formatTokens(usage.contextWindow);
  return i18nT("session.contextTokens", { used, window }, `${used} of ${window} tokens`);
}

function Arc({ pct, size }: { pct: number; size: number }) {
  const r = 6;
  const circumference = 2 * Math.PI * r;
  const tier = ringTier(pct);
  return (
    <svg viewBox="0 0 16 16" width={size} height={size} aria-hidden="true" style={{ transform: "rotate(-90deg)" }}>
      <circle cx="8" cy="8" r={r} fill="none" strokeWidth="2.5" stroke="var(--border-secondary)" data-testid="context-ring-track" />
      <circle
        cx="8"
        cy="8"
        r={r}
        fill="none"
        strokeWidth="2.5"
        strokeLinecap="round"
        stroke={TIER_STROKE[tier]}
        strokeDasharray={`${((pct / 100) * circumference).toFixed(1)} ${circumference.toFixed(1)}`}
        data-testid="context-ring-arc"
        data-tier={tier}
      />
    </svg>
  );
}

/** Shared non-focusable ring face: arc + optional percentage. No role, no title. */
function RingFace({ pct, size = 16, showText = false }: { pct: number; size?: number; showText?: boolean }) {
  return (
    <>
      <Arc pct={pct} size={size} />
      {showText ? <span>{pct}%</span> : null}
    </>
  );
}

/** Desktop ring: ≥ 32 px button (arc + `<pct>%`) that opens the breakdown popover. */
export function ContextRing({
  usage,
  breakdown,
  onOpenDetails,
}: {
  usage: ContextUsageValue | undefined | null;
  breakdown?: ContextBreakdownMessage;
  /** `Details` activated: the parent opens the drawer. */
  onOpenDetails?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const pct = contextPercent(usage);
  if (pct === null || !usage) return null;
  const used = formatTokens(usage.tokens ?? 0);
  const window = formatTokens(usage.contextWindow);
  const label = i18nT(
    "session.contextRingShowLabel",
    { pct, used, window },
    `Context ${pct}% used, ${used} of ${window} tokens — show breakdown`,
  );
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={tokensText(usage)}
        onClick={() => setOpen((v) => !v)}
        data-testid="context-ring"
        data-tour="H-context-ring"
        data-context-ring-trigger=""
        className="inline-flex items-center gap-1.5 min-h-8 px-1.5 rounded-lg text-xs tabular-nums text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]"
      >
        <RingFace pct={pct} size={16} showText />
      </button>
      {open && (
        <ContextBreakdownPopover
          usage={usage}
          breakdown={breakdown}
          triggerRef={buttonRef}
          onClose={close}
          onDetails={() => {
            setOpen(false);
            onOpenDetails?.();
          }}
        />
      )}
    </>
  );
}

/** Mobile ring: 44 px arc-only button → popover (with breakdown) → full-screen sheet. */
export function ContextRingButton({
  usage,
  cost,
  breakdown,
}: {
  usage: ContextUsageValue | undefined | null;
  cost?: number;
  breakdown?: ContextBreakdownMessage;
}) {
  const [open, setOpen] = useState(false);
  const [sheet, setSheet] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => setOpen(false), []);
  const closeSheet = useCallback(() => setSheet(false), []);
  // A state reset drops the breakdown: close the sheet so the next frame does not reopen it.
  useEffect(() => {
    if (!breakdown) setSheet(false);
  }, [breakdown]);
  const pct = contextPercent(usage);
  if (pct === null || !usage) return null;
  const label = i18nT(
    "session.contextRingLabel",
    { pct, used: formatTokens(usage.tokens ?? 0), window: formatTokens(usage.contextWindow) },
    `Context: ${pct}% used, ${tokensText(usage)}`,
  );
  return (
    <div className="relative shrink-0">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((v) => !v)}
        data-testid="context-ring-button"
        data-context-ring-trigger=""
        className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] rounded-lg hover:bg-[var(--bg-hover)]"
      >
        <RingFace pct={pct} size={20} />
      </button>
      {open && (
        <ContextBreakdownPopover
          usage={usage}
          breakdown={breakdown}
          cost={cost}
          touch
          triggerRef={buttonRef}
          onClose={close}
          onDetails={() => {
            setOpen(false);
            setSheet(true);
          }}
        />
      )}
      {sheet && breakdown && (
        <Suspense fallback={null}>
          <ContextBreakdownDrawer variant="sheet" breakdown={breakdown} usage={usage} onClose={closeSheet} />
        </Suspense>
      )}
    </div>
  );
}
