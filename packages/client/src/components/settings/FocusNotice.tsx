/**
 * Notice shown above the rows of the Session cards page (Normal tab, Folder settings) while Focus mode
 * is on: those rows edit the user's NORMAL setup, which Focus currently overrides. `onEditProfile`
 * (global page only) adds an `Edit Focus profile` action that opens the Focus mode tab.
 * See changes: add-focus-mode-and-card-block-toggles, settings-fixes-r2 (D7).
 */
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useFocusActions, useFocusState } from "../../lib/state/CardSectionsContext.js";

export function FocusNotice({ onEditProfile }: { onEditProfile?: () => void } = {}) {
  const focus = useFocusState();
  const actions = useFocusActions();
  if (!focus.enabled) return null;
  return (
    <div
      role="status"
      data-testid="focus-notice"
      className="flex items-center gap-3 px-3 py-2.5 mb-4 rounded-lg border border-[var(--severity-warning-border)] bg-[var(--severity-warning-bg)] text-[var(--severity-warning-fg)]"
    >
      <span className="flex-1 text-xs">
        {i18nT(
          "focus.noticeText",
          undefined,
          "Focus is on. This page shows your normal settings; Focus currently overrides them.",
        )}
      </span>
      {onEditProfile && (
        <button
          type="button"
          data-testid="focus-notice-edit"
          onClick={onEditProfile}
          className="text-xs px-2.5 py-1 rounded border border-current hover:opacity-80 focus-ring"
        >
          {i18nT("focus.editProfile", undefined, "Edit Focus profile")}
        </button>
      )}
      <button
        type="button"
        data-testid="focus-notice-off"
        disabled={!actions.canWrite}
        onClick={() => actions.setEnabled(false)}
        className="text-xs px-2.5 py-1 rounded border border-current hover:opacity-80 disabled:opacity-50 focus-ring"
      >
        {i18nT("focus.turnOff", undefined, "Turn off Focus")}
      </button>
    </div>
  );
}
