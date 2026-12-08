import { mdiCheckCircle, mdiFolderOutline } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { TrustFolderSwitch } from "../access-grant/PiTrustCheckbox.js";
import { BTN, BTN_PRIMARY, Row } from "../settings/kit/index.js";
import { PinDirectoryDialog } from "../workspace/PinDirectoryDialog.js";
import { CARD, H2, LEAD, OK_TEXT } from "./setup-ui.js";
import type { SetupState } from "./useSetupState.js";

/**
 * Project folder: choose a folder, add it as a working folder (no access grant: pi asks through the
 * normal prompt later). "Trust this folder" is the Add folder dialog's switch, off every time, and
 * Add folder is its write path (`pin_directory` with `piTrust`).
 * See change: redesign-settings-ux-and-onboarding (task 17.2).
 */
export function FolderStep({ state, onNotNow, onAdded }: { state: SetupState; onNotNow: () => void; onAdded: (path: string, trust: boolean) => void }) {
  const { env } = state;
  const [path, setPath] = useState<string | null>(null);
  const [trust, setTrust] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const existing = env.pinned[0];

  return (
    <div data-testid="setup-folder">
      <h1 className={H2}>{i18nT("setup.folderStep.chooseYourProjectFolder", undefined, "Choose your project folder")}</h1>
      <p className={LEAD}>{i18nT("setup.folderStep.youCanAddMoreFolders", undefined, "You can add more folders later.")}</p>
      <div className={`${CARD} mt-4`}>
        <div className="flex items-center gap-3">
          <Icon path={mdiFolderOutline} size={0.9} aria-hidden className="shrink-0 text-[var(--text-secondary)]" />
          <div className="min-w-0 flex-1">
            <div className="truncate font-mono text-[13px] text-[var(--text-primary)]" data-testid="setup-folder-path">{path ?? existing ?? "No folder chosen yet"}</div>
          </div>
          <button type="button" className={BTN} data-testid="setup-choose-folder" onClick={() => setPicking(true)}>{path || existing ? "Change…" : "Choose folder…"}</button>
        </div>
      </div>
      {picking && <PinDirectoryDialog onPin={(p) => { setPath(p); setAdded(null); setPicking(false); }} onCancel={() => setPicking(false)} />}
      <div className={`${CARD} mt-3`} data-testid="setup-access">
        <Row
          label={path ? `Add ${path} as a working folder?` : "Add a working folder?"}
          help="pi asks through the normal access prompt the first time it needs access."
        />
        <div className="mt-3 flex flex-wrap items-center gap-3">
          {added ? (
            <span role="status" data-testid="setup-allowed" className={OK_TEXT}><Icon path={mdiCheckCircle} size={0.7} aria-hidden />Added {added}</span>
          ) : (
            <>
              <button
                type="button"
                data-testid="setup-add-folder"
                disabled={!path}
                className={`${BTN_PRIMARY} disabled:opacity-50`}
                onClick={() => { if (!path) return; env.pinFolder?.(path, trust); setAdded(path); onAdded(path, trust); }}
              >
                Add folder
              </button>
              <button type="button" className={BTN} onClick={onNotNow} data-testid="setup-not-now">{i18nT("setup.folderStep.notNow", undefined, "Not now")}</button>
            </>
          )}
          {!added && existing && !path && (
            <span role="status" data-testid="setup-already-added" className={OK_TEXT}><Icon path={mdiCheckCircle} size={0.7} aria-hidden />{existing} is already added.</span>
          )}
        </div>
      </div>
      <div className={`${CARD} mt-3`}>
        <span data-testid="setup-trust-ext" className="block"><TrustFolderSwitch checked={trust} onChange={setTrust} testId="setup-trust" /></span>
      </div>
      <p className="mt-3 text-[12px] text-[var(--text-secondary)]">{i18nT("setup.folderStep.noSetupScriptInThis", undefined, "No setup script in this folder, nothing else to approve.")}</p>
    </div>
  );
}
