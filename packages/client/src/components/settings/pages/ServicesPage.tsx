import { Suspense } from "react";
import { useLocation } from "wouter";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { ServicesPages } from "./lazy-parts.js";
import { useSettingsPage } from "./page-context.js";
import { PageTabs } from "./page-tabs.js";
import { SERVICES_RUNTIMES_TAB } from "./registry.js";

/** Extend › Services: the service list and the Runtimes tab (`/settings/services/runtimes`). */
export function ServicesPage() {
  const { t } = useI18n();
  const [, navigate] = useLocation();
  const { servicesTab, activeServiceId, services } = useSettingsPage();
  return (
    <>
      <PageTabs
        label={t("settings.services", undefined, "Services")}
        tabs={[
          { id: "services", label: t("settings.servicesTab", undefined, "Services"), path: "/settings/services" },
          { id: SERVICES_RUNTIMES_TAB, label: t("settings.runtimes", undefined, "Runtimes") },
        ]}
        active={servicesTab}
        basePath="/settings/services"
      />
      <Suspense fallback={null}>
        <ServicesPages page={servicesTab} serviceId={activeServiceId} services={services} navigate={navigate} />
      </Suspense>
    </>
  );
}
