/**
 * Settings › Sessions › Focus mode: the on/off switch and a link to the Focus profile editor (the
 * Focus mode tab of Settings › Workspace › Session cards). Focus is an overlay: nothing here edits
 * the normal settings. See changes: add-focus-mode-and-card-block-toggles, settings-fixes-r2 (D7).
 */

import { useLocation } from "wouter";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useFocusActions, useFocusState } from "../../lib/state/CardSectionsContext.js";
import { BTN, Row, Switch } from "./kit/index.js";

export function FocusSettingsSection() {
  const focus = useFocusState();
  const actions = useFocusActions();
  const [, navigate] = useLocation();
  const label = i18nT("focus.enable", undefined, "Focus mode");

  return (
    <div data-testid="focus-settings" className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
      <Row
        label={label}
        testId="sessions-focus"
        help={i18nT("focus.lead", undefined, "A one-click minimal sidebar. It layers a profile over your normal settings and never changes them; turning it off restores everything.")}
      >
        <Switch label={label} testId="focus-settings-switch" checked={focus.enabled} disabled={!actions.canWrite} onChange={() => actions.setEnabled(!focus.enabled)} />
      </Row>
      <Row indent label={i18nT("focus.profile", undefined, "Focus profile")} testId="sessions-focus-profile">
        <button type="button" className={BTN} data-testid="focus-edit-profile" onClick={() => navigate("/settings/session-cards?view=focus")}>
          {i18nT("focus.editProfile", undefined, "Edit Focus profile")}
        </button>
      </Row>
    </div>
  );
}
