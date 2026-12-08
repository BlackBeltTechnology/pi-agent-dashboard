import { useI18n } from "../../../lib/i18n/i18n.js";
import { DialogPortal } from "../../primitives/DialogPortal.js";
import { BTN, BTN_PRIMARY } from "../kit/index.js";

/**
 * Asked when a search result would leave an open page that has unsaved changes:
 * "Save your changes on <Page> first?" with Stay / Discard / Save and go. Discard drops that page's
 * draft only; Save and go runs the Save bar's save, then navigates. Mock: settings-search "unsaved guard".
 * See change: redesign-settings-ux-and-onboarding (task 9.2, test 19.44).
 */
export function SearchGuardDialog({ page, count, saving, onStay, onDiscard, onSave }: {
  page: string;
  count: number;
  saving: boolean;
  onStay: () => void;
  onDiscard: () => void;
  onSave: () => void;
}) {
  const { t } = useI18n();
  return (
    <DialogPortal>
      <div className="fixed inset-0 z-dialog flex items-center justify-center bg-black/50 p-4" onClick={onStay}>
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label={t("settings.searchGuardLabel", undefined, "Unsaved changes")}
          data-testid="search-guard"
          className="w-full max-w-sm rounded-lg border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4 shadow-xl"
          onClick={(e) => e.stopPropagation()}
        >
          <h2 className="text-sm font-semibold text-[var(--text-primary)]">{t("settings.searchGuardTitle", { page }, `Save your changes on ${page} first?`)}</h2>
          <p className="mt-1 text-[13px] text-[var(--text-secondary)]">
            {t("settings.searchGuardBody", { count, page }, `${count} ${count === 1 ? "change" : "changes"} on ${page} ${count === 1 ? "is" : "are"} not saved yet.`)}
          </p>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" data-testid="search-guard-stay" className={BTN} disabled={saving} onClick={onStay}>{t("settings.searchGuardStay", undefined, "Stay")}</button>
            <button type="button" data-testid="search-guard-discard" className={BTN} disabled={saving} onClick={onDiscard}>{t("settings.discard", undefined, "Discard")}</button>
            <button type="button" data-testid="search-guard-save" className={BTN_PRIMARY} disabled={saving} onClick={onSave}>{saving ? t("common.saving", undefined, "Saving...") : t("settings.searchGuardSave", undefined, "Save and go")}</button>
          </div>
        </div>
      </div>
    </DialogPortal>
  );
}
