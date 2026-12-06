// System › pi: the Pi runtime card first (picker opens in place), then pi's own settings file.
// See change: redesign-settings-ux-and-onboarding (task 14.2).
import { useState } from "react";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { PiVersionAdvisory } from "../../packages/PiVersionAdvisory.js";
import { BTN, ItemRow, Section } from "../kit/index.js";
import { PiRuntimeSection } from "../PiRuntimeSection.js";
import { PiSettingsPage } from "../PiSettingsPage.js";
import { useSettingsPage } from "./page-context.js";

export function PiPage() {
  const { t } = useI18n();
  const { compatibility, piDashboardDefaults, piRuntime, piSettingsRefreshKey, requestRailNavigate } = useSettingsPage();
  const [open, setOpen] = useState(false);
  // The picker opens in place (URL unchanged).
  const version = piRuntime?.spawnVersion ?? null;
  return (
    <>
      <PiVersionAdvisory compatibility={compatibility} onChangeRuntime={() => { setOpen(true); }} />
      <Section title={t("piRuntime.title", undefined, "Pi runtime")} testId="pi-runtime-card" help={t("piRuntime.help", undefined, "The pi program that runs your sessions.")}>
        <ItemRow
          testId="pi-runtime"
          title={version ? `pi ${version}` : t("piRuntime.unknownVersion", undefined, "pi (version unknown)")}
          meta={t("piRuntime.meta", undefined, "Used for new sessions and for reading old ones.")}
          action={(
            <button type="button" className={BTN} aria-expanded={open} data-testid="pi-runtime-status-change" onClick={() => setOpen((o) => !o)}>
              {t("piRuntime.changeRuntime", undefined, "Change…")}
            </button>
          )}
        />
        {piRuntime?.consumerDiverged && piRuntime.consumerMessage != null && (
          <p role="status" data-testid="pi-runtime-status-warning" className="text-[12px] text-[var(--severity-warning-fg)]">{piRuntime.consumerMessage}</p>
        )}
        {open && <div data-testid="pi-runtime-picker"><PiRuntimeSection /></div>}
      </Section>
      <PiSettingsPage
        dashboardDefaults={piDashboardDefaults}
        refreshKey={piSettingsRefreshKey}
        onNavigate={(page) => requestRailNavigate(`/settings/${page}`)}
      />
    </>
  );
}
