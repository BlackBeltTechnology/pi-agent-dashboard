import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useI18n } from "../../../lib/i18n/i18n.js";
import { type ResourcePageId, ScopedResourceGrid } from "../../resource/ScopedResourceGrid.js";
import { Advanced, BTN } from "../kit/index.js";
import { EmbeddedPluginSections, EmbeddedPluginSwitches, useEmbeddedSwitchCount } from "./EmbeddedPluginSections.js";
import { useSettingsPage } from "./page-context.js";
import { PageTabs } from "./page-tabs.js";
import { LIBRARY_TABS } from "./registry.js";

/** Extend › Library: global skills, agents, prompts and terminal themes as route-backed tabs. */
export function LibraryPage() {
  const { t } = useI18n();
  const { libraryTab, piResources, requestRailNavigate, resourceActivation } = useSettingsPage();
  // Plugin sections placed on Library (`placement: embed`, e.g. Skill Atlas's summary card) show on
  // the Skills tab; core names no plugin. See change: settings-plugin-page-placement-seam.
  const embeddedCount = useEmbeddedSwitchCount("library");

  // Counts come from the same payload the list renders (mock `settings-library` tabs).
  const countOf = (id: ResourcePageId): number => {
    const d = piResources.data;
    if (!d) return 0;
    const key = id === "themes" ? "themes" : id;
    return (d.local?.[key as keyof typeof d.local]?.length ?? 0) + (d.global?.[key as keyof typeof d.global]?.length ?? 0);
  };
  const labels: Record<string, string> = {
    skills: `${t("common.skills", undefined, "Skills")} ${countOf("skills")}`,
    agents: `${t("common.agents", undefined, "Agents")} ${countOf("agents")}`,
    prompts: `${t("session.prompts", undefined, "Prompts")} ${countOf("prompts")}`,
    themes: `${t("settings.terminalThemes", undefined, "Terminal themes")} ${countOf("themes")}`,
  };
  return (
    <>
      <PageTabs
        label={t("settings.library", undefined, "Library")}
        tabs={LIBRARY_TABS.map((id) => ({ id, label: labels[id] }))}
        active={libraryTab}
        basePath="/settings/library"
      />
      <div className="mb-2 flex min-h-[24px] items-center gap-1.5">
        <h3 className="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
          {labels[libraryTab] ?? ""}
        </h3>
        <span className="flex-1" />
      </div>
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
      {libraryTab === "skills" && <EmbeddedPluginSections page="library" />}
      <ScopedResourceGrid
        page={libraryTab as ResourcePageId}
        data={piResources.data}
        isLoading={piResources.isLoading}
        error={piResources.error}
        refresh={piResources.refresh}
        activation={resourceActivation}
        layout="list"
      />
      {embeddedCount > 0 && (
        <div className="mt-6">
          <Advanced count={embeddedCount}>
            <EmbeddedPluginSwitches page="library" />
          </Advanced>
        </div>
      )}
    </>
  );
}
