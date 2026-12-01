/**
 * One pane of the provider dialog: a titled `Dialog` with the footer's Back
 * (or `backLabel`, e.g. Cancel on the edit main pane) beside the pane's action.
 * Extracted from `ProviderAddDialog.tsx` so the Add and Edit dialogs navigate
 * the same way.
 *
 * See change: add-provider-advanced-settings (D1).
 */

import { Dialog } from "@blackbelt-technology/pi-dashboard-client-utils/Dialog";
import type React from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";

export function PaneShell({ title, onBack, onClose, children, footer, backLabel, size = "sm" }: {
  title: string;
  onBack: () => void;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  backLabel?: string;
  size?: "sm" | "md";
}) {
  return (
    <Dialog open onClose={onClose} title={title} size={size}>
      {children}
      <div className="flex justify-end gap-2 pt-3">
        <button type="button" data-testid="pane-back" onClick={onBack} className="px-3 py-1.5 text-xs rounded bg-[var(--bg-tertiary)] hover:bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-secondary)]">
          {backLabel ?? i18nT("common.back", undefined, "Back")}
        </button>
        {footer}
      </div>
    </Dialog>
  );
}
