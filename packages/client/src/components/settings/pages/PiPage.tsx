// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).
import { PiVersionAdvisory } from "../../packages/PiVersionAdvisory.js";
import { PiRuntimeStatusRow } from "../PiRuntimeStatusRow.js";
import { PiSettingsPage } from "../PiSettingsPage.js";
import { useSettingsPage } from "./page-context.js";

export function PiPage() {
  const { compatibility, navigateToRuntimePicker, piDashboardDefaults, piRuntime, piSettingsRefreshKey, requestRailNavigate } = useSettingsPage();
  return (
    <>
                <PiVersionAdvisory compatibility={compatibility} onChangeRuntime={navigateToRuntimePicker} />
                {/* Always-visible read-only summary — NOT gated on the advisory's
                    visibility condition (it renders from `piRuntime`, the
                    advisory from `compatibility`). See change:
                    surface-pi-runtime-on-general. */}
                <PiRuntimeStatusRow piRuntime={piRuntime} onChangeRuntime={navigateToRuntimePicker} />
              <PiSettingsPage
                dashboardDefaults={piDashboardDefaults}
                refreshKey={piSettingsRefreshKey}
                onNavigate={(page) => requestRailNavigate(`/settings/${page}`)}
              />
    </>
  );
}
