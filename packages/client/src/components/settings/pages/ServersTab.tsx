// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { useI18n } from "../../../lib/i18n/i18n.js";
import { KnownServersSection } from "../../connectivity/KnownServersSection.js";
import { Section } from "./page-parts.js";


/** One merged "Servers" section: saved + discovered servers by identity (see change: group-servers-by-identity). */
export function ServersTab() {
  const { t } = useI18n();
  return (
    <Section title={t("settings.servers", undefined, "Servers")}>
      <KnownServersSection />
    </Section>
  );
}
