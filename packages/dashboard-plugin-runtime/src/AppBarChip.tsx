/**
 * AppBarChip — the button a plugin renders into the `app-bar-status` slot.
 *
 * Same box, glyph and states as the sidebar header's own icon buttons. `label`
 * is the accessible name AND the tooltip; the tone dot and the count are
 * decorative, so whatever they mean must also be in `label`.
 *
 * See change: add-app-bar-status-slot (D3).
 */
import { Icon } from "@mdi/react";
import { type ButtonHTMLAttributes, forwardRef } from "react";
import { HEADER_ICON_BTN, HEADER_ICON_SIZE } from "./header-icon-button.js";

export type AppBarChipTone = "neutral" | "active" | "attention" | "off";

// Literal class strings so Tailwind compiles every variant.
const DOT: Record<AppBarChipTone, string> = {
  neutral: "bg-[var(--severity-success-fg)]",
  active: "bg-[var(--severity-error-fg)]",
  attention: "bg-[var(--severity-warning-fg)]",
  off: "bg-[var(--text-muted)]",
};

export interface AppBarChipProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "type" | "className" | "title" | "aria-label" | "children"> {
  /** Accessible name and tooltip. Must say what `tone` and `count` show. */
  label: string;
  /** Glyph (mdi path). */
  icon: string;
  tone?: AppBarChipTone;
  /** Shown when greater than zero. */
  count?: number;
  testId?: string;
}

export const AppBarChip = forwardRef<HTMLButtonElement, AppBarChipProps>(function AppBarChip(
  { label, icon, tone, count, testId, ...button },
  ref,
) {
  return (
    <button {...button} ref={ref} type="button" className={HEADER_ICON_BTN} aria-label={label} title={label} data-testid={testId}>
      <Icon path={icon} size={HEADER_ICON_SIZE} />
      {count ? (
        <span
          aria-hidden="true"
          className="absolute -right-0.5 -top-0.5 min-w-3.5 rounded-full bg-[var(--accent)] px-0.5 text-center text-[9px] font-semibold leading-3.5 text-[var(--bg-primary)]"
        >
          {count}
        </span>
      ) : null}
      {tone ? (
        <span
          aria-hidden="true"
          data-tone={tone}
          className={`absolute bottom-0.5 right-0.5 size-2 rounded-full ring-2 ring-[var(--bg-secondary)] ${DOT[tone]}`}
        />
      ) : null}
    </button>
  );
});
