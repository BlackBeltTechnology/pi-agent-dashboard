import { useI18n } from "../../../lib/i18n/i18n.js";
import { type ResourcePageId, ScopedResourceGrid } from "../../resource/ScopedResourceGrid.js";
import { useSettingsPage } from "./page-context.js";
import { PageTabs } from "./page-tabs.js";
import { LIBRARY_TABS } from "./registry.js";

/** Extend › Library: global skills, agents, prompts and terminal themes as route-backed tabs. */
export function LibraryPage() {
  const { t } = useI18n();
  const { libraryTab, piResources, resourceActivation } = useSettingsPage();
  const labels: Record<string, string> = {
    skills: t("common.skills", undefined, "Skills"),
    agents: t("common.agents", undefined, "Agents"),
    prompts: t("session.prompts", undefined, "Prompts"),
    themes: t("settings.terminalThemes", undefined, "Terminal themes"),
  };
  return (
    <>
      <PageTabs
        label={t("settings.library", undefined, "Library")}
        tabs={LIBRARY_TABS.map((id) => ({ id, label: labels[id] }))}
        active={libraryTab}
        basePath="/settings/library"
      />
      <ScopedResourceGrid
        page={libraryTab as ResourcePageId}
        data={piResources.data}
        isLoading={piResources.isLoading}
        error={piResources.error}
        refresh={piResources.refresh}
        activation={resourceActivation}
      />
    </>
  );
}
