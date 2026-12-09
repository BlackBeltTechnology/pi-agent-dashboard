// Extend › OpenSpec: one switch, polling knobs in plain words under Advanced (gone while off).
// See change: redesign-settings-ux-and-onboarding (task 11.3).

import { t as i18nT, useI18n } from "../../../lib/i18n/i18n.js";
import { OpenSpecProfileSection } from "../../openspec/OpenSpecProfileSection.js";
import { OpenSpecWorkflowSchemaSection } from "../../openspec/OpenSpecWorkflowSchemaSection.js";
import { Advanced, Section } from "../kit/index.js";
import { DEFAULT_OPENSPEC_UI } from "../settings-config.js";
import { useConfigPage } from "./page-context.js";
import { RowNumber, RowSelect, RowSwitch } from "./RowControls.js";

export function OpenSpecPage() {
  const { t } = useI18n();
  const { config, update } = useConfigPage();
  const os = config.openspec;
  const on = os?.enabled ?? DEFAULT_OPENSPEC_UI.enabled;
  const set = (fn: (o: NonNullable<typeof config.openspec>) => void) => update((c) => {
    if (!c.openspec) c.openspec = { ...DEFAULT_OPENSPEC_UI };
    fn(c.openspec);
  });
  // The schema block moved under Advanced; a `#workflow-schema` deep link must
  // still land on it, so open the disclosure when that hash is present.
  // See change: redesign-settings-ux-and-onboarding.
  const schemaDeepLink = typeof window !== "undefined" && window.location.hash === "#workflow-schema";
  return (
    <>
      <Section title={t("settings.openspecWatching", undefined, "Watching")} testId="os-watching">
        <RowSwitch
          label={t("settings.watchOpenSpec", undefined, "Watch OpenSpec changes")}
          testId="os-enabled"
          keyName="openspec.enabled"
          def="On"
          help={i18nT("settings.hint.enableOpenspecPolling", undefined, "Looks for new proposals and task progress in your folders and shows them on session cards.")}
          note={on ? undefined : t("settings.openspecOffNote", undefined, "Off: cards show no OpenSpec phase or progress.")}
          checked={on}
          onChange={(v) => set((o) => { o.enabled = v; })}
        />
      </Section>
      {on && (
        <>
          {/* See change: add-openspec-profile-settings. */}
          <OpenSpecProfileSection />
          <Advanced count={4} open={schemaDeepLink}>
            <RowNumber
              label={t("settings.openspecCheckEvery", undefined, "Check every")} unit="s" testId="os-poll-interval" keyName="openspec.pollIntervalSeconds" def="60 seconds"
              help={i18nT("settings.hint.pollInterval", undefined, "How often each watched folder is checked. A lower number is fresher but uses more of your computer. Range 5–3600.")}
              value={os?.pollIntervalSeconds ?? DEFAULT_OPENSPEC_UI.pollIntervalSeconds}
              onChange={(v) => set((o) => { o.pollIntervalSeconds = v; })}
            />
            <RowNumber
              label={t("settings.openspecSpread", undefined, "Spread checks out")} unit="s" testId="os-jitter" keyName="openspec.jitterSeconds" def="5 seconds"
              help={i18nT("settings.hint.jitter", undefined, "Adds a random wait so many folders are not all checked at the same moment. 0 turns it off. Range 0–60.")}
              value={os?.jitterSeconds ?? DEFAULT_OPENSPEC_UI.jitterSeconds}
              onChange={(v) => set((o) => { o.jitterSeconds = v; })}
            />
            <RowNumber
              label={t("settings.openspecAtOnce", undefined, "Checks at the same time")} testId="os-concurrency" keyName="openspec.maxConcurrentSpawns" def="3"
              help={i18nT("settings.hint.maxConcurrentSpawns", undefined, "How many new sessions OpenSpec may start at once, 1 to 16. Each one is a full pi process, so a lower number is gentler on your computer.")}
              value={os?.maxConcurrentSpawns ?? DEFAULT_OPENSPEC_UI.maxConcurrentSpawns}
              onChange={(v) => set((o) => { o.maxConcurrentSpawns = v; })}
            />
            <RowSelect
              label={t("settings.openspecSkipUnchanged", undefined, "Skip unchanged changes")} testId="os-change-detection" keyName="openspec.changeDetection" def="Skip unchanged" width="w-48"
              help={i18nT("settings.hint.changeDetection", undefined, "Skip unchanged re-reads a change only when its files changed. Always re-reads every change on every check.")}
              value={os?.changeDetection ?? DEFAULT_OPENSPEC_UI.changeDetection}
              options={[
                { value: "mtime", label: t("settings.openspecSkip", undefined, "Skip unchanged") },
                { value: "always", label: t("settings.openspecAlways", undefined, "Always re-read") },
              ]}
              onChange={(v) => set((o) => { o.changeDetection = v as "mtime" | "always"; })}
            />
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
          </Advanced>
        </>
      )}
    </>
  );
}
