// Host-owned rendering of `placement: embed` plugin settings on a built-in page. Core names no
// plugin: the page asks for "everything embedded on <my page id>" and gets a titled kit Section
// per enabled plugin, plus (under the page's Advanced) a "<name> add-on" switch per plugin.
// See change: settings-plugin-page-placement-seam (design D3).
import { PluginSettingsPageProvider, SettingsSectionByPluginSlot } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { useI18n } from "../../../lib/i18n/i18n.js";
import type { EmbeddedSection } from "../../../lib/settings-promotions.js";
import { Section as KitSection } from "../kit/index.js";
import { useSettingsPage } from "./page-context.js";
import { RowSwitch } from "./RowControls.js";

/** The honoured embeds for `page`, joined with their plugin rows (rows missing from the list are skipped). */
export function useEmbeddedPlugins(page: string) {
  const { placements, pluginRows } = useSettingsPage();
  const sections: EmbeddedSection[] = placements.embed.get(page) ?? [];
  return sections.flatMap((s) => {
    const row = pluginRows.find((r) => r.id === s.pluginId);
    return row ? [{ section: s, row, on: row.status?.enabled !== false }] : [];
  });
}

/** One titled section per ENABLED embedded plugin, in placement order. */
export function EmbeddedPluginSections({ page }: { page: string }) {
  const embedded = useEmbeddedPlugins(page);
  return (
    <>
      {embedded.filter((e) => e.on).map(({ section, row }) => (
        <KitSection key={row.id} title={section.title} testId={`embedded-plugin-${row.id}`}>
          <div data-testid={`plugin-page-body-${row.id}`}>
            <PluginSettingsPageProvider pluginId={row.id}>
              <SettingsSectionByPluginSlot pluginId={row.id} />
            </PluginSettingsPageProvider>
          </div>
        </KitSection>
      ))}
    </>
  );
}

/** The "<name> add-on" switches for the host page's Advanced section (also for disabled plugins). */
export function EmbeddedPluginSwitches({ page }: { page: string }) {
  const { t } = useI18n();
  const { pluginToggle } = useSettingsPage();
  const embedded = useEmbeddedPlugins(page);
  return (
    <>
      {embedded.map(({ row, on }) => (
        <RowSwitch
          key={row.id}
          label={t("settings.embeddedAddon", { name: row.displayName }, `${row.displayName} add-on`)}
          testId={`embedded-addon-${row.id}`}
          help={t("settings.embeddedAddonHelp", { name: row.displayName }, `Turn off to remove ${row.displayName} from this page. Provided by the ${row.displayName} plugin.`)}
          checked={on}
          disabled={pluginToggle.isToggling(row.id)}
          onChange={(next) => void pluginToggle.handleToggle(row, next)}
        />
      ))}
    </>
  );
}

/** How many switches `EmbeddedPluginSwitches` renders for `page` (for the Advanced count). */
export function useEmbeddedSwitchCount(page: string): number {
  return useEmbeddedPlugins(page).length;
}
