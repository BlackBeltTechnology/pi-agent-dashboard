import { mdiChevronDown, mdiChevronRight } from "@mdi/js";
import { Icon } from "@mdi/react";
import { type ReactNode, useId, useState } from "react";

/** "Advanced" disclosure at the bottom of a page (S12/P4): collapsed by default, with a count. */
export function Advanced({ children, count, open: initial = false, label = "Advanced", toggleTestId }: {
  children: ReactNode;
  count?: number;
  open?: boolean;
  label?: string;
  /** `data-testid` for the toggle button (none by default). */
  toggleTestId?: string;
}) {
  const [open, setOpen] = useState(initial);
  const panelId = useId();
  return (
    <section className="mb-5 rounded-lg border border-[var(--border-secondary)]" data-testid="settings-advanced" data-block-title={label.trim()}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen(!open)}
        data-testid={toggleTestId}
        className={`focus-ring w-full flex items-center gap-2 min-h-[44px] sm:min-h-[36px] px-3 text-[13px] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] ${open ? "rounded-t-[7px]" : "rounded-[7px]"}`}
      >
        <Icon path={open ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden className="text-[var(--text-secondary)]" />
        {label}
        {count != null && <span className="font-normal text-[var(--text-secondary)]">{count === 1 ? "1 setting" : `${count} settings`}</span>}
      </button>
      {open && (
        <div id={panelId} className="flex flex-col gap-3 border-t border-[var(--border-secondary)] p-3">
          {children}
        </div>
      )}
    </section>
  );
}
