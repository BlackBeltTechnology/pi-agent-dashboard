// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { useI18n } from "../../../lib/i18n/i18n.js";
import { DialogPortal } from "../../primitives/DialogPortal.js";


// ─── Sub-components ───────────────────────────────────────────────────────────

// Unsaved-changes confirm dialog shown when navigating away from a dirty
// panel. Offers Save / Discard / Cancel. See change: unify-settings-save-contract.
export function UnsavedChangesDialog({ saving, onSave, onDiscard, onCancel }: {
  saving: boolean;
  onSave: () => void;
  onDiscard: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <DialogPortal>
      <div
        className="fixed inset-0 z-dialog flex items-center justify-center bg-black/50 p-4"
        onClick={onCancel}
      >
        <div
          data-testid="unsaved-changes-dialog"
          className="w-full max-w-sm rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-5 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 className="text-base font-semibold text-[var(--text-primary)] mb-1">
            {t("settings.unsavedTitle", undefined, "Unsaved changes")}
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mb-4">
            {t("settings.unsavedBody", undefined, "You have unsaved settings changes. Save them before leaving?")}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              data-testid="unsaved-cancel"
              onClick={onCancel}
              disabled={saving}
              className="px-3 py-1.5 rounded text-sm font-medium text-[var(--text-secondary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-tertiary)] disabled:opacity-50"
            >
              {t("settings.keepEditing", undefined, "Cancel")}
            </button>
            <button
              type="button"
              data-testid="unsaved-discard"
              onClick={onDiscard}
              disabled={saving}
              className="px-3 py-1.5 rounded text-sm font-medium text-[var(--accent-red-text)] border border-[var(--severity-error-border)] hover:bg-[var(--severity-error-bg)] disabled:opacity-50"
            >
              {t("settings.discard", undefined, "Discard")}
            </button>
            <button
              type="button"
              data-testid="unsaved-save"
              onClick={onSave}
              disabled={saving}
              className="px-3 py-1.5 rounded bg-[var(--accent-blue)] hover:opacity-90 text-white text-sm font-medium disabled:opacity-50"
            >
              {saving ? t("common.saving", undefined, "Saving...") : t("settings.saveChanges", undefined, "Save changes")}
            </button>
          </div>
        </div>
      </div>
    </DialogPortal>
  );
}
