/**
 * Specimen renderer: the Settings ▸ Models ▸ Providers "Connected" list (`ProviderAuthSection`). The Add button
 * is hidden (`inlineAdd={false}`: the page header owns it). See change: add-welcome-tutorial (task 5.3).
 */

import { Section } from "../../components/settings/kit/index.js";
import { ProviderAuthSection } from "../../components/settings/ProviderAuthSection.js";
import { useI18n } from "../../lib/i18n/i18n.js";
import type { ProviderListFixture } from "../fixtures/providers.js";

export default function ProviderList(_props: { fixture: ProviderListFixture }) {
  const { t } = useI18n();
  return (
    <Section title={t("providers.connected", undefined, "Connected")} help={t("providers.connectedHelp", undefined, "Models from these providers appear in the model picker.")}>
      <ProviderAuthSection inlineAdd={false} />
    </Section>
  );
}
