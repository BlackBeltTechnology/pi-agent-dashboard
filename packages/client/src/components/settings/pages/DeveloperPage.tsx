// System › Developer: tools for people who build pi or its add-ons. See change: redesign-settings-ux-and-onboarding (task 14.3).

import { SettingsNotice } from "@blackbelt-technology/dashboard-plugin-runtime";
import { mdiFlask } from "@mdi/js";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { useShowTestFixtures } from "../../../lib/state/test-fixtures-pref.js";
import { CanvasTypesSettingsSection } from "../CanvasTypesSettingsSection.js";
import { DiagnosticsSection } from "../DiagnosticsSection.js";
import { Advanced, ItemRow, Section } from "../kit/index.js";
import { NodeRuntimeSection } from "../NodeRuntimeSection.js";
import { SpawnFailuresSection, ToolsSection } from "../ToolsSection.js";
import { isTestFixturePlugin } from "./addon-pages.js";
import { useConfigPage } from "./page-context.js";
import { RowSwitch } from "./RowControls.js";

export function DeveloperPage() {
  const { t } = useI18n();
  const { config, pluginRows, selectedCwd, setShowPluginInternals, showPluginInternals, update } = useConfigPage();
  const [showFixtures, setShowFixtures] = useShowTestFixtures();
  const fixtures = pluginRows.filter((r) => isTestFixturePlugin(r));
  return (
    <>
      <div className="mb-4">
        <SettingsNotice tone="warning" testId="dev-note">
          <strong>{t("settings.devOnly", undefined, "For development only.")}</strong>{" "}
          {t("settings.devOnlyBody", undefined, "Leave these off unless you are working on pi or an add-on.")}
        </SettingsNotice>
      </div>
      <Section title={t("settings.devBuild", undefined, "Build")} testId="dev-build">
        <RowSwitch
          label={t("settings.devBuildOnReloadRow", undefined, "Rebuild when pi reloads")}
          testId="dev-build-on-reload"
          keyName="devBuildOnReload"
          def="Off"
          help={i18nT("settings.hint.devBuildOnReload", undefined, "Rebuilds the dashboard code every time you reload pi, so your edits show up. Slows each reload.")}
          checked={!!config.devBuildOnReload}
          onChange={(v) => update((c) => { c.devBuildOnReload = v; })}
        />
        <RowSwitch
          label={t("settings.capturePiOutputRow", undefined, "Keep a log per session")}
          testId="dev-keeper-log"
          keyName="keeperLog.capturePiOutput"
          def="Off"
          help={t("settings.capturePiOutputHint", undefined, "Writes keeper logs for new sessions: lifecycle lines and the session's full pi stdout/stderr go to keeper-<id>.log, startup errors to keeper-launch-<id>.log. Consumes significant disk on long sessions — leave off unless diagnosing a session. When off, new sessions write no keeper log.")}
          checked={config.keeperLog?.capturePiOutput ?? false}
          onChange={(v) => update((c) => { c.keeperLog = { ...c.keeperLog, capturePiOutput: v }; })}
        />
      </Section>
      <Section title={t("settings.devAddons", undefined, "Add-ons")} testId="dev-addons">
        <RowSwitch
          label={t("settings.showPluginInternals", undefined, "Show plugin internals")}
          testId="dev-plugin-internals"
          help={t("settings.showPluginInternalsHint", undefined, "On each add-on's page, shows which parts of the screen it adds to. Only in this browser, applies at once.")}
          checked={showPluginInternals}
          onChange={setShowPluginInternals}
        />
        <RowSwitch
          label={t("settings.showTestFixtures", undefined, "Show test fixtures")}
          testId="fixtures-row"
          help={t("settings.showTestFixturesHelp", undefined, "Adds test add-ons used by pi's own tests to Add-ons and Add-on settings. They are hidden everywhere else. Only in this browser.")}
          note={showFixtures ? t("settings.testFixturesNow", { count: String(fixtures.length) }, `${fixtures.length} test add-ons now appear in Add-on settings.`) : undefined}
          checked={showFixtures}
          onChange={setShowFixtures}
        />
        {showFixtures && fixtures.map((f) => <ItemRow key={f.id} testId={`fx-${f.id}`} icon={mdiFlask} title={f.displayName} meta={f.id} />)}
      </Section>
      <Advanced label={t("settings.devToolsAdvanced", undefined, "Diagnostics, runtimes and tools")}>
        <DiagnosticsSection />
        <NodeRuntimeSection />
        <ToolsSection />
        <SpawnFailuresSection />
        {/* See change: auto-canvas (task 5.2). */}
        <CanvasTypesSettingsSection selectedCwd={selectedCwd} />
      </Advanced>
    </>
  );
}
