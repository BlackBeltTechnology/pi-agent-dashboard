import { PluginsSection } from "../../packages/PluginsSection.js";
import { UnifiedPackagesSection } from "../../packages/UnifiedPackagesSection.js";
import { ScopedResourceGrid } from "../../resource/ScopedResourceGrid.js";
import { PluginNotFoundNotice } from "../PluginSettingsPage.js";
import { ElectronRuntimeUpdates } from "./lazy-parts.js";
import { useSettingsPage } from "./page-context.js";

/**
 * Extend › Add-ons: packages, the plugin activation list, pi extensions. Also the fallback for
 * `/settings/plugins/<id>` when `<id>` is unknown or contributes no settings (a notice, never a
 * blank page). See change: redesign-settings-ux-and-onboarding.
 */
export function AddOnsPage() {
  const { pluginList, pluginToggle, contributesSettings, promotions, addOnsNoticeId, piResources, resourceActivation } = useSettingsPage();
  return (
    <>
      {addOnsNoticeId && !pluginList.loading && <PluginNotFoundNotice pluginId={addOnsNoticeId} />}
      <ElectronRuntimeUpdates />
      <UnifiedPackagesSection />
      <PluginsSection list={pluginList} toggle={pluginToggle} contributesSettings={contributesSettings} promotions={promotions} />
      <ScopedResourceGrid
        page="extensions"
        data={piResources.data}
        isLoading={piResources.isLoading}
        error={piResources.error}
        refresh={piResources.refresh}
        activation={resourceActivation}
      />
    </>
  );
}
