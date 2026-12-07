/**
 * Settings › Security & access › Secrets: the vault, and how long sudo is remembered (one bounded
 * select, never longer than 1 hour, `sudoCredentialPrompt.cacheMinutes`).
 * See change: redesign-settings-ux-and-onboarding (task 13.3, mock 2026-12-01-settings-secrets).
 */
import { clampSudoCacheMinutes, clampSudoTimeoutMs, DEFAULT_SUDO_CREDENTIAL_PROMPT } from "@blackbelt-technology/pi-dashboard-shared/sudo-credential.js";
import { Suspense } from "react";
import { t as i18nT } from "../../../lib/i18n/i18n.js";
import { Advanced, CONTROL, Row, Section } from "../kit/index.js";
import { Switch } from "../kit/Switch.js";
import { VaultSection } from "./lazy-parts.js";
import { useConfigPage } from "./page-context.js";

const label = (m: number) => (m === 0 ? "Ask every time" : m === 60 ? "1 hour" : `${m} minutes`);
const SUDO_CHOICES = [0, 5, 15, 30, 60];

export function SecretsPage() {
  const { config, update } = useConfigPage();
  const prompt = config.sudoCredentialPrompt ?? DEFAULT_SUDO_CREDENTIAL_PROMPT;
  const minutes = clampSudoCacheMinutes(prompt.cacheMinutes);
  // A stored in-between value (say 10) stays selectable so the select never misreports it.
  const choices = SUDO_CHOICES.includes(minutes) ? SUDO_CHOICES : [...SUDO_CHOICES, minutes].sort((a, b) => a - b);
  return (
    <>
      <Suspense fallback={null}>
        <VaultSection />
      </Suspense>
      <Section title={i18nT("settings.secretsPage.sudo", undefined, "Sudo")} testId="sudo">
        <Row
          label="Remember sudo for"
          keyName="sudoCredentialPrompt.cacheMinutes"
          def="5 min"
          testId="sudo-grace"
          help="After you enter your password once, the dashboard reuses it for this long, 1 hour at most. Choose Ask every time to be asked on each use."
          note={minutes === 0 ? undefined : `Next prompt after ${label(minutes)}.`}
        >
          <select
            aria-label={i18nT("settings.secretsPage.rememberSudoFor", undefined, "Remember sudo for")}
            data-testid="sudo-credential-cache-minutes"
            className={`${CONTROL} w-44`}
            value={minutes}
            onChange={(e) => update((c) => { c.sudoCredentialPrompt = { ...prompt, cacheMinutes: clampSudoCacheMinutes(Number(e.target.value)) }; })}
          >
            {choices.map((m) => <option key={m} value={m}>{label(m)}</option>)}
          </select>
        </Row>
      </Section>
      <Advanced count={2}>
        <Row label="Ask for sudo passwords in the dashboard" keyName="sudoCredentialPrompt.enabled" testId="sudo-enabled"
          help="When a command needs sudo, ask here instead of failing. Turn off to let those commands fail.">
          <Switch label="Ask for sudo passwords in the dashboard" checked={prompt.enabled}
            onChange={(v) => update((c) => { c.sudoCredentialPrompt = { ...prompt, enabled: v }; })} />
        </Row>
        <Row label="Answer within (seconds)" keyName="sudoCredentialPrompt.timeoutMs" testId="sudo-timeout"
          help="5 to 600 seconds. No answer in time fails that sudo call without blocking later prompts.">
          <input aria-label={i18nT("settings.secretsPage.answerWithinSeconds", undefined, "Answer within (seconds)")} inputMode="numeric" className={`${CONTROL} w-24`} data-testid="sudo-credential-timeout"
            value={String(Math.round(prompt.timeoutMs / 1000))}
            onChange={(e) => update((c) => { c.sudoCredentialPrompt = { ...prompt, timeoutMs: clampSudoTimeoutMs(Number(e.target.value) * 1000) }; })} />
        </Row>
      </Advanced>
    </>
  );
}
