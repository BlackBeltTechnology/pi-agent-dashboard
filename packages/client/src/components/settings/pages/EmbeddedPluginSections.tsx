// Host-owned rendering of `placement: embed` plugin settings on a built-in page. Core names no
// plugin: the page asks for "everything embedded on <my page id>" and gets a titled kit Section
// per enabled plugin, plus (under the page's Advanced) a "<name> add-on" switch per plugin.
// See change: settings-plugin-page-placement-seam (design D3).
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PluginSettingsPageProvider, SettingsSectionByPluginSlot } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { useI18n } from "../../../lib/i18n/i18n.js";
import type { EmbeddedSection } from "../../../lib/settings-promotions.js";
import { Section as KitSection } from "../kit/index.js";
import { useSettingsPage } from "./page-context.js";
import { RowSwitch } from "./RowControls.js";

/** The honoured embeds for `page`, joined with their plugin rows (rows missing from the list are skipped). */
function useEmbeddedPlugins(page: string) {
  const { placements, pluginRows } = useSettingsPage();
  const sections: EmbeddedSection[] = placements.embed.get(page) ?? [];
  return sections.flatMap((s) => {
    const row = pluginRows.find((r) => r.id === s.pluginId);
    return row
      ? [{ section: s, row, on: row.status?.enabled !== false, unsupported: row.status?.unsupportedPlatform === true }]
      : [];
  });
}

/** Marker an embed's root renders when it has nothing to show; the host then collapses the section title too. */
const EMPTY_MARKER = "[data-section-empty]";

/** Hides its children (kept mounted) while the embedded body contains `[data-section-empty]`. */
function CollapseWhenEmpty({ bodyRef, children }: { bodyRef: React.RefObject<HTMLDivElement | null>; children: ReactNode }) {
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const sync = () => setEmpty(body.querySelector(EMPTY_MARKER) !== null);
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(body, { childList: true, subtree: true });
    return () => mo.disconnect();
  }, [bodyRef]);
  return <div hidden={empty}>{children}</div>;
}

function EmbeddedSectionView({ id, title }: { id: string; title: string }) {
  const bodyRef = useRef<HTMLDivElement>(null);
  return (
    <CollapseWhenEmpty bodyRef={bodyRef}>
      <KitSection title={title} testId={`embedded-plugin-${id}`}>
        <div ref={bodyRef} data-testid={`plugin-page-body-${id}`}>
          <PluginSettingsPageProvider pluginId={id}>
            <SettingsSectionByPluginSlot pluginId={id} />
          </PluginSettingsPageProvider>
        </div>
      </KitSection>
    </CollapseWhenEmpty>
  );
}

/** One titled section per ENABLED embedded plugin on a supported OS, in placement order. */
export function EmbeddedPluginSections({ page }: { page: string }) {
  const embedded = useEmbeddedPlugins(page);
  return (
    <>
      {embedded.filter((e) => e.on && !e.unsupported).map(({ section, row }) => (
        <EmbeddedSectionView key={row.id} id={row.id} title={section.title} />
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
