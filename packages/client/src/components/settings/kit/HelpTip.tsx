import { mdiHelpCircleOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";

/**
 * "?" button + tooltip (WCAG 1.4.13: opens on hover AND keyboard focus AND tap, stays while the
 * pointer is over it, Esc dismisses). Body = the explanation; `keyName` / `def` add a mono
 * "Setting" line and the default, so config keys never sit in the row itself (P6).
 * The button's accessible name is "About <label>"; while open it is described by the tooltip.
 * See change: redesign-settings-ux-and-onboarding (ui-plan §10 S1).
 */
export function HelpTip({ label, children, keyName, def, align = "left" }: {
  label: string;
  children?: ReactNode;
  keyName?: string;
  def?: ReactNode;
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const show = () => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(true);
  };
  const hide = () => {
    timer.current = setTimeout(() => setOpen(false), 120);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  return (
    <span className="relative inline-flex" onMouseEnter={show} onMouseLeave={hide}>
      <button
        type="button"
        aria-label={`About ${label}`}
        aria-describedby={open ? id : undefined}
        aria-expanded={open}
        data-testid="settings-help"
        onFocus={show}
        onBlur={hide}
        onClick={() => setOpen(!open)}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }}
        className="focus-ring inline-flex size-5 items-center justify-center rounded-full text-[var(--text-secondary)] hover:text-[var(--text-primary)] aria-expanded:text-[var(--text-primary)]"
      >
        <Icon path={mdiHelpCircleOutline} size={0.58} aria-hidden />
      </button>
      {open && (
        <span
          role="tooltip"
          id={id}
          data-testid="settings-help-tip"
          className={`absolute top-full z-40 mt-1 w-[280px] rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] p-2.5 text-left text-[12px] font-normal normal-case tracking-normal leading-snug text-[var(--text-primary)] shadow-lg ${align === "right" ? "right-0" : "left-0"}`}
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
