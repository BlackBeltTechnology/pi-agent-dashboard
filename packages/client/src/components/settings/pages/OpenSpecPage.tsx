// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { NumberField, SelectField, ToggleField } from "@blackbelt-technology/dashboard-plugin-runtime";
import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { OpenSpecProfileSection } from "../../openspec/OpenSpecProfileSection.js";
import { OpenSpecWorkflowSchemaSection } from "../../openspec/OpenSpecWorkflowSchemaSection.js";
import { DEFAULT_OPENSPEC_UI } from "../settings-config.js";
import { useConfigPage } from "./page-context.js";
import { GatedGroup, Section } from "./page-parts.js";

export function OpenSpecPage() {
  const { t } = useI18n();
  const { config, update } = useConfigPage();
  return (
    <>
                <Section title={t("settings.backgroundPolling", undefined, "Background polling (OpenSpec)")}>
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {i18nT("settings.controlsHowAggressivelyTheServerPolls", undefined, "Controls how aggressively the server polls")} <code>{i18nT("openspec.openspecList", undefined, "openspec list")}</code> and <code>{i18nT("openspec.openspecStatus", undefined, "openspec status")}</code> {i18nT("folders.forEachKnownDirectoryLongerInterval", undefined, "for each known directory. Longer interval → less CPU, slightly staler UI. Lower concurrency → smoother curve. Change detection")} <code>mtime</code> {i18nT("openspec.skipsRePollingUnchangedProposalsRecom", undefined, "skips re-polling unchanged proposals (recommended).")}
                  </p>
                  <ToggleField
                    hint={i18nT("settings.hint.enableOpenspecPolling", undefined, "Watch registered folders for OpenSpec changes and start new sessions for them. Off disables every setting below.")}
                    label={t("settings.enableOpenSpec", undefined, "Enable OpenSpec")}
                    value={config.openspec?.enabled ?? DEFAULT_OPENSPEC_UI.enabled}
                    onChange={(v) => update((c) => {
                      if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                      c.openspec.enabled = v;
                    })}
                  />
                  <p className="text-xs text-[var(--text-tertiary)] mb-2">
                    {i18nT("openspec.whenOffOpenspecIsFullyDisabled", undefined, "When off, OpenSpec is fully disabled: no polling, no OPENSPEC subcards on session cards. Tuning values below remain but are ignored.")}
                  </p>
                  {(() => {
                    const openspecOff = (config.openspec?.enabled ?? DEFAULT_OPENSPEC_UI.enabled) === false;
                    return (
                      <GatedGroup>
                        <NumberField
                          hint={i18nT("settings.hint.pollInterval", undefined, "Time between scans of every watched folder. Lower reacts faster and costs more filesystem I/O. Range 5–3600.")}
                          label={i18nT("settings.pollIntervalSeconds53600", undefined, "Poll interval")}
                          unit="s"
                          disabled={openspecOff}
                          value={config.openspec?.pollIntervalSeconds ?? DEFAULT_OPENSPEC_UI.pollIntervalSeconds}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.pollIntervalSeconds = v;
                          })}
                        />
                        <NumberField
                          hint={i18nT("settings.hint.maxConcurrentSpawns", undefined, "Maximum new sessions OpenSpec polling starts at once. Each one is a full pi process — raise only if your machine has the RAM. Range 1–16.")}
                          label={i18nT("session.maxConcurrentSessions116", undefined, "Max concurrent +Sessions")}
                          disabled={openspecOff}
                          value={config.openspec?.maxConcurrentSpawns ?? DEFAULT_OPENSPEC_UI.maxConcurrentSpawns}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.maxConcurrentSpawns = v;
                          })}
                        />
                        <SelectField
                          hint={i18nT("settings.hint.changeDetection", undefined, "mtime re-reads a proposal only when its file timestamp moved — cheap, but misses same-second edits. always re-reads every tick.")}
                          label={i18nT("common.changeDetection", undefined, "Change Detection")}
                          disabled={openspecOff}
                          value={config.openspec?.changeDetection ?? DEFAULT_OPENSPEC_UI.changeDetection}
                          options={[
                            { value: "mtime", label: "mtime (skip unchanged proposals)" },
                            { value: "always", label: "always (re-poll every tick)" },
                          ]}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.changeDetection = v as "mtime" | "always";
                          })}
                        />
                        <NumberField
                          hint={i18nT("settings.hint.jitter", undefined, "Random offset added to each interval so many folders don't all scan on the same tick. 0 disables. Range 0–60.")}
                          label={i18nT("settings.jitterSeconds060", undefined, "Jitter")}
                          unit="s"
                          disabled={openspecOff}
                          value={config.openspec?.jitterSeconds ?? DEFAULT_OPENSPEC_UI.jitterSeconds}
                          onChange={(v) => update((c) => {
                            if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                            c.openspec.jitterSeconds = v;
                          })}
                        />
                      </GatedGroup>
                    );
                  })()}
                </Section>
                {/* See change: add-openspec-profile-settings. */}
                <OpenSpecProfileSection />
                {/* Default switch = config draft (Save Bar); the per-cwd actions
                    write immediately and are NOT a Save Bar source.
                    See change: add-pi-spec-driven-schema. */}
                <OpenSpecWorkflowSchemaSection
                  defaultForNewProjects={config.openspec?.workflowSchema?.defaultForNewProjects ?? false}
                  onDefaultChange={(v) => update((c) => {
                    if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
                    c.openspec.workflowSchema = { defaultForNewProjects: v };
                  })}
                />
    </>
  );
}
