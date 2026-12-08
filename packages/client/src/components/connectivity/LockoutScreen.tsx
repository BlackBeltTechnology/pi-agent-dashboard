/**
 * Full-page lockout shown while this browser lacks local proof (`/api/health` `localProof` =
 * `required` | `expired`). One command, one Copy button, a reason one tap away. It unlocks itself:
 * the shell keeps probing `/api/health` (every 2 s) and unmounts this screen once proof arrives; a
 * bare loopback request without proof never unlocks it. When proof arrives it first says
 * "Unlocked. Opening setup…" (`unlocked`), then the app loads without a reload.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; mock 2026-12-01-settings-security-prompts).
 */
import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiChevronDown, mdiChevronRight, mdiContentCopy, mdiLoading, mdiLock } from "@mdi/js";
import { Icon } from "@mdi/react";
import { useState } from "react";
import { LOCAL_PROOF_COMMAND } from "../../hooks/useNetworkDenied.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { copyText } from "../../lib/util/clipboard.js";
import { BTN } from "../settings/kit/index.js";

export function LockoutScreen({ expired = false, unlocked = false }: { expired?: boolean; unlocked?: boolean }) {
  const [why, setWhy] = useState(false);
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex h-[100dvh] items-center justify-center overflow-y-auto bg-[var(--bg-primary)] p-6 text-[var(--text-primary)]" data-testid="lockout">
      <div className="w-full max-w-[520px]">
        <div className="mb-4 flex size-12 items-center justify-center rounded-full bg-[var(--bg-tertiary)] text-[var(--accent-primary)]"><Icon path={mdiLock} size={1} aria-hidden /></div>
        <h1 className="text-xl font-semibold">{i18nT("ui.lockoutScreen.openTheDashboardOnThis", undefined, "Open the dashboard on this computer")}</h1>
        <p className="mt-1 text-[13px] text-[var(--text-secondary)]">{i18nT("ui.lockoutScreen.runThisOnceInA", undefined, "Run this once in a terminal on the computer where pi runs.")}</p>
        {expired && <div className="mt-4"><SettingsNotice tone="warning" testId="lock-expired">{i18nT("ui.lockoutScreen.yourAccessExpiredRunThe", undefined, "Your access expired. Run the command again.")}</SettingsNotice></div>}
        <div className="mt-4 rounded-xl border border-[var(--border-secondary)] bg-[var(--bg-secondary)] p-4">
          <div className="flex items-center gap-3">
            <code data-testid="lock-command" className="min-w-0 flex-1 select-all rounded-md bg-[var(--bg-primary)] px-3 py-2.5 font-mono text-[14px]">{LOCAL_PROOF_COMMAND}</code>
            <button type="button" data-testid="lock-copy" onClick={() => { void copyText(LOCAL_PROOF_COMMAND).then(setCopied); }}
              className={`${BTN} min-h-[44px] cursor-pointer sm:min-h-[32px]`}>
              <Icon path={mdiContentCopy} size={0.6} aria-hidden />{copied ? "Copied" : "Copy command"}
            </button>
          </div>
          <p data-testid="lock-other-browser" className="mt-3 text-[13px] text-[var(--text-secondary)]">Opened in another browser? Run the command, then paste the one-time link it prints into this browser.</p>
          <div role="status" data-testid="lock-wait" className="mt-4 flex items-center gap-2 text-[13px] text-[var(--text-secondary)]">
            <Icon path={mdiLoading} size={0.7} aria-hidden className="animate-spin motion-reduce:animate-none" />
            {unlocked ? "Unlocked. Opening setup…" : "Waiting. This page opens as soon as you run it."}
          </div>
        </div>
        <div className="mt-3">
          <button type="button" aria-expanded={why} data-testid="lock-why" onClick={() => setWhy(!why)} className="focus-ring inline-flex min-h-[32px] items-center gap-1 rounded text-[13px] font-semibold">
            <Icon path={why ? mdiChevronDown : mdiChevronRight} size={0.6} aria-hidden />Why do I need this?
          </button>
          {why && <p data-testid="lock-why-body" className="mt-1 text-[13px] text-[var(--text-secondary)]">pi can read and change your files. A program or web page on this computer could try to control it through this port. The command proves you are at this computer, so only this browser gets in.</p>}
        </div>
      </div>
    </div>
  );
}
