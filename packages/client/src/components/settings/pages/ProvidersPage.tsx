// Models › Providers: connected list with health, "Add provider" (page action) with Test & save, Remove confirm,
// link out to Model proxy. The Add dialog is the section's `ProviderAddDialog` (setup reuses it via `addOnly`).
// See change: redesign-settings-ux-and-onboarding (task 10.2).
import { useMemo, useState } from "react";
import { usePackageProviders } from "../../../hooks/usePackageProviders.js";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { BTN_PRIMARY, Section } from "../kit/index.js";
import { PackageProvidersSection } from "../PackageProvidersSection.js";
import { ProviderAuthSection } from "../ProviderAuthSection.js";
import { PageActions, useSettingsPage } from "./page-context.js";

export function ProvidersPage() {
  const { t } = useI18n();
  const { refetchCatalogue, requestRailNavigate } = useSettingsPage();
  const [addRequest, setAddRequest] = useState(0);
  // Package providers leave "Connected" and list under "From packages" (a name a package could not take stays where it is).
  // See change: package-registered-provider-loading (task 8.1).
  const packageApi = usePackageProviders();
  const packageIds = useMemo(
    () => new Set((packageApi.data?.providers ?? []).filter((p) => p.warning?.kind !== "name_taken").map((p) => p.id)),
    [packageApi.data],
  );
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
          packageProviderIds={packageIds}
        />
      </Section>
      <PackageProvidersSection api={packageApi} />
      <p className="mt-3 text-[13px] text-[var(--text-secondary)]" data-testid="providers-proxy-link-line">
        {t("providers.shareModels", undefined, "Share these models with other apps in")}{" "}
        <button type="button" data-testid="providers-proxy-link" onClick={() => requestRailNavigate("/settings/model-proxy")} className="focus-ring font-semibold text-[var(--accent-primary)] hover:underline">
          {t("providers.modelProxyLink", undefined, "Model proxy")}
        </button>
        .
      </p>
    </>
  );
}
