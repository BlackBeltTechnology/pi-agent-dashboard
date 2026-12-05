// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { useI18n } from "../../../lib/i18n/i18n.js";
import { ModelProxySection } from "../ModelProxySection.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function ModelProxyPage() {
  const { t } = useI18n();
  const { catalogueModels, config, update } = useConfigPage();
  return (
    <>
                <Section title={t("settings.apiProxy", undefined, "API Proxy")}>
                  <ModelProxySection
                    config={config.modelProxy ?? {}}
                    onChange={(patch) => update((c) => { c.modelProxy = { ...c.modelProxy, ...patch }; })}
                    availableModels={catalogueModels}
                  />
                </Section>
    </>
  );
}
