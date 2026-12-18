import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";
import { HelpTip } from "./HelpTip.js";

/** Field id a search pick asked to highlight: a `Row` whose `testId` matches rings + scrolls. */
const FlashCtx = createContext<string | null>(null);

export type NoteTone = "warning" | "error" | "info" | "success" | "muted";
const NOTE_TONE: Record<NoteTone, string> = {
  warning: "text-[var(--severity-warning-fg)]",
  error: "text-[var(--severity-error-fg)]",
  info: "text-[var(--severity-info-fg)]",
  success: "text-[var(--severity-success-fg)]",
  muted: "text-[var(--text-secondary)]",
};

/**
 * One settings row (style lock S1/S2): label 13px semibold + HelpTip + optional status pill on the
 * left, control on the right, min 32 px. `note` = ONE short line for a consequence or a live state
 * (never a description). `stacked` puts the control under the label (text, lists).
 * See change: redesign-settings-ux-and-onboarding.
 */
export function Row({ label, help, keyName, def, status, note, noteTone = "muted", children, stacked, indent, disabled, testId, onHover, linkOnly }: {
  label: ReactNode;
  help?: ReactNode;
  keyName?: string;
  def?: ReactNode;
  status?: ReactNode;
  note?: ReactNode;
  noteTone?: NoteTone;
  children?: ReactNode;
  stacked?: boolean;
  indent?: boolean;
  disabled?: boolean;
  testId?: string;
  /** Pointer entered (`true`) / left (`false`) the row element itself. */
  onHover?: (hovered: boolean) => void;
  /**
   * Status / link-only row that binds no setting: not a search-index field row (no `data-field-row`).
   * See change: settings-search-coverage (D3).
   */
  linkOnly?: boolean;
}) {
  const tipLabel = typeof label === "string" ? label : "this setting";
  const flash = useContext(FlashCtx);
  const lit = !!testId && flash === testId;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lit) ref.current?.scrollIntoView?.({ block: "center" });
  }, [lit]);
  const head = (
    <div className="min-w-[160px] flex-1">
      <div className="flex min-h-[24px] flex-wrap items-center gap-x-1.5 gap-y-1">
        <span className="text-[13px] font-semibold text-[var(--text-primary)]">{label}</span>
        {(help || keyName) && <HelpTip label={tipLabel} keyName={keyName} def={def}>{help}</HelpTip>}
        {status}
      </div>
      {note && <div data-testid={testId ? `${testId}-note` : undefined} className={`mt-0.5 text-[12px] ${NOTE_TONE[noteTone]}`}>{note}</div>}
    </div>
  );
  return (
    <div
      ref={ref}
      data-testid={testId}
      data-field-row={linkOnly ? undefined : ""}
      role="group"
      aria-label={typeof label === "string" ? label : undefined}
      data-flash={lit ? "true" : undefined}
      onPointerEnter={onHover ? () => onHover(true) : undefined}
      onPointerLeave={onHover ? () => onHover(false) : undefined}
      className={`${indent ? "ml-4 border-l-2 border-[var(--border-secondary)] pl-3" : ""} ${disabled ? "opacity-60" : ""} ${lit ? "rounded-md outline outline-2 outline-offset-2 outline-[var(--accent-primary)] motion-safe:animate-pulse" : ""}`}
    >
      {stacked ? (
        <div className="flex flex-col gap-2">{head}{children}</div>
      ) : (
        <div className="flex min-h-[32px] flex-wrap items-center gap-x-3 gap-y-2">
          {head}
          <div className="ml-auto flex max-w-full shrink-0 items-center gap-2">{children}</div>
        </div>
      )}
    </div>
  );
}
