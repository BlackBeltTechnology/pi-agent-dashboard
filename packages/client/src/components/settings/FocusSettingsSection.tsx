/**
 * Settings › Sessions › Focus — on/off, profile label (Built-in / Custom),
 * `Save current as my focus profile`, `Reset to default`, and per-row profile
 * editing (`Not set` / `Show` / `Hide`) behind a collapsed `Customize profile`
 * disclosure. Focus is an overlay: nothing here edits the normal settings.
 * See change: add-focus-mode-and-card-block-toggles.
 */

import { SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { defaultFocusValue } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import { useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useOfferedCardSections } from "../../lib/session/card-section-meta.js";
import { useFocusActions, useFocusState } from "../../lib/state/CardSectionsContext.js";
import { OverflowMenu, Row, Switch } from "./kit/index.js";

type RowValue = "unset" | "show" | "hide";

export function FocusSettingsSection() {
  const focus = useFocusState();
  const actions = useFocusActions();
  const offered = useOfferedCardSections();
  const ids = offered.map((m) => m.id);
  const detailsRef = useRef<HTMLDetailsElement>(null);
  // The per-row editor stays out of sight until the profile's ⋮ menu asks for it (mock: sessions).
  const [customizing, setCustomizing] = useState(false);

  const rowValue = (id: string): RowValue => {
    const v = focus.profile ? focus.profile.sections?.[id] : defaultFocusValue(id);
    return v === undefined ? "unset" : v ? "show" : "hide";
  };
  // Effective mode, mirroring resolveFolderListMode: built-in → accordion; a custom
  // profile without a mode falls through to the configured one.
  const mode = focus.profile ? (focus.profile.folderListMode ?? focus.configuredListMode) : "accordion";
  const label = i18nT("focus.enable", undefined, "Focus mode");

  // Rows of the Session list section: the switch, the profile (⋮ menu), then the collapsed per-row editor.
  return (
    <div data-testid="focus-settings" className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
      <Row
        label={label}
        testId="sessions-focus"
        help={i18nT("focus.lead", undefined, "A one-click minimal sidebar. It layers a profile over your normal settings and never changes them; turning it off restores everything.")}
      >
        <Switch label={label} testId="focus-settings-switch" checked={focus.enabled} disabled={!actions.canWrite} onChange={() => actions.setEnabled(!focus.enabled)} />
      </Row>
      <Row
        indent
        label={i18nT("focus.profile", undefined, "Focus profile")}
        testId="sessions-focus-profile"
        disabled={!focus.enabled}
        status={
          <SettingsStatusPill tone="neutral" testId="focus-profile-label">
            {focus.custom ? i18nT("focus.profileCustom", undefined, "Custom") : i18nT("focus.profileBuiltin", undefined, "Built-in")}
          </SettingsStatusPill>
        }
      >
        <OverflowMenu
          label={i18nT("focus.profile", undefined, "Focus profile")}
          actions={[
            { label: i18nT("focus.customizeAction", undefined, "Customize profile"), onSelect: () => { setCustomizing(true); if (detailsRef.current) detailsRef.current.open = true; } },
            { label: i18nT("focus.saveCurrent", undefined, "Save current as my profile"), onSelect: () => { if (actions.canWrite) actions.saveCurrent(ids); } },
            { label: i18nT("focus.reset", undefined, "Reset to default"), onSelect: () => { if (actions.canWrite && focus.custom) actions.reset(); } },
          ]}
        />
      </Row>
      <details ref={detailsRef} hidden={!customizing} data-testid="focus-customize" className="!py-0 rounded-lg border border-[var(--border-subtle)]">
        <summary className="focus-ring cursor-pointer px-3 py-2 text-[12px] font-semibold text-[var(--text-secondary)]">
          {i18nT("focus.customize", undefined, "Customize profile")}
        </summary>
        <div className="space-y-2 px-3 pb-3">
          <ProfileRow
            id="folderListMode"
            label={i18nT("focus.folderListMode", undefined, "Folder list")}
            value={mode === "classic" ? "show" : "hide"}
            options={[
              { v: "show", text: i18nT("focus.modeClassic", undefined, "Classic") },
              { v: "hide", text: i18nT("focus.modeAccordion", undefined, "Accordion") },
            ]}
            disabled={!actions.canWrite}
            onChange={(v) => actions.setFolderListMode(v === "show" ? "classic" : "accordion", ids)}
          />
          {offered.map((m) => (
            <ProfileRow
              key={m.id}
              id={m.id}
              label={m.label()}
              value={rowValue(m.id)}
              options={[
                { v: "unset", text: i18nT("focus.notSet", undefined, "Not set") },
                { v: "show", text: i18nT("cardSections.show", undefined, "Show") },
                { v: "hide", text: i18nT("cardSections.hide", undefined, "Hide") },
              ]}
              disabled={!actions.canWrite}
              onChange={(v) => actions.setRow(m.id, v === "unset" ? null : v === "show", ids)}
            />
          ))}
        </div>
      </details>
    </div>
  );
}

function ProfileRow({
  id,
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  options: { v: string; text: string }[];
  disabled: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3" data-testid={`focus-row-${id}`}>
      <span className="text-sm text-[var(--text-secondary)] min-w-0 truncate">{label}</span>
      <fieldset aria-label={label} className="inline-flex rounded-md border border-[var(--border-secondary)] overflow-hidden shrink-0">
        {options.map((o) => (
          <button
            key={o.v}
            type="button"
            aria-pressed={value === o.v}
            disabled={disabled}
            data-testid={`focus-row-${id}-${o.v}`}
            onClick={() => {
              if (value !== o.v) onChange(o.v);
            }}
            className={`px-2 min-h-[26px] text-[11px] border-l first:border-l-0 border-[var(--border-secondary)] focus-ring disabled:opacity-50 ${
              value === o.v ? "bg-blue-600/15 text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-secondary)]"
            }`}
          >
            {o.text}
          </button>
        ))}
      </fieldset>
    </div>
  );
}
