// Models › Providers: connected list with health, "Add provider" (page action) with Test & save, Remove confirm,
// link out to Model proxy. The Add dialog is the section's `ProviderAddDialog` (setup reuses it via `addOnly`).
// See change: redesign-settings-ux-and-onboarding (task 10.2).
import { useState } from "react";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { BTN_PRIMARY, Section } from "../kit/index.js";
import { ProviderAuthSection } from "../ProviderAuthSection.js";
import { PageActions, useSettingsPage } from "./page-context.js";

export function ProvidersPage() {
  const { t } = useI18n();
  const { refetchCatalogue, requestRailNavigate } = useSettingsPage();
  const [addRequest, setAddRequest] = useState(0);
  return (
    <>
      <PageActions>
        <button type="button" className={BTN_PRIMARY} data-testid="add-provider-button" onClick={() => setAddRequest((n) => n + 1)}>
          {t("providers.addProviderAction", undefined, "Add provider")}
        </button>
      </PageActions>
      <Section title={t("providers.connected", undefined, "Connected")} help={t("providers.connectedHelp", undefined, "Models from these providers appear in the model picker.")}>
        <ProviderAuthSection
          onCredentialsChanged={refetchCatalogue}
          addRequest={addRequest}
          inlineAdd={false}
          onOpenModelProxy={() => requestRailNavigate("/settings/model-proxy")}
        />
      </Section>
    </>
  );
}
