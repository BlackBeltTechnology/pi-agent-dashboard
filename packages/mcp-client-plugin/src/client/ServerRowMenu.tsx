/**
 * mcp-client · the ⋮ menu of a Pi-global server row and its "Remove <name>?" confirm.
 *
 * Entity-list pattern of the add-on settings pages: Edit / Stop (Start when stopped) / Remove, Remove
 * always asks first and Cancel changes nothing. Local to the plugin (plugins cannot import the core kit).
 * No Restart: the mcp API has no restart call, so a running row offers Stop instead.
 *
 * See change: redesign-settings-ux-and-onboarding (task 15.1; 19.123 / AE123).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BTN } from "./settings-ui.js";

const ITEM = "focus-ring px-3 min-h-11 sm:min-h-8 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-hover)]";

export function ServerRowMenu({
  name,
  enabled,
  busy,
  onEdit,
  onToggle,
  onRemove,
}: {
  name: string;
  enabled: boolean;
  busy: boolean;
  onEdit: () => void;
  onToggle: (next: boolean) => void;
  onRemove: () => void;
}): React.ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", out);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", out);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <span ref={ref} className="relative inline-flex">
      <button
        type="button"
        aria-label={`More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        data-testid={`mcp-server-menu-${name}`}
        onClick={() => setOpen((o) => !o)}
        className={`${BTN} min-w-11 sm:min-w-0`}
      >
        ⋮
      </button>
      {open && (
        <span
          role="menu"
          aria-label={`Actions for ${name}`}
          className="absolute right-0 top-full z-10 mt-1 flex min-w-40 flex-col rounded border border-[var(--border-secondary)] bg-[var(--bg-secondary)] py-1 text-left"
        >
          <button type="button" role="menuitem" data-testid={`mcp-server-action-${name}`} onClick={pick(onEdit)} className={ITEM}>
            {t("mcpMenuEdit", undefined, "Edit")}
          </button>
          <button type="button" role="menuitem" disabled={busy} data-testid={`mcp-server-startstop-${name}`} onClick={pick(() => onToggle(!enabled))} className={ITEM}>
            {enabled ? t("mcpMenuStop", undefined, "Stop") : t("mcpMenuStart", undefined, "Start")}
          </button>
          <button type="button" role="menuitem" data-testid={`mcp-server-remove-${name}`} onClick={pick(onRemove)} className={`${ITEM} text-[var(--severity-error-fg)]`}>
            {t("mcpMenuRemove", undefined, "Remove")}
          </button>
        </span>
      )}
    </span>
  );
}

/** "Remove <name>?": Cancel is focused first and does nothing; Esc and the backdrop cancel. */
export function ConfirmRemoveServer({ name, onCancel, onConfirm }: { name: string; onCancel: () => void; onConfirm: () => void }): React.ReactElement {
  const t = useT();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const esc = (e: KeyboardEvent): void => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onCancel]);
  const title = t("mcpRemoveTitle", { name }, `Remove ${name}?`);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        data-testid={`mcp-remove-dialog-${name}`}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4"
      >
        <h2 className="m-0 text-base font-semibold text-[var(--text-primary)]">{title}</h2>
        <p className="mt-1 mb-4 text-[13px] text-[var(--text-secondary)]">
          {t("mcpRemoveBody", undefined, "pi can no longer use its tools. You can add it again later.")}
        </p>
        <div className="flex justify-end gap-2">
          <button ref={cancelRef} type="button" className={BTN} onClick={onCancel}>
            {t("mcpRemoveCancel", undefined, "Cancel")}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="focus-ring inline-flex items-center min-h-8 px-3 rounded-md text-[13px] font-semibold border border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)]"
          >
            {t("mcpRemoveConfirm", undefined, "Remove")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
