/**
 * SkillSearchForm — the Settings ▸ Library "Skill search" section: switch, hint switch and the pinned picker
 * through the shared settings field kit, notices through `SettingsNotice`. Edits are buffered in a draft and
 * committed through the host Save bar (`useSettingsDraftSource`) as one PUT; a missing key means DEFAULT.
 *
 * See change: add-context-manager-skill-search (task 10.2; design D9).
 */
import { FieldShell, SettingsNotice, ToggleField, useSettingsDraftSource, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { PinnedPicker } from "./PinnedPicker.js";
import { type Draft, getConfig, putConfig, type SkillSearchConfig } from "./skills-api.js";

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function SkillSearchForm(): React.ReactElement {
  const t = useT();
  const [cfg, setCfg] = useState<SkillSearchConfig | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>({});

  const load = useCallback(async () => {
    try {
      const c = await getConfig();
      setCfg(c);
      setDraft(c.skills);
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const isDirty = cfg !== null && !same(draft, cfg.skills);
  useSettingsDraftSource({
    id: "plugin:skill-search-settings",
    isDirty,
    commit: async () => {
      await putConfig(draft);
      await load();
    },
    reset: () => setDraft(cfg?.skills ?? {}),
  });

  if (loadError) {
    return (
      <SettingsNotice tone="error" testId="ssk-load-error">
        {t("loadError", { error: loadError }, `Skill search settings could not be loaded (${loadError}).`)}
      </SettingsNotice>
    );
  }
  if (!cfg) {
    return (
      <p data-testid="ssk-loading" className="text-xs text-[var(--text-secondary)]">
        {t("loading", undefined, "Loading…")}
      </p>
    );
  }

  const set = (key: keyof Draft, value: Draft[keyof Draft] | undefined): void => {
    const next: Record<string, unknown> = { ...draft };
    if (value === undefined) delete next[key];
    else next[key] = value;
    setDraft(next as Draft);
  };
  const enabled = draft.enabled ?? cfg.defaults.enabled;
  const hint = draft.hint ?? cfg.defaults.hint;
  const pinned = draft.pinned ?? cfg.defaults.pinned;
  const off = !enabled;
  const locked = cfg.corrupt;
  const stateOf = (key: keyof Draft): "default" | "changed" => (draft[key] === undefined ? "default" : "changed");

  return (
    <div className="flex flex-col gap-3" data-testid="ssk-section">
      {cfg.contextManagerInstalled === false && (
        <SettingsNotice tone="warning" testId="ssk-not-installed">
          {t("notInstalled", undefined, "The context manager pi extension is not installed, so these settings do nothing yet. Install @blackbelt-technology/pi-dashboard-context-manager in Add-ons.")}
        </SettingsNotice>
      )}
      {cfg.envOverride !== null && (
        <SettingsNotice tone="warning" testId="ssk-env-override">
          {t("envOverride", { value: cfg.envOverride }, `The dashboard server runs with PI_CONTEXT_MANAGER_SKILLS=${cfg.envOverride}. Sessions it starts use that value, not the switch below.`)}
        </SettingsNotice>
      )}
      {cfg.corrupt && (
        <SettingsNotice tone="error" testId="ssk-corrupt">
          {t("corrupt", { file: cfg.filePath }, `${cfg.filePath} is not valid JSON, so nothing can be saved. Fix the file in an editor, then reopen this page.`)}
        </SettingsNotice>
      )}
      <p className="text-xs text-[var(--text-secondary)]" data-testid="ssk-scope">
        {t("scope", undefined, "Applies to new sessions. A project's .pi/dashboard/context_manager.json or PI_CONTEXT_MANAGER_SKILLS overrides it; pi must start in a folder where it is on.")}
      </p>
      <ToggleField
        label={t("enabledLabel", undefined, "Search-only skills")}
        keyLabel="skills.enabled"
        value={enabled}
        onChange={(v) => set("enabled", v)}
        onLabel={t("on", undefined, "On")}
        offLabel={t("off", undefined, "Off")}
        disabled={locked}
        state={stateOf("enabled")}
        onReset={draft.enabled === undefined ? undefined : () => set("enabled", undefined)}
        hint={t("enabledHint", undefined, "Name only the pinned skills in each prompt; the model finds the rest with skill_search. Saves tens of thousands of characters per message with a large skill set, but a fitting skill is picked somewhat less often.")}
        testIds={{ control: "ssk-enabled", state: "ssk-enabled-state", reset: "ssk-enabled-reset" }}
      />
      <ToggleField
        label={t("hintLabel", undefined, "Suggest likely skills")}
        keyLabel="skills.hint"
        value={hint}
        onChange={(v) => set("hint", v)}
        disabled={off || locked}
        state={stateOf("hint")}
        onReset={draft.hint === undefined ? undefined : () => set("hint", undefined)}
        hint={t("hintHint", undefined, "Adds up to 3 skill names matching your message as a hidden note to the model.")}
        testIds={{ control: "ssk-hint", state: "ssk-hint-state", reset: "ssk-hint-reset" }}
      />
      <FieldShell
        label={t("pinnedLabel", undefined, "Pinned skills")}
        keyLabel="skills.pinned"
        stacked
        disabled={off || locked}
        state={stateOf("pinned")}
        onReset={draft.pinned === undefined ? undefined : () => set("pinned", undefined)}
        hint={off ? t("pinnedHintOff", undefined, "Used when search-only skills is on.") : t("pinnedHintOn", undefined, "Always named in the prompt, in this order. A project without a pinned skill skips it.")}
        testIds={{ state: "ssk-pinned-state", reset: "ssk-pinned-reset" }}
        control={({ id, describedBy }) => <PinnedPicker id={id} describedBy={describedBy} value={pinned} offered={cfg.picker} disabled={off || locked} scanFailed={cfg.scanFailed} onChange={(v) => set("pinned", v)} />}
      />
    </div>
  );
}
