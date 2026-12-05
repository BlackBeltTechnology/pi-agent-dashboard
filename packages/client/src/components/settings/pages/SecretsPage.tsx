// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { DEFAULT_SUDO_CREDENTIAL_PROMPT } from "@blackbelt-technology/pi-dashboard-shared/sudo-credential.js";
import { Suspense } from "react";
import { SudoCredentialSection } from "../SudoCredentialSection.js";
import { VaultSection } from "./lazy-parts.js";
import { useConfigPage } from "./page-context.js";

export function SecretsPage() {
  const { config, update } = useConfigPage();
  return (
    <>
      <Suspense fallback={null}>
        <VaultSection />
      </Suspense>
                <SudoCredentialSection
                  value={config.sudoCredentialPrompt ?? DEFAULT_SUDO_CREDENTIAL_PROMPT}
                  onChange={(next) => update((c) => { c.sudoCredentialPrompt = next; })}
                />
    </>
  );
}
