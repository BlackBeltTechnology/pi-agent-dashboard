// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { useI18n } from "../../../lib/i18n/i18n.js";
import { ProviderAuthSection } from "../ProviderAuthSection.js";
import { useSettingsPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function ProvidersPage() {
  const { t } = useI18n();
  const { refetchCatalogue } = useSettingsPage();
  return (
    <>
                <Section title={t("settings.providerAuth", undefined, "Provider Authentication")}>
                  <ProviderAuthSection onCredentialsChanged={refetchCatalogue} />
                </Section>
    </>
  );
}
