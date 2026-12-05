// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { CanvasTypesSettingsSection } from "../CanvasTypesSettingsSection.js";
import { DiagnosticsSection } from "../DiagnosticsSection.js";
import { NodeRuntimeSection } from "../NodeRuntimeSection.js";
import { PiRuntimeSection } from "../PiRuntimeSection.js";
import { SpawnFailuresSection, ToolsSection } from "../ToolsSection.js";
import { useConfigPage } from "./page-context.js";
import { Section } from "./page-parts.js";

export function DeveloperPage() {
  const { t } = useI18n();
  const { config, selectedCwd, setShowPluginInternals, showPluginInternals, update } = useConfigPage();
  return (
    <>
                <Section title={t("settings.developer", undefined, "Developer")}>
                  <ToggleField label={t("settings.devBuildOnReload", undefined, "Dev Build on Reload")} value={config.devBuildOnReload} onChange={(v) => update((c) => { c.devBuildOnReload = v; })} hint={i18nT("settings.hint.devBuildOnReload", undefined, "Rebuild the web client each time you reload sessions. Slower reloads, but you see client edits without a manual build.")} />
                  <ToggleField
                    label={t("settings.capturePiOutput", undefined, "Capture pi session output (debug)")}
                    value={config.keeperLog?.capturePiOutput ?? false}
                    onChange={(v) => update((c) => { c.keeperLog = { ...c.keeperLog, capturePiOutput: v }; })}
                    hint={t("settings.capturePiOutputHint", undefined, "Writes keeper logs for new sessions: lifecycle lines and the session's full pi stdout/stderr go to keeper-<id>.log, startup errors to keeper-launch-<id>.log. Consumes significant disk on long sessions — leave off unless diagnosing a session. When off, new sessions write no keeper log files.")}
                  />
                  <ToggleField
                    label={t("settings.showPluginInternals", undefined, "Show plugin internals")}
                    value={showPluginInternals}
                    onChange={setShowPluginInternals}
                    hint={t("settings.showPluginInternalsHint", undefined, "Show which UI slots each plugin contributes to, on its settings page. Applies instantly, only in this browser.")}
                  />
                </Section>
                <DiagnosticsSection />
                <PiRuntimeSection />
                {/* Node family picker — same pattern as the pi picker above:
                    one curated selection surface per family. See change:
                    add-node-runtime-family-selection. */}
                <NodeRuntimeSection />
                <ToolsSection />
                <SpawnFailuresSection />
                {/* See change: auto-canvas (task 5.2). */}
                <CanvasTypesSettingsSection selectedCwd={selectedCwd} />
    </>
  );
}
