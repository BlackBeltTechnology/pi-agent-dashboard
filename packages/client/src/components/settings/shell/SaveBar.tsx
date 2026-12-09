import { mdiAlertCircle, mdiCheckCircle, mdiRestart } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { BTN, BTN_PRIMARY } from "../kit/index.js";
import type { SaveOutcome } from "../settings-controller.js";

export interface SaveBarPageEntry {
  page: string;
  label: string;
  to: string;
}

/**
 * The Save bar (one save contract, ui-plan §4): hidden when clean; dirty = "<n> unsaved changes ·
 * Discard · Save"; saving; "Saved" + check (2 s); "Saved · Restart now" when a change needs a
 * restart; error = reason + Discard + Retry (the draft and the count are kept). While any field or
 * editor is invalid, Save is disabled and the bar names the blocking field.
 * See change: redesign-settings-ux-and-onboarding (task 8.7).
 */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one bar, four states
export function SaveBar({ isDirty, unsavedCount, outcome, saving, restarting, invalidReasons, pages, saveLabel, onSave, onDiscard, onRestart, onNavigate }: {
  isDirty: boolean;
  unsavedCount: number;
  outcome: SaveOutcome;
  saving: boolean;
  restarting: boolean;
  invalidReasons: string[];
  pages: SaveBarPageEntry[];
  /** Action label while dirty (a lone dirty plugin source's `saveLabel`, e.g. "Save and reindex"); default "Save". */
  saveLabel?: string;
  onSave: () => void;
  onDiscard: () => void;
  onRestart: () => void;
  onNavigate: (to: string) => void;
}) {
  const { t } = useI18n();
  const invalid = invalidReasons.length > 0;
  const wrap = "shrink-0 flex flex-wrap items-center gap-3 px-4 py-2.5 border-t border-[var(--border-primary)] bg-[var(--bg-secondary)]";

  const count = (
    <span className="flex items-center gap-2 text-[13px] text-[var(--text-primary)]">
      <span data-testid="unsaved-count" aria-hidden className="h-2 w-2 rounded-full bg-[var(--severity-warning-fg)]" />
      {unsavedCount} {unsavedCount === 1 ? t("settings.unsavedOne", undefined, "unsaved change") : t("settings.unsavedMany", undefined, "unsaved changes")}
    </span>
  );
  const chips = (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="save-bar-pages">
      {pages.map((e) => (
        <button
          key={e.page}
          type="button"
          onClick={() => onNavigate(e.to)}
          data-testid={`save-bar-page-${e.page}`}
          className="focus-ring px-2 py-0.5 rounded text-[11px] text-[var(--text-secondary)] bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-hover)]"
        >
          {e.label}
        </button>
      ))}
    </div>
  );
  const isSaving = saving || outcome.kind === "saving";
  if (isSaving || isDirty || invalid || outcome.kind === "error") {
    // One layout for dirty / saving / error, so the Save button keeps its identity while a save is in flight.
    const mode = isSaving ? "saving" : outcome.kind === "error" ? "error" : "dirty";
    return (
      <div data-testid="settings-save-bar" data-state={mode} className={wrap}>
        {count}
        {mode === "saving" && (
          <span role="status" data-testid="settings-saving" className="flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)]">
            <span aria-hidden className="size-3 rounded-full border-2 border-[var(--border-strong)] border-t-[var(--accent-primary)] motion-safe:animate-spin" />
            {t("common.saving", undefined, "Saving…")}
          </span>
        )}
        {mode === "error" && outcome.kind === "error" && (
          <span role="alert" data-testid="settings-save-error" className="flex items-center gap-1.5 text-[13px] text-[var(--severity-error-fg)]">
            <Icon path={mdiAlertCircle} size={0.6} aria-hidden /> {t("settings.saveFailed", undefined, "Couldn't save.")} {outcome.reason}
          </span>
        )}
        {mode === "dirty" && invalid && (
          <span data-testid="settings-save-invalid" className="text-[12px] text-[var(--severity-error-fg)]">
            {invalidReasons.some((r) => r.startsWith("Fix ")) ? null : `${t("settings.fixToSave", undefined, "Fix to save:")} `}{invalidReasons.join(", ")}
          </span>
        )}
        {chips}
        <span className="flex-1" />
        <button type="button" className={`${BTN} disabled:opacity-50`} onClick={onDiscard} disabled={mode === "saving"} data-testid="discard-btn">
          {t("settings.discard", undefined, "Discard")}
        </button>
        <button
          type="button"
          className={`${BTN_PRIMARY} disabled:opacity-50`}
          onClick={onSave}
          disabled={mode === "saving" || restarting || invalid}
          data-testid={mode === "error" ? "save-retry-btn" : "save-btn"}
        >
          {mode === "saving" ? t("common.saving", undefined, "Saving…") : mode === "error" ? t("settings.retry", undefined, "Retry") : (saveLabel ?? t("common.save", undefined, "Save"))}
        </button>
      </div>
    );
  }

  if (outcome.kind === "saved") {
    return (
      <div data-testid="settings-save-bar" data-state="saved" className={wrap}>
        <span role="status" data-testid="settings-saved" className="flex items-center gap-1.5 text-[13px] text-[var(--severity-success-fg)]">
          <Icon path={mdiCheckCircle} size={0.6} aria-hidden /> {t("settings.savedShort", undefined, "Saved")}
        </span>
      </div>
    );
  }
  if (outcome.kind === "restart") {
    return (
      <div data-testid="settings-save-bar" data-state="restart" className={wrap}>
        <span role="status" data-testid="settings-saved-restart" className="flex items-center gap-1.5 text-[13px] text-[var(--text-primary)]">
          <Icon path={mdiCheckCircle} size={0.6} aria-hidden className="text-[var(--severity-success-fg)]" />
          {t("settings.savedRestart", undefined, "Saved. Restart to apply.")}
        </span>
        <span className="flex-1" />
        <button type="button" className={BTN} onClick={onRestart} disabled={restarting} data-testid="save-restart-now">
          <Icon path={mdiRestart} size={0.55} aria-hidden />
          {t("settings.restartNow", undefined, "Restart now")}
        </button>
      </div>
    );
  }
  return null;
}
