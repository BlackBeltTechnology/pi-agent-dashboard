// Models › Model proxy: share connected models with other apps. See change: redesign-settings-ux-and-onboarding (task 10.4).
import { useI18n } from "../../../lib/i18n/i18n.js";
import { Section } from "../kit/index.js";
import { ModelProxySection } from "../ModelProxySection.js";
import { useConfigPage } from "./page-context.js";

export function ModelProxyPage() {
  const { t } = useI18n();
  const { catalogueModels, config, update } = useConfigPage();
  return (
    <Section title={t("settings.proxySharing", undefined, "Sharing")} testId="model-proxy-card">
      <ModelProxySection
        config={config.modelProxy ?? {}}
        onChange={(patch) => update((c) => { c.modelProxy = { ...c.modelProxy, ...patch }; })}
        availableModels={catalogueModels}
      />
    </Section>
  );
}
