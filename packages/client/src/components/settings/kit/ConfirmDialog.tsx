import { type ReactNode, useEffect, useId, useRef } from "react";
import { DialogPortal } from "../../primitives/DialogPortal.js";
import { BTN } from "./styles.js";

/**
 * Confirm dialog for destructive entity actions (Remove, Unpair, Uninstall, Reset; issue #1216).
 * Opened from an `OverflowMenu` entry: the title names the item ("Unpair Dana's iPhone 15?"), the
 * body says what happens, Cancel is focused first and does nothing. Esc and the backdrop cancel.
 * The action itself commits at once on confirm and never opens the Save bar.
 */
export function ConfirmDialog({ title, body, confirmLabel, cancelLabel = "Cancel", danger = true, onConfirm, onCancel, testId = "settings-confirm-dialog" }: {
  title: string;
  body?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  testId?: string;
}) {
  const titleId = useId();
  const bodyId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onCancel]);
  return (
    <DialogPortal>
      <div className="fixed inset-0 z-dialog flex items-center justify-center bg-black/50 p-4" onClick={onCancel}>
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={body ? bodyId : undefined}
          data-testid={testId}
          className="w-full max-w-sm rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-5 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 id={titleId} className="text-base font-semibold text-[var(--text-primary)] mb-1">{title}</h2>
          {body && <p id={bodyId} className="text-sm text-[var(--text-secondary)] mb-4">{body}</p>}
          <div className="flex items-center justify-end gap-2">
            <button ref={cancelRef} type="button" className={BTN} onClick={onCancel} data-testid={`${testId}-cancel`}>{cancelLabel}</button>
            <button
              type="button"
              onClick={onConfirm}
              data-testid={`${testId}-confirm`}
              className={`focus-ring inline-flex items-center min-h-[32px] px-3 rounded-md text-[13px] font-semibold border ${danger ? "border-[var(--severity-error-border)] bg-[var(--severity-error-bg)] text-[var(--severity-error-fg)] hover:opacity-90" : "border-[var(--accent-solid)] bg-[var(--accent-solid)] text-white"}`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </DialogPortal>
  );
}
