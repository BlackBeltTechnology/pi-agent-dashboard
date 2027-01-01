// Extracted from SettingsPanel.tsx. See change: redesign-settings-ux-and-onboarding (task 8.2).

import { useSettingsDraftSource } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useDeclaredToolCallCategories } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { DISPLAY_PRESETS, type DisplayPrefs, mergeCustomEventGroupPrefs, normalizeNotifyMinLevel, type ToolGroupMode, toolGroupMode, toolGroupModePrefs } from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { t as i18nT, useI18n } from "../../lib/i18n/i18n.js";
import { useCustomEventGroups } from "../../lib/state/custom-event-groups.js";
import { useDisplayPrefsContext } from "../../lib/state/DisplayPrefsContext.js";
import { Advanced, BTN, CONTROL, NumberInput, Row, Section, Segmented, Switch } from "./kit/index.js";


/**
 * Workspace › Chat body (mock 2026-12-01-settings-chat): Message elements, Reasoning (nested
 * dependency chain), Tool calls, then `files` (the page's Files section), Advanced (raw events +
 * extension entry groups) and the reset link. ONE `display-prefs` draft source for all of it.
 * See change: redesign-settings-ux-and-onboarding (task 12.1).
 */
export function DisplayPrefsSection({ files }: { files?: ReactNode } = {}) {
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
  const sw = (id: string, label: string, key: string, help: ReactNode, value: boolean, set: (v: boolean) => void, extra?: { disabled?: boolean; indent?: boolean; note?: ReactNode }) => (
    <Row label={label} testId={`chat-${id}`} keyName={key} help={help} disabled={extra?.disabled} indent={extra?.indent} note={extra?.note}>
      <Switch label={label} checked={value} onChange={set} disabled={extra?.disabled} />
    </Row>
  );
  const foldSeconds = Math.round(prefs.reasoningAutoCollapseMs / 1000);
  const neverFolds = foldSeconds === 0;
  const toolChips: Array<{ key: string; label: string; on: boolean; set: (v: boolean) => void }> = [
    { key: "read", label: t("settings.toolRead", undefined, "Read"), on: prefs.toolCalls.read, set: (v) => patch({ toolCalls: { read: v } }) },
    { key: "bash", label: t("settings.toolBash", undefined, "Bash"), on: prefs.toolCalls.bash, set: (v) => patch({ toolCalls: { bash: v } }) },
    { key: "edit", label: t("settings.toolEdit", undefined, "Edit / Write"), on: prefs.toolCalls.edit, set: (v) => patch({ toolCalls: { edit: v } }) },
    ...toolCategories.map((c) => ({ key: `${c.pluginId}:${c.id}`, label: c.label, on: prefs.toolCalls[c.id] ?? c.default, set: (v: boolean) => patch({ toolCalls: { [c.id]: v } }) })),
    { key: "generic", label: t("settings.toolOther", undefined, "Other"), on: prefs.toolCalls.generic, set: (v) => patch({ toolCalls: { generic: v } }) },
  ];
  const groupHelp = i18nT("settings.chatGroupHelp", undefined, "Extension entry group from ~/.pi/dashboard/custom-event-groups.json; edits apply after a restart.");

  return (
    <>
      <Section title={t("settings.chatDisplayMessageElements", undefined, "Message elements")} help={i18nT("settings.chatViewHelp", undefined, "A session can override this from its View menu.")}>
        {sw("tokens", t("settings.chatTokenCost", undefined, "Token and cost line"), "tokenStatsBar", i18nT("settings.hint.tokenStatsBar", undefined, "Token counts and cost under each answer."), prefs.tokenStatsBar, (v) => patch({ tokenStatsBar: v }))}
        {sw("context", t("settings.contextUsageBar", undefined, "Context usage bar"), "contextUsageBar", i18nT("settings.hint.contextUsageBar", undefined, "How full the model's context window is. Hide it if you never reach the limit."), prefs.contextUsageBar, (v) => patch({ contextUsageBar: v }))}
        {sw("separator", t("settings.chatTurnLine", undefined, "Line between turns"), "turnMetadata", i18nT("settings.hint.turnMetadataSeparators", undefined, "A thin line showing the model, how long the turn took and the time."), prefs.turnMetadata, (v) => patch({ turnMetadata: v }))}
        {sw("changes", t("settings.chatFilesChanged", undefined, "Files changed per turn"), "changeSummaryTable", i18nT("settings.hint.perTurnChangeSummary", undefined, "A table of files added, changed or deleted by each turn."), prefs.changeSummaryTable, (v) => patch({ changeSummaryTable: v }))}
        {sw("reserve", t("settings.chatKeepStatusSpace", undefined, "Keep status line space"), "reserveProcessLineAtIdle", i18nT("settings.hint.reserveProcessLine", undefined, "Keeps the status line's space when idle, so the message box doesn't jump when a turn starts."), prefs.reserveProcessLineAtIdle, (v) => patch({ reserveProcessLineAtIdle: v }))}
        {sw("motion", t("settings.chatSmoothMotion", undefined, "Smooth motion"), "chatMotion", i18nT("settings.hint.chatMotion", undefined, "Animate new rows and glide to the newest text. Off automatically if your system asks for reduced motion."), prefs.chatMotion, (v) => patch({ chatMotion: v }))}
        {sw("surface-auto-hide", t("settings.dockSurfaceAutoHide", undefined, "Auto-hide surfaced rows"), "dockSurfaceAutoHide", i18nT("settings.hint.dockSurfaceAutoHide", undefined, "Rows shown above the collapsed session context fold away after their time runs out. Off keeps them until you close them."), prefs.dockSurfaceAutoHide, (v) => patch({ dockSurfaceAutoHide: v }))}
        {/* A floor, not a switch: `errors` is the strictest stop, so a failing extension can always
            report. See change: gate-notify-rows-by-level. */}
        <Row label={t("settings.notifyMinLevel", undefined, "Extension notifications")} testId="chat-notify" keyName="notifyMinLevel" help={i18nT("settings.hint.notifyMinLevel", undefined, "Errors and questions that need an answer always appear.")}>
          <select
            aria-label={t("settings.notifyMinLevel", undefined, "Extension notifications")}
            className={`${CONTROL} w-56`}
            value={normalizeNotifyMinLevel(prefs.notifyMinLevel)}
            onChange={(e) => patch({ notifyMinLevel: e.target.value as DisplayPrefs["notifyMinLevel"] })}
          >
            <option value="all">{t("settings.notifyMinLevel.all", undefined, "Everything")}</option>
            <option value="success">{t("settings.notifyMinLevel.success", undefined, "Results and warnings")}</option>
            <option value="warnings">{t("settings.notifyMinLevel.warnings", undefined, "Warnings only")}</option>
            <option value="errors">{t("settings.notifyMinLevel.errors", undefined, "Failures only")}</option>
          </select>
        </Row>
      </Section>

      <Section title={t("settings.chatDisplayReasoning", undefined, "Reasoning")} help={i18nT("settings.chatReasoningHelp", undefined, "Show the model's thinking, and how it folds away.")}>
        {sw("reasoning", t("settings.chatShowReasoning", undefined, "Show the model's reasoning"), "reasoning", i18nT("settings.hint.reasoningBlocks", undefined, "When off, reasoning is hidden and the options below are unavailable."), prefs.reasoning, (v) => patch({ reasoning: v }))}
        <div role="group" aria-label={t("settings.chatReasoningOptions", undefined, "Reasoning options")} className="flex flex-col divide-y divide-[var(--border-secondary)] !py-0 [&>*]:py-2.5">
          <Row indent label={t("settings.chatFoldAfter", undefined, "Fold after")} testId="chat-fold" keyName="reasoningAutoCollapseMs" def="30 s" disabled={!prefs.reasoning}
            help={i18nT("settings.hint.reasoningAutoCollapse", undefined, "Fold a finished reasoning block after this many seconds. 0 = never fold.")}>
            <NumberInput label={t("settings.chatFoldAfter", undefined, "Fold after")} unit="s" value={foldSeconds}
              onChange={(v) => patch({ reasoningAutoCollapseMs: Math.max(0, Number.parseInt(v, 10) || 0) * 1000 })} />
          </Row>
          {sw("keep-open", t("settings.chatKeepOpen", undefined, "Keep open until the turn ends"), "keepReasoningOpenUntilTurnEnds", i18nT("settings.hint.keepReasoningOpen", undefined, "Ignore the fold timer while the turn is still running."), prefs.keepReasoningOpenUntilTurnEnds, (v) => patch({ keepReasoningOpenUntilTurnEnds: v }),
            { indent: true, disabled: !prefs.reasoning || neverFolds, note: prefs.reasoning && neverFolds ? t("settings.chatKeepOpenNote", undefined, "Not needed: reasoning never folds.") : undefined })}
          {sw("inline", t("settings.chatNoHeightLimit", undefined, "No height limit"), "reasoningInlineFlow", i18nT("settings.hint.reasoningInlineFlow", undefined, "Let reasoning run down the chat instead of scrolling inside its own box. Folding is not affected."), prefs.reasoningInlineFlow, (v) => patch({ reasoningInlineFlow: v }),
            { indent: true, disabled: !prefs.reasoning })}
        </div>
      </Section>

      <Section title={t("settings.chatDisplayToolCalls", undefined, "Tool calls")}>
        {/* One choice for two stored booleans that contradict each other. See change: keep-last-tool-call-open (D1). */}
        <Row label={t("settings.toolGroups", undefined, "Tool groups")} testId="chat-tool-groups" keyName="toolGroupDefaultCollapsed, keepLastToolGroupOpen" def={t("settings.toolGroups.auto", undefined, "Auto")}
          help={i18nT("settings.hint.toolGroups", undefined, "Auto opens a group while it runs and folds it when it is done. Keep last holds the newest group open until the next one starts or the turn ends. Folded never opens a group by itself.")}>
          <Segmented
            label={t("settings.toolGroups", undefined, "Tool groups")}
            value={toolGroupMode(prefs)}
            onChange={(v) => patch(toolGroupModePrefs(v as ToolGroupMode))}
            options={[
              { value: "auto", label: t("settings.toolGroups.auto", undefined, "Auto") },
              { value: "keep", label: t("settings.toolGroups.keep", undefined, "Keep last open") },
              { value: "folded", label: t("settings.toolGroups.folded", undefined, "Folded") },
            ]}
          />
        </Row>
        {sw("results", t("settings.chatToolReturned", undefined, "Show what a tool returned"), "toolResults", i18nT("settings.hint.toolResultBodies", undefined, "The result, not just that the tool ran."), prefs.toolResults, (v) => patch({ toolResults: v }))}
        {sw("open-last", t("settings.openLastToolCall", undefined, "Open the last call's output"), "openLastToolCall", i18nT("settings.hint.openLastToolCall", undefined, "In any open group, the newest finished call shows its output."), prefs.openLastToolCall, (v) => patch({ openLastToolCall: v }), { disabled: !prefs.toolResults })}
        <Row label={t("settings.chatShowTheseTools", undefined, "Show these tools")} testId="chat-tools" keyName="toolCalls" help={i18nT("settings.chatToolsHelp", undefined, "Other = every remaining tool, including MCP tools. Agent = new subagent sessions.")}>
          <div role="group" aria-label={t("settings.chatShowTheseTools", undefined, "Show these tools")} className="inline-flex flex-wrap gap-0.5 rounded-md border border-[var(--border-secondary)] bg-[var(--bg-tertiary)] p-0.5">
            {toolChips.map((c) => (
              <button key={c.key} type="button" aria-pressed={c.on} onClick={() => c.set(!c.on)} data-testid={`chat-tool-${c.key}`}
                className={`focus-ring min-h-[28px] rounded px-2.5 text-[12px] font-semibold max-sm:min-h-[44px] ${c.on ? "bg-[var(--bg-primary)] text-[var(--text-primary)] shadow-sm" : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}>
                {c.label}
              </button>
            ))}
          </div>
        </Row>
      </Section>

      {files}

      <Advanced label={t("settings.advanced", undefined, "Advanced")} count={(customGroups ?? []).length + 1}>
        <div className="flex flex-col divide-y divide-[var(--border-secondary)] [&>*]:py-2.5">
          {sw("debug", t("settings.chatRawEvents", undefined, "Show raw bridge events"), "debugTools", i18nT("settings.hint.debugEvents", undefined, "Raw traffic between pi and the dashboard (flow:list-flows, resources_discover). Noisy; for debugging."), prefs.debugTools, (v) => patch({ debugTools: v }))}
          {/* One toggle per configured custom event group (incl. the catch-all `other`), in configured
              order; an id absent from prefs resolves to the group's configured default. */}
          {(customGroups ?? []).map((g) => (
            <Row key={g.id} label={g.label} testId={`chat-group-${g.id}`} keyName={`customEventGroups.${g.id}`} help={groupHelp}>
              <Switch label={g.label} checked={prefs.customEventGroups[g.id] ?? g.default} onChange={(v) => patch({ customEventGroups: { [g.id]: v } })} />
            </Row>
          ))}
        </div>
      </Advanced>
      <div className="pb-2">
        <button type="button" className={BTN} data-testid="chat-reset" onClick={resetToDefaults}>
          {t("settings.chatResetDefaults", undefined, "Reset chat display to defaults")}
        </button>
      </div>
    </>
  );
}
