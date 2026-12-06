import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { type ResourcePageId, ScopedResourceGrid } from "../../resource/ScopedResourceGrid.js";
import { BTN } from "../kit/index.js";
import { useSettingsPage } from "./page-context.js";
import { PageTabs } from "./page-tabs.js";
import { LIBRARY_TABS } from "./registry.js";

/** Extend › Library: global skills, agents, prompts and terminal themes as route-backed tabs. */
export function LibraryPage() {
  const { t } = useI18n();
  const { libraryTab, piResources, pluginRows, requestRailNavigate, resourceActivation } = useSettingsPage();
  // Skill Atlas is the skill-atlas add-on's screen: its button exists only while the add-on is enabled and loaded.
  const atlasOn = pluginRows.some((r) => r.id === "skill-atlas" && r.status?.enabled !== false && r.status?.loaded === true);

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
      {libraryTab === "skills" && atlasOn && (
        <div className="mb-3 flex justify-end">
          <button type="button" className={BTN} data-testid="library-skill-atlas" onClick={() => requestRailNavigate("/atlas")}>
            {t("settings.skillAtlas", undefined, "Skill Atlas")}
          </button>
        </div>
      )}
      {libraryTab === "themes" && (
        <div className="mb-3">
          <SettingsNotice
            tone="info"
            testId="library-themes-note"
            actions={<button type="button" className={BTN} onClick={() => requestRailNavigate("/settings/appearance")}>{t("settings.openAppearance", undefined, "Open Appearance")}</button>}
          >
            {t("settings.terminalThemesNote", undefined, "These colour pi's terminal, not this dashboard.")}
          </SettingsNotice>
        </div>
      )}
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
