import { mdiHelpCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";

const GAP = 4; // the tip's mt-1 / mb-1

/** Nearest ancestor that scrolls vertically. */
function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY)) return p;
  }
  return null;
}

/**
 * "?" button + tooltip (WCAG 1.4.13: opens on hover AND keyboard focus AND tap, stays while the
 * pointer is over it, Esc dismisses). Body = the explanation; `keyName` / `def` add a mono
 * "Setting" line and the default, so config keys never sit in the row itself (P6).
 * The button's accessible name is "About <label>"; while open it is described by the tooltip.
 * See change: redesign-settings-ux-and-onboarding (ui-plan §10 S1).
 *
 * `fill`: the tip spans the nearest POSITIONED ancestor (the caller's heading row) instead of
 * 280 px from the button. It opens below; above only when it does not fit below in the visible
 * part of the scrolling list but fits between the list's start and the row. Opened by tap or
 * focus it scrolls itself into view; by hover it does not (moving the "?" away from the pointer
 * would close it again). See change: keep-last-tool-call-open (D7).
 */
export function HelpTip({ label, children, keyName, def, align = "left", fill = false }: {
  label: string;
  children?: ReactNode;
  keyName?: string;
  def?: ReactNode;
  align?: "left" | "right";
  fill?: boolean;
}) {
  // "reveal" = opened by tap or focus: a `fill` tip also scrolls into view.
  const [open, setOpen] = useState<false | "hover" | "reveal">(false);
  // `fill` placement; null until measured.
  const [up, setUp] = useState<boolean | null>(null);
  const tipRef = useRef<HTMLSpanElement>(null);
  // Set from pointerdown to click: was the help open when the press started? The focus and the
  // emulated hover of the same tap must not decide the click.
  const press = useRef<{ wasOpen: boolean } | null>(null);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const set = (next: false | "hover" | "reveal") => {
    if (timer.current) clearTimeout(timer.current);
    setOpen((prev) => (next === "hover" && prev ? prev : next));
  };
  const hide = () => {
    press.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(false), 120);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  // Escape closes the help however it was opened (hover moves no focus). Capture on `window`
  // runs before the listeners of a menu or dialog around it, which must stay open.
  const isOpen = open !== false;
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setOpen(false);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [isOpen]);
  useLayoutEffect(() => {
    if (!fill) return;
    const tip = tipRef.current;
    const row = tip?.offsetParent;
    const list = tip && scrollParent(tip);
    if (!isOpen || !tip) return setUp(null);
    if (!row || !list) return setUp(false);
    const need = tip.offsetHeight + GAP;
    const rowBox = row.getBoundingClientRect();
    const listBox = list.getBoundingClientRect();
    const fitsBelow = rowBox.bottom + need <= listBox.bottom;
    const fitsAbove = rowBox.top - listBox.top + list.scrollTop >= need;
    setUp(!fitsBelow && fitsAbove);
  }, [fill, isOpen]);
  useLayoutEffect(() => {
    const tip = tipRef.current;
    if (!fill || open !== "reveal" || up === null || !tip) return;
    const list = scrollParent(tip);
    if (!list) return;
    const box = tip.getBoundingClientRect();
    const listBox = list.getBoundingClientRect();
    const over = { top: box.top - listBox.top, bottom: box.bottom - listBox.bottom };
    // Taller than the list: show its start, the rest scrolls.
    if (over.bottom > 0) list.scrollTop += Math.min(over.bottom, over.top);
    else if (over.top < 0) list.scrollTop += over.top;
  }, [fill, open, up]);
  return (
    <span className={fill ? "inline-flex" : "relative inline-flex"} onMouseEnter={() => set("hover")} onMouseLeave={hide}>
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-describedby={isOpen ? id : undefined}
        aria-expanded={isOpen}
        data-testid="settings-help"
        onFocus={() => { if (!press.current) set("reveal"); }}
        onBlur={hide}
        onPointerDown={() => { press.current = { wasOpen: isOpen }; }}
        onPointerCancel={() => { press.current = null; }}
        onClick={(e) => {
          // detail 0 = a keyboard or scripted click: toggle what is shown now.
          const wasOpen = e.detail === 0 || !press.current ? isOpen : press.current.wasOpen;
          press.current = null;
          set(wasOpen ? false : "reveal");
        }}
        className="focus-ring inline-flex size-5 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] aria-expanded:text-[var(--text-primary)]"
      >
        <Icon path={mdiHelpCircleOutline} size={0.58} aria-hidden />
      </button>
      {isOpen && (
        <span
          ref={tipRef}
          role="tooltip"
          id={id}
          data-testid="settings-help-tip"
          className={`absolute z-40 ${up ? "bottom-full mb-1" : "top-full mt-1"} ${fill ? "inset-x-0" : `w-[280px] ${align === "right" ? "right-0" : "left-0"}`} rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-2.5 text-left text-[12px] font-normal normal-case tracking-normal leading-snug text-[var(--text-primary)] shadow-lg`}
        >
          {children && <span className="block">{children}</span>}
          {(keyName || def != null) && (
            <span className="mt-1.5 flex flex-col gap-0.5 border-t border-[var(--border-secondary)] pt-1.5 text-[11px] text-[var(--text-secondary)]">
              {keyName && <span>Setting <code className="font-mono text-[var(--text-primary)]">{keyName}</code></span>}
              {def != null && <span>{i18nT("settings.helpTip.default", undefined, "Default")} <span className="text-[var(--text-primary)]">{def}</span></span>}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
