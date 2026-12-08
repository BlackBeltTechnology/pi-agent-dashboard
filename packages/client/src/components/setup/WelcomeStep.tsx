import { SettingsNotice, SettingsStatusPill } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiMonitor, mdiWeb, mdiWifi } from "@mdi/js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { BTN, OptionCard } from "../settings/kit/index.js";
import { type PresetId, TRUST_PRESETS } from "../settings/trust-presets.js";
import { H2, LEAD } from "./setup-ui.js";

const ICON: Record<PresetId, string> = { local: mdiMonitor, phone: mdiWifi, anywhere: mdiWeb };

/**
 * Welcome: "How will you use pi dashboard?" — the same three trust presets as Security & access ›
 * Overview (one copy source). Continue (in the flow footer) writes the pick only when it differs.
 * See change: redesign-settings-ux-and-onboarding (task 17.2, 17.5, 17.6).
 */
export function WelcomeStep({ preset, onPick, signInNotice, restartNote, onSetUpSignIn }: {
  preset: PresetId;
  onPick: (p: PresetId) => void;
  /** "From anywhere" was saved without sign-in: the tunnel stays off. */
  signInNotice: boolean;
  /** The preset changed `bindHost`: it applies on restart. */
  restartNote: boolean;
  onSetUpSignIn: () => void;
}) {
  return (
    <div data-testid="setup-welcome">
      <h1 className={H2}>{i18nT("setup.welcomeStep.howWillYouUsePi", undefined, "How will you use pi dashboard?")}</h1>
      <p className={LEAD}>{i18nT("setup.welcomeStep.youCanChangeThisLater", undefined, "You can change this later in Settings.")}</p>
      <div role="radiogroup" aria-label={i18nT("setup.welcomeStep.howWillYouUsePi", undefined, "How will you use pi dashboard?")} className="mt-4 flex flex-col gap-2">
        {TRUST_PRESETS.map((p) => (
          <OptionCard
            key={p.id}
            testId={`setup-preset-${p.id}`}
            selected={preset === p.id}
            onSelect={() => onPick(p.id)}
            icon={ICON[p.id]}
            title={p.title}
            summary={p.summary}
            badge={p.id === "local" ? <SettingsStatusPill tone="success">{i18nT("setup.welcomeStep.recommended", undefined, "Recommended")}</SettingsStatusPill> : undefined}
            details={<ul className="list-disc pl-4">{p.changes.map((c) => <li key={c}>{c}</li>)}</ul>}
          />
        ))}
      </div>
      {signInNotice && <SignInNotice onSetUpSignIn={onSetUpSignIn} />}
      {restartNote && (
        <div className="mt-3">
          <SettingsNotice tone="warning" testId="setup-restart-note">{i18nT("setup.welcomeStep.savedTheListenAddressChanges", undefined, "Saved. The listen address changes on restart.")}</SettingsNotice>
        </div>
      )}
    </div>
  );
}

/** "From anywhere" without sign-in: tunnel stays off; the button goes to Remote access. */
export function SignInNotice({ onSetUpSignIn }: { onSetUpSignIn: () => void }) {
  return (
    <div className="mt-3">
      <SettingsNotice
        tone="warning"
        testId="setup-tunnel-off"
        actions={<button type="button" className={BTN} data-testid="setup-open-remote" onClick={onSetUpSignIn}>Set up sign-in</button>}
      >
        Set up sign-in first. It is in Security &amp; access › Remote access.
      </SettingsNotice>
    </div>
  );
}
