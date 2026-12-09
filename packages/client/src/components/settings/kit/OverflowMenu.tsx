import { mdiDotsVertical } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useEffect, useRef, useState } from "react";

export interface MenuAction {
  label: string;
  danger?: boolean;
  onSelect?: () => void;
}

/**
 * Overflow menu (⋮): secondary and destructive actions live here, never as row buttons (S5).
 * The trigger is named "More actions for <label>". Esc and an outside press close it.
 * Destructive entries (Remove, Unpair, Uninstall, Reset) should open a confirm dialog from
 * `onSelect` (see `ConfirmDialog`).
 */
export function OverflowMenu({ label, actions }: { label: string; actions: MenuAction[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-label={`More actions for ${label}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        data-testid="settings-overflow-menu"
        className="focus-ring inline-flex size-8 items-center justify-center rounded-md text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-primary)]"
      >
        <Icon path={mdiDotsVertical} size={0.7} aria-hidden />
      </button>
      {open && (
        <span role="menu" aria-label={`Actions for ${label}`} className="absolute right-0 top-full z-40 mt-1 flex min-w-[160px] flex-col rounded-md border border-[var(--border-primary)] bg-[var(--bg-tertiary)] py-1 shadow-lg">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              role="menuitem"
              onClick={() => { setOpen(false); a.onSelect?.(); }}
              className={`min-h-[32px] px-3 text-left text-[13px] hover:bg-[var(--bg-hover)] ${a.danger ? "text-[var(--severity-error-fg)]" : "text-[var(--text-primary)]"}`}
            >
              {a.label}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}
