// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { NumberField, SelectField, ToggleField, useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useDeclaredToolCallCategories } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { DISPLAY_PRESETS, type DisplayPrefs, mergeCustomEventGroupPrefs, normalizeNotifyMinLevel } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { useCustomEventGroups } from "../../lib/state/custom-event-groups.js";
import { useDisplayPrefsContext } from "../../lib/state/DisplayPrefsContext.js";
import { GatedGroup, Section } from "./pages/page-parts.js";


// ── Display preferences (configurable-chat-display) ───────────────────────────────
export function DisplayPrefsSection() {
  const { t } = useI18n();
  const { global } = useDisplayPrefsContext();
  // Buffered source: toggles edit a local draft and persist on the unified
  // Save (the per-session View popover keeps instant apply). See change:
  // unify-settings-save-contract.
  const baselineKey = JSON.stringify(global ?? DISPLAY_PRESETS.standard);
  const [draft, setDraft] = useState<DisplayPrefs>(() => JSON.parse(baselineKey));
  const isDirty = JSON.stringify(draft) !== baselineKey;
  const baselineRef = useRef(baselineKey); baselineRef.current = baselineKey;
  const draftRef = useRef(draft); draftRef.current = draft;
  // Adopt a new baseline (e.g. cross-tab broadcast) only while clean.
  //
  // The MOUNT pass must be a no-op: `useState` already seeded the draft from
  // this very baseline, and re-applying it here reverts a toggle flipped
  // between the commit that painted it and the scheduler's passive-effect
  // flush -- a real first-click-does-nothing bug, and the CI flake
  // "Token stats bar did not flip". Dirtiness is therefore decided against the
  // PREVIOUS baseline inside the updater, where the current draft is readable,
  // instead of a ref written during render (still `false` for that edit).
  const adoptedBaselineRef = useRef(baselineKey);
  useEffect(() => {
    const previous = adoptedBaselineRef.current;
    if (previous === baselineKey) return;
    adoptedBaselineRef.current = baselineKey;
    setDraft((prev) => (JSON.stringify(prev) === previous ? JSON.parse(baselineKey) : prev));
  }, [baselineKey]);

  type ToolCallPatch = Partial<DisplayPrefs["toolCalls"]>;
  type CustomEventGroupsPatch = Partial<DisplayPrefs["customEventGroups"]>;
  type DisplayPrefsPatch =
    Partial<Omit<DisplayPrefs, "toolCalls" | "customEventGroups">> & {
      toolCalls?: ToolCallPatch;
      customEventGroups?: CustomEventGroupsPatch;
    };
  const customGroups = useCustomEventGroups();
  // Tool-call categories loaded plugins declare (manifest `toolCallCategories`): one toggle each.
  const toolCategories = useDeclaredToolCallCategories();
  const patch = useCallback((partial: DisplayPrefsPatch) => {
    setDraft((prev) => ({
      ...prev,
      ...partial,
      toolCalls: { ...prev.toolCalls, ...(partial.toolCalls ?? {}) },
      customEventGroups: mergeCustomEventGroupPrefs(prev.customEventGroups, partial.customEventGroups),
    }));
  }, []);
  const commit = useCallback(async () => {
    const res = await fetch("/api/preferences/display", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draftRef.current),
      credentials: "include",
    });
    if (!res.ok) throw new Error("display prefs");
  }, []);
  const reset = useCallback(() => setDraft(JSON.parse(baselineRef.current)), []);
  useSettingsDraftSource({ id: "display-prefs", page: "chat", isDirty, commit, reset });

  const resetToDefaults = useCallback(() => {
    // The preset only carries SHIPPED group ids — a user-configured group
    // absent from it would retain its old value through "reset to defaults".
    // Build the group arm from the FETCHED definitions so every configured id
    // resets to its configured default.
    const groupReset: Record<string, boolean> = {};
    for (const g of customGroups ?? []) groupReset[g.id] = g.default;
    patch({ ...DISPLAY_PRESETS.standard, customEventGroups: groupReset });
  }, [patch, customGroups]);
  const prefs = draft;

  return (
    <Section title={t("settings.chatDisplay", undefined, "Chat display")}>
      <p className="text-xs text-[var(--text-tertiary)] mb-2">
        {t("settings.chatDisplayDescription", undefined, "Hide chat elements you don't need. Per-session overrides live in the chat view's View popover.")}
      </p>
      {/* Three visual sub-sections, ONE draft source. Registering three would
          triple the dirty-chip noise for a single preference blob (D8). */}
      <h3 className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{t("settings.chatDisplayMessageElements", undefined, "Message elements")}</h3>
      <ToggleField label={t("settings.tokenStatsBar", undefined, "Token stats bar")} value={prefs.tokenStatsBar} onChange={(v) => patch({ tokenStatsBar: v })} hint={i18nT("settings.hint.tokenStatsBar", undefined, "Per-turn token counts and cost under each assistant message.")} />
      <ToggleField label={t("settings.contextUsageBar", undefined, "Context usage bar")} value={prefs.contextUsageBar} onChange={(v) => patch({ contextUsageBar: v })} hint={i18nT("settings.hint.contextUsageBar", undefined, "Bar showing how full the model's context window is. Hide it if you never hit the limit.")} />
      <ToggleField label={t("settings.turnMetadata", undefined, "Turn metadata separators")} value={prefs.turnMetadata} onChange={(v) => patch({ turnMetadata: v })} hint={i18nT("settings.hint.turnMetadataSeparators", undefined, "Thin rule between turns carrying model, duration, and timestamp.")} />
      <ToggleField label={t("settings.changeSummaryTable", undefined, "Per-turn change summary")} value={prefs.changeSummaryTable} onChange={(v) => patch({ changeSummaryTable: v })} hint={i18nT("settings.hint.perTurnChangeSummary", undefined, "Table of files added/changed/deleted by each turn.")} />
      <ToggleField label={t("settings.reserveProcessLineAtIdle", undefined, "Reserve process line at idle")} value={prefs.reserveProcessLineAtIdle} onChange={(v) => patch({ reserveProcessLineAtIdle: v })} hint={i18nT("settings.hint.reserveProcessLine", undefined, "Keep the status line's height reserved while idle so the composer does not jump when a turn starts.")} />
      {/* A floor, not a switch: `errors` is the strictest stop, so a failing
          extension can always report. See change: gate-notify-rows-by-level. */}
      <SelectField
        label={t("settings.notifyMinLevel", undefined, "Extension notifications")}
        value={normalizeNotifyMinLevel(prefs.notifyMinLevel)}
        options={[
          { value: "all", label: t("settings.notifyMinLevel.all", undefined, "All") },
          { value: "success", label: t("settings.notifyMinLevel.success", undefined, "Outcomes and problems") },
          { value: "warnings", label: t("settings.notifyMinLevel.warnings", undefined, "Problems only") },
          { value: "errors", label: t("settings.notifyMinLevel.errors", undefined, "Failures only") },
        ]}
        onChange={(v) => patch({ notifyMinLevel: v as DisplayPrefs["notifyMinLevel"] })}
        hint={i18nT("settings.hint.notifyMinLevel", undefined, "Minimum level of extension notification shown in chat. Errors are never hidden, and questions that need an answer always appear.")}
      />
      {/* One toggle per configured custom event group (including the
          catch-all `other`), in configured order, replacing the removed
          single "Custom entries in chat" switch. Labels come from the
          groups file; an id absent from prefs resolves to the group's
          configured default. See change: add-custom-event-group-filters. */}
      <div className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{i18nT("settings.customEventGroups", undefined, "Custom event groups")}</div>
      {(customGroups ?? []).map((g) => (
        <ToggleField
          key={g.id}
          label={g.label}
          value={prefs.customEventGroups[g.id] ?? g.default}
          onChange={(v) => patch({ customEventGroups: { [g.id]: v } })}
          hint={i18nT("settings.hint.customEventGroups", undefined, "One toggle per group defined in ~/.pi/dashboard/custom-event-groups.json (restart to apply edits to that file). om.* memory telemetry ships hidden.")}
        />
      ))}
      <h3 className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{t("settings.chatDisplayReasoning", undefined, "Reasoning")}</h3>
      <ToggleField label={t("settings.reasoningBlocks", undefined, "Reasoning blocks")} value={prefs.reasoning} onChange={(v) => patch({ reasoning: v })} hint={i18nT("settings.hint.reasoningBlocks", undefined, "Show the model's thinking. Off hides it entirely and disables the two settings below.")} />
      <GatedGroup>
        <NumberField
          hint={i18nT("settings.hint.reasoningAutoCollapse", undefined, "Collapse a finished reasoning block after this many seconds. 0 = never collapse.")}
          label={t("settings.reasoningAutoCollapse", undefined, "Reasoning auto-collapse")}
          unit="s"
          value={Math.round(prefs.reasoningAutoCollapseMs / 1000)}
          onChange={(v) => patch({ reasoningAutoCollapseMs: Math.max(0, v) * 1000 })}
          disabled={!prefs.reasoning}
        />
        <ToggleField
          hint={i18nT("settings.hint.keepReasoningOpen", undefined, "Ignore auto-collapse while the turn is still running.")}
          label={t("settings.keepReasoningOpenUntilTurnEnds", undefined, "Keep reasoning open until turn ends")}
          value={prefs.keepReasoningOpenUntilTurnEnds}
          onChange={(v) => patch({ keepReasoningOpenUntilTurnEnds: v })}
          disabled={!prefs.reasoning}
        />
        <ToggleField
          hint={i18nT("settings.hint.reasoningInlineFlow", undefined, "Let reasoning flow down the chat with no height cap instead of scrolling inside its own box. Changes height only — collapse behavior is unchanged.")}
          label={t("settings.reasoningInlineFlow", undefined, "Inline reasoning flow")}
          value={prefs.reasoningInlineFlow}
          onChange={(v) => patch({ reasoningInlineFlow: v })}
          disabled={!prefs.reasoning}
        />
      </GatedGroup>
      <h3 className="text-xs font-semibold text-[var(--text-primary)] mt-3 mb-2">{t("settings.chatDisplayToolCalls", undefined, "Tool calls")}</h3>
      <ToggleField
        hint={i18nT("settings.hint.toolGroupsCollapsed", undefined, "Consecutive tool calls open collapsed; click to expand.")}
        label={t("settings.toolGroupDefaultCollapsed", undefined, "Keep tool groups collapsed by default")}
        value={prefs.toolGroupDefaultCollapsed}
        onChange={(v) => patch({ toolGroupDefaultCollapsed: v })}
      />
      <ToggleField
        hint={i18nT("settings.hint.chatMotion", undefined, "Animate new chat rows, pace streamed text and glide to the newest content. Turns off with your system's reduced-motion setting.")}
        label={t("settings.chatMotion", undefined, "Fluid chat motion")}
        value={prefs.chatMotion}
        onChange={(v) => patch({ chatMotion: v })}
      />
      <ToggleField label={t("settings.toolResultBodies", undefined, "Tool result bodies")} value={prefs.toolResults} onChange={(v) => patch({ toolResults: v })} hint={i18nT("settings.hint.toolResultBodies", undefined, "Show what a tool returned, not just that it ran.")} />
      <ToggleField label={t("settings.debugEvents", undefined, "Debug events")} value={prefs.debugTools} onChange={(v) => patch({ debugTools: v })} hint={i18nT("settings.hint.debugEvents", undefined, "Raw protocol traffic (flow:list-flows, resources_discover, …). Noisy — for diagnosing the bridge.")} />
      <div className="pt-2">
        <h3 className="text-xs font-semibold text-[var(--text-primary)] mb-2">{t("settings.toolCallsHeader", undefined, "Tool calls - show these types")}</h3>
        <ToggleField label={t("settings.toolRead", undefined, "Read")} value={prefs.toolCalls.read} onChange={(v) => patch({ toolCalls: { read: v } })} hint={i18nT("settings.hint.toolRead", undefined, "File reads.")} />
        <ToggleField label={t("settings.toolBash", undefined, "Bash")} value={prefs.toolCalls.bash} onChange={(v) => patch({ toolCalls: { bash: v } })} hint={i18nT("settings.hint.toolBash", undefined, "Shell commands.")} />
        <ToggleField label={t("settings.toolEdit", undefined, "Edit / Write")} value={prefs.toolCalls.edit} onChange={(v) => patch({ toolCalls: { edit: v } })} hint={i18nT("settings.hint.toolEditWrite", undefined, "File mutations.")} />
        {toolCategories.map((c) => (
          <ToggleField key={`${c.pluginId}:${c.id}`} label={c.label} value={prefs.toolCalls[c.id] ?? c.default} onChange={(v) => patch({ toolCalls: { [c.id]: v } })} hint={i18nT("settings.hint.toolPluginCategory", { category: c.label }, "Tool calls in the {category} category.")} />
        ))}
        <ToggleField label={t("settings.toolOther", undefined, "Other")} value={prefs.toolCalls.generic} onChange={(v) => patch({ toolCalls: { generic: v } })} hint={i18nT("settings.hint.toolOther", undefined, "Every remaining tool, incl. MCP tools.")} />
      </div>
      <div className="pt-2">
        <button
          type="button"
          onClick={resetToDefaults}
          className="text-xs text-blue-400 hover:text-blue-300 underline"
        >
          {t("settings.resetDefaults", undefined, "Reset to defaults")}
        </button>
      </div>
    </Section>
  );
}
