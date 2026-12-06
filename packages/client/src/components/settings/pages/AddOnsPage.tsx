import { UnifiedPackagesSection } from "../../packages/UnifiedPackagesSection.js";
import { ScopedResourceGrid } from "../../resource/ScopedResourceGrid.js";
import { PluginNotFoundNotice } from "../PluginSettingsPage.js";
import { ElectronRuntimeUpdates } from "./lazy-parts.js";
import { useSettingsPage } from "./page-context.js";

/**
 * Extend › Add-ons: ONE catalog (Installed · Browse · ⚠ tabs; plugin switches are catalog rows), pi extensions. Also the fallback for
 * `/settings/plugins/<id>` when `<id>` is unknown or contributes no settings (a notice, never a
 * blank page). See change: redesign-settings-ux-and-onboarding.
 */
export function AddOnsPage() {
  const { pluginList, addOnsNoticeId, piResources, resourceActivation } = useSettingsPage();
  return (
    <>
      {addOnsNoticeId && !pluginList.loading && <PluginNotFoundNotice pluginId={addOnsNoticeId} />}
      <ElectronRuntimeUpdates />
      <UnifiedPackagesSection />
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
