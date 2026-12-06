/**
 * "Also trust this folder in pi" — the per-entry consent checkbox shown in every
 * dialog that creates a mirrorable dashboard-trust entry (worktree-init "Always
 * trust", workflow trust, pin folder, Add Folder, access-grant prompt "always").
 *
 * Pre-set from the source default in `piTrustMirror.sources`; states the
 * consequence plainly: trusting lets EVERY project extension and MCP server in the
 * folder and below — including ones added later — start with pi, which is wider
 * than approving one hook script.
 *
 * See change: mirror-dashboard-trust-to-pi.
 */
import type { MirrorSourceKind } from "@blackbelt-technology/pi-dashboard-shared/pi-trust-mirror-types.js";
import { useEffect, useId, useRef, useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { Switch } from "../settings/kit/Switch.js";
import {
  DEFAULT_PI_TRUST_MIRROR_SETTINGS,
  fetchPiTrustMirrorConfig,
} from "../../lib/pi-trust-mirror/pi-trust-mirror-api.js";

/**
 * Checkbox state seeded from the source default (defaults while the config loads;
 * a change the operator already made is never overwritten by the late fetch).
 */
export function usePiTrustChoice(source: MirrorSourceKind): [boolean, (v: boolean) => void] {
  const [checked, setChecked] = useState<boolean>(DEFAULT_PI_TRUST_MIRROR_SETTINGS.sources[source]);
  const touched = useRef(false);
  useEffect(() => {
    let live = true;
    void fetchPiTrustMirrorConfig().then((cfg) => {
      if (live && !touched.current) setChecked(cfg.sources[source]);
    });
    return () => {
      live = false;
    };
  }, [source]);
  return [
    checked,
    (v) => {
      touched.current = true;
      setChecked(v);
    },
  ];
}

interface Props {
  checked: boolean;
  onChange: (value: boolean) => void;
  testId?: string;
}

export function PiTrustCheckbox({ checked, onChange, testId = "pi-trust-checkbox" }: Props) {
  const id = useId();
  return (
    <div className="flex items-start gap-2 text-xs text-[var(--text-secondary)]" data-testid={`${testId}-wrap`}>
      <input
        id={id}
        type="checkbox"
        data-testid={testId}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5"
      />
      <label htmlFor={id} className="flex flex-col gap-0.5">
        <span className="text-[var(--text-primary)]">
          {i18nT("piTrust.checkbox", undefined, "Also trust this folder in pi")}
        </span>
        <span className="text-[var(--text-tertiary)]" data-testid={`${testId}-consequence`}>
          {i18nT(
            "piTrust.consequence",
            undefined,
            "Lets every project extension and MCP server in this folder and below, including ones added later, start with pi. This is wider than approving one hook script.",
          )}
        </span>
      </label>
    </div>
  );
}

/**
 * "Trust this folder" switch for Add folder / pin: OFF every time it shows (never seeded from config,
 * never remembered). A separate, wider decision than the folder access beside it.
 * See change: redesign-settings-ux-and-onboarding (task 13.4, mock security-prompts frame 2).
 */
export function TrustFolderSwitch({ checked, onChange, testId = "trust-folder" }: Props) {
  return (
    <div className="flex items-start gap-3 text-xs" data-testid={`${testId}-wrap`}>
      <div className="min-w-0 flex-1">
        <div className="text-[13px] font-semibold text-[var(--text-primary)]">{i18nT("piTrust.trustFolder", undefined, "Trust this folder")}</div>
        <p className="text-[var(--text-secondary)]" data-testid={`${testId}-consequence`}>
          {i18nT(
            "piTrust.trustFolderHelp",
            undefined,
            "Starts every extension and MCP server found in this folder and below, including ones added later. This is wider than the access above.",
          )}
        </p>
        <p data-testid={`${testId}-note`} className={checked ? "text-[var(--severity-warning-fg)]" : "text-[var(--text-secondary)]"}>
          {checked
            ? i18nT("piTrust.trustFolderOn", undefined, "pi will run any extension or server in this folder. Turn this on only for code you wrote or reviewed.")
            : i18nT("piTrust.trustFolderOff", undefined, "Off. pi asks before it starts anything it finds here.")}
        </p>
      </div>
      <Switch checked={checked} onChange={onChange} label={i18nT("piTrust.trustFolder", undefined, "Trust this folder")} />
    </div>
  );
}
