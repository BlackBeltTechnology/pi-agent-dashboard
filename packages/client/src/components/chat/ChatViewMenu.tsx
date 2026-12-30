/**
 * ChatViewMenu — Discord-style "⚙ View ▾" popover for per-session
 * display overrides. Lives in the ChatView toolbar; sends
 * `setSessionDisplayPrefs` WS messages.
 *
 * Seven headed sections (`Block`), two kinds of control: `Toggle` (a native
 * checkbox drawn as an equal-width cell) and `Picker` (one choice, all options
 * visible). Short labels are explained by the `?` of their heading; the long
 * wording is the cell's `title`.
 *
 * See change: configurable-chat-display, keep-last-tool-call-open (D6).
 */

import { useDeclaredToolCallCategories } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import {
  RESERVED_OTHER_GROUP,
  SHIPPED_CUSTOM_EVENT_GROUPS,
} from "@blackbelt-technology/pi-dashboard-shared/custom-event-groups.js";
import type {
  DisplayPrefs,
  NotifyMinLevel,
  PartialDisplayPrefs,
  ToolGroupMode,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import {
  DISPLAY_PRESETS,
  mergeDisplayPrefs,
  NOTIFY_MIN_LEVELS,
  normalizeNotifyMinLevel,
  toolGroupMode,
  toolGroupModePrefs,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { mdiCheck, mdiCog } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDisplayPrefs } from "../../hooks/useDisplayPrefs.js";
import { usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useCustomEventGroups } from "../../lib/state/custom-event-groups.js";
import { useDisplayPrefsContext } from "../../lib/state/DisplayPrefsContext.js";
import { usePopoverBoundary } from "../../lib/state/PopoverBoundaryContext.js";
// From their own files, not the kit barrel: keeps this lazy chunk small.
import { HelpTip } from "../settings/kit/HelpTip.js";
import { Segmented } from "../settings/kit/Segmented.js";

type ToolCallPatch = Partial<DisplayPrefs["toolCalls"]>;
type CustomEventGroupsPatch = Partial<DisplayPrefs["customEventGroups"]>;
type DisplayPrefsPatch =
  Partial<Omit<DisplayPrefs, "toolCalls" | "customEventGroups">> & {
    toolCalls?: ToolCallPatch;
    customEventGroups?: CustomEventGroupsPatch;
  };

interface Props {
  sessionId: string;
  /** WS send function (from App via prop drilling / shared `send`). */
  send: (msg: {
    type: "setSessionDisplayPrefs";
    sessionId: string;
    override: PartialDisplayPrefs | null;
  }) => void;
  /**
   * Current sparse override on the session (`session.displayPrefsOverride`).
   * Used to compute the deep-merged override on each toggle (so partial
   * fields accumulate rather than replacing each other).
   */
  currentOverride: PartialDisplayPrefs | undefined;
  /**
   * Icon-only 44 px trigger (mobile session header). The default trigger is a
   * 32 px chip whose label hides below a 760 px header container.
   * See change: reorganize-session-header.
   */
  iconOnly?: boolean;
}

/** Order-insensitive identity of an override; `null`, `undefined` and `{}` are all "no override". */
function overrideKey(o: PartialDisplayPrefs | null | undefined): string {
  if (!o) return "";
  const sortDeep = (v: unknown): unknown =>
    v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortDeep((v as Record<string, unknown>)[k])]))
      : v;
  const s = JSON.stringify(sortDeep(o));
  return s === "{}" ? "" : s;
}

export function ChatViewMenu({ sessionId, send, currentOverride, iconOnly = false }: Props): React.ReactElement {
  const { global } = useDisplayPrefsContext();
  const prefs = useDisplayPrefs(sessionId);
  const customGroups = useCustomEventGroups();
  // Tool-call categories loaded plugins declare (manifest `toolCallCategories`): one toggle each.
  const toolCategories = useDeclaredToolCallCategories();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Measure against the chat pane (offset `overflow-hidden` in split/board
  // layouts), not the viewport, so the `right-0` popover flips before its label
  // column is guillotined by the pane edge. See change: fix-popover-container-clip.
  const boundaryRef = usePopoverBoundary();
  const { flipUp, maxHeight, minHeight, anchorRight, maxWidth } = usePopoverFlip(triggerRef, {
    open,
    estimatedWidth: 320, // w-80 natural width
    // The menu (seven sections) never fits a 200px strip: always open toward the
    // side with more room (the trigger sits in the session header → down).
    threshold: Number.POSITIVE_INFINITY,
    boundaryRef,
  });
  const [setGlobalError, setSetGlobalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) { if (e.key === "Escape") setOpen(false); }
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Last override sent but not yet echoed back (`undefined` = none in flight). The popover
  // stays open after Reset, so an edit can follow before the echo; basing it on the sent
  // value keeps it from resurrecting the cleared override.
  // See change: fix-dock-peek-join-and-view-menu-close.
  // Cleared only by the MATCHING echo: an older echo arriving later must not drop it.
  const sentRef = useRef<PartialDisplayPrefs | null | undefined>(undefined);
  // The menu instance is reused across sessions: a value pending for the old one never applies.
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed by the bound session
  useEffect(() => {
    sentRef.current = undefined;
  }, [sessionId]);
  useEffect(() => {
    if (sentRef.current !== undefined && overrideKey(currentOverride) === overrideKey(sentRef.current)) {
      sentRef.current = undefined;
    }
  }, [currentOverride]);

  const patch = useCallback((delta: DisplayPrefsPatch) => {
    const base = sentRef.current === undefined ? currentOverride : (sentRef.current ?? undefined);
    const next: PartialDisplayPrefs = {
      ...(base ?? {}),
      ...delta,
    };
    if (delta.toolCalls) {
      next.toolCalls = { ...(base?.toolCalls ?? {}), ...delta.toolCalls };
    }
    if (delta.customEventGroups) {
      next.customEventGroups = {
        ...(base?.customEventGroups ?? {}),
        ...delta.customEventGroups,
      };
    }
    sentRef.current = next;
    send({ type: "setSessionDisplayPrefs", sessionId, override: next });
  }, [currentOverride, send, sessionId]);

  const clearOverride = useCallback(() => {
    // Keeps the popover open: the user sees the rows return to global.
    // See change: fix-dock-peek-join-and-view-menu-close.
    sentRef.current = null;
    send({ type: "setSessionDisplayPrefs", sessionId, override: null });
  }, [send, sessionId]);

  /** Promote this session's effective view to the global default, then drop the override. */
  const setAsGlobal = useCallback(async () => {
    if (saving) return;
    setSetGlobalError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/preferences/display", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(prefs),
        credentials: "include",
      });
      if (!res.ok) throw new Error(String(res.status));
    } catch {
      setSetGlobalError(i18nT("session.setAsGlobalFailed", undefined, "Could not save as global."));
      return;
    } finally {
      setSaving(false);
    }
    clearOverride();
  }, [saving, prefs, clearOverride]);

  // ONE sameness rule (`differs`) drives the row dots, the footer count, the
  // trigger dot, and whether Reset / Set as global are enabled.
  // Same baseline `useDisplayPrefs` merges onto: unseeded global → standard preset.
  const baseline = global ?? DISPLAY_PRESETS.standard;
  const isOverridden = useCallback(
    (key: keyof Omit<DisplayPrefs, "toolCalls">) => differs(currentOverride?.[key], baseline[key]),
    [currentOverride, baseline],
  );
  const isToolCallOverridden = useCallback(
    (key: string) => differs(currentOverride?.toolCalls?.[key], baseline.toolCalls[key] ?? toolCategories.find((c) => c.id === key)?.default),
    [currentOverride, baseline],
  );
  const isCustomGroupOverridden = useCallback(
    (gid: string) => differs(currentOverride?.customEventGroups?.[gid], baseline.customEventGroups[gid]),
    [currentOverride, baseline],
  );

  const changedCount = useMemo(() => countChanged(currentOverride, baseline), [currentOverride, baseline]);
  const hasChanges = changedCount > 0;
  const modeOverridden = isToolGroupModeChanged(currentOverride, baseline);


  return (
    <div ref={ref} className="relative inline-block">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        className={
          iconOnly
            ? "inline-flex items-center justify-center min-w-[44px] min-h-[44px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)] rounded-md"
            : "inline-flex items-center gap-1.5 min-h-8 px-2.5 text-xs font-semibold text-[var(--text-primary)] bg-[var(--bg-tertiary)] border border-[var(--border-secondary)] hover:bg-[var(--bg-hover)] rounded-md whitespace-nowrap @max-[760px]:px-0 @max-[760px]:min-w-8 @max-[760px]:justify-center"
        }
        title={i18nT("common.viewOptions", undefined, "View options")}
        aria-label={iconOnly ? i18nT("common.viewOptions", undefined, "View options") : undefined}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <Icon path={mdiCog} size={iconOnly ? 0.83 : 0.67} className="shrink-0" />
        {!iconOnly && <span className="@max-[760px]:sr-only">{i18nT("common.view", undefined, "View")}</span>}
        {hasChanges && (
          <span
            data-testid="chat-view-modified-pill"
            role="img"
            aria-label={i18nT("session.thisSessionHasItsOwnView", undefined, "This session has its own view preferences")}
            className="ml-0.5 inline-block h-1.5 w-1.5 rounded-full bg-amber-400"
            title={i18nT("session.thisSessionHasItsOwnView", undefined, "This session has its own view preferences")}
          />
        )}
      </button>
      {open && (
        <>
        {/* Phone: scrim behind the bottom sheet. */}
        <div
          data-testid="chat-view-scrim"
          aria-hidden
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-[var(--bg-overlay)] sm:hidden"
        />
        <div
          data-testid="chat-view-popover"
          role="dialog"
          aria-label={i18nT("common.viewOptions", undefined, "View options")}
          style={{ maxHeight, minHeight, maxWidth }}
          className={`absolute z-30 flex w-80 flex-col overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded-lg shadow-lg text-xs ${
            anchorRight ? "right-0" : "left-0"
          } ${flipUp ? "bottom-full mb-1" : "top-full mt-1"} max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:z-50 max-sm:m-0 max-sm:w-auto max-sm:rounded-b-none max-sm:max-h-[75vh]! max-sm:min-h-0! max-sm:max-w-none!`}
        >
          <div data-testid="chat-view-list" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-3">
          {/* Locked while Set as global is pending: an edit made mid-save would be wiped by the override clear. */}
          <fieldset data-testid="chat-view-rows" disabled={saving} className="m-0 flex min-w-0 flex-col divide-y divide-[var(--border-subtle)] border-0 p-0">
            <ViewSections
              prefs={prefs}
              customGroups={customGroups ?? []}
              toolCategories={toolCategories}
              modeOverridden={modeOverridden}
              isOverridden={isOverridden}
              isToolCallOverridden={isToolCallOverridden}
              isCustomGroupOverridden={isCustomGroupOverridden}
              patch={patch}
            />
          </fieldset>
          </div>
          <div
            data-testid="chat-view-footer"
            className="flex shrink-0 items-center gap-2 border-t border-[var(--border-primary)] px-3 py-2 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]"
          >
            <span className="flex-1 text-[11px] text-[var(--text-tertiary)]">
              {setGlobalError ? (
                <span data-testid="chat-view-set-global-error" className="text-[var(--severity-error-fg)]">{setGlobalError}</span>
              ) : hasChanges ? (
                i18nT("session.viewChangedCount", { n: changedCount }, `${changedCount} changed`)
              ) : null}
            </span>
            <button
              type="button"
              data-testid="chat-view-reset"
              disabled={!hasChanges || saving}
              onClick={clearOverride}
              title={i18nT("settings.useGlobalSettings", undefined, "Use global settings")}
              className="rounded px-1 py-1 text-[var(--accent-text)] hover:underline disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline max-sm:min-h-[44px]"
            >
              {i18nT("common.reset", undefined, "Reset")}
            </button>
            <button
              type="button"
              data-testid="chat-view-set-global"
              disabled={!hasChanges || saving}
              onClick={() => void setAsGlobal()}
              className="rounded bg-[var(--accent-solid)] px-2.5 py-1 font-medium text-white disabled:opacity-50 disabled:cursor-not-allowed max-sm:min-h-[44px]"
            >
              {i18nT("session.setAsGlobal", undefined, "Set as global")}
            </button>
          </div>
        </div>
        </>
      )}
    </div>
  );
}

interface ViewSectionsProps {
  prefs: DisplayPrefs;
  customGroups: ReadonlyArray<{ id: string; label: string; default: boolean }>;
  toolCategories: ReturnType<typeof useDeclaredToolCallCategories>;
  modeOverridden: boolean;
  isOverridden: (key: keyof Omit<DisplayPrefs, "toolCalls">) => boolean;
  isToolCallOverridden: (key: string) => boolean;
  isCustomGroupOverridden: (groupId: string) => boolean;
  patch: (delta: DisplayPrefsPatch) => void;
}

/** The seven headed sections, in menu order. */
function ViewSections({
  prefs,
  customGroups,
  toolCategories,
  modeOverridden,
  isOverridden,
  isToolCallOverridden,
  isCustomGroupOverridden,
  patch,
}: ViewSectionsProps) {
  const other = i18nT("viewMenu.other", undefined, "Other");
  const typeNames = [
    i18nT("common.read", undefined, "Read"),
    i18nT("terminal.bash", undefined, "Bash"),
    i18nT("viewMenu.edit", undefined, "Edit"),
    ...toolCategories.map((c) => c.label),
  ];
  const extensionGroups = customGroups.map((g) => ({ ...g, ...eventGroupLabel(g) }));
  const extensionNames = extensionGroups.filter((g) => g.id !== RESERVED_OTHER_GROUP.id).map((g) => g.short);
  return (
    <>
      <Block
        title={i18nT("viewMenu.messages", undefined, "Messages")}
        help={[
          [i18nT("viewMenu.tokens", undefined, "Tokens"), i18nT("viewMenu.help.tokens", undefined, "token counts and cost of the session")],
          [i18nT("viewMenu.context", undefined, "Context"), i18nT("viewMenu.help.context", undefined, "how full the context window is")],
          [i18nT("viewMenu.turnInfo", undefined, "Turn info"), i18nT("viewMenu.help.turnInfo", undefined, "a line between turns")],
          [i18nT("viewMenu.files", undefined, "Files"), i18nT("viewMenu.help.files", undefined, "table of the files each turn changed")],
          [i18nT("viewMenu.outside", undefined, "Outside"), i18nT("viewMenu.help.outside", undefined, "also list files outside the workspace")],
        ]}
      >
        <Cells>
          <Toggle label={i18nT("viewMenu.tokens", undefined, "Tokens")} hint={i18nT("common.tokenStatsBar", undefined, "Token stats bar")} value={prefs.tokenStatsBar} marked={isOverridden("tokenStatsBar")} onChange={(v) => patch({ tokenStatsBar: v })} />
          <Toggle label={i18nT("viewMenu.context", undefined, "Context")} hint={i18nT("common.contextUsageBar", undefined, "Context usage bar")} value={prefs.contextUsageBar} marked={isOverridden("contextUsageBar")} onChange={(v) => patch({ contextUsageBar: v })} />
          <Toggle label={i18nT("viewMenu.turnInfo", undefined, "Turn info")} hint={i18nT("session.turnMetadata", undefined, "Turn metadata")} value={prefs.turnMetadata} marked={isOverridden("turnMetadata")} onChange={(v) => patch({ turnMetadata: v })} />
          <Toggle label={i18nT("viewMenu.files", undefined, "Files")} hint={i18nT("common.changeSummaryTable", undefined, "Per-turn change summary")} value={prefs.changeSummaryTable} marked={isOverridden("changeSummaryTable")} onChange={(v) => patch({ changeSummaryTable: v })} />
          <Toggle disabled={!prefs.changeSummaryTable} label={i18nT("viewMenu.outside", undefined, "Outside")} hint={i18nT("common.showOutOfCwdSessionDiffs", undefined, "Show out-of-workspace diffs")} value={prefs.showOutOfCwdSessionDiffs} marked={isOverridden("showOutOfCwdSessionDiffs")} onChange={(v) => patch({ showOutOfCwdSessionDiffs: v })} />
        </Cells>
      </Block>
      <Block
        title={i18nT("viewMenu.reasoning", undefined, "Reasoning")}
        help={[
          [i18nT("viewMenu.show", undefined, "Show"), i18nT("viewMenu.help.show", undefined, "the model's thinking")],
          [i18nT("viewMenu.keepOpen", undefined, "Keep open"), i18nT("viewMenu.help.keepOpen", undefined, "do not fold it until the turn ends")],
          [i18nT("viewMenu.fullHeight", undefined, "Full height"), i18nT("viewMenu.help.fullHeight", undefined, "no inner scroll box")],
        ]}
      >
        <Cells>
          <Toggle label={i18nT("viewMenu.show", undefined, "Show")} hint={i18nT("session.reasoningBlocks", undefined, "Reasoning blocks")} value={prefs.reasoning} marked={isOverridden("reasoning")} onChange={(v) => patch({ reasoning: v })} />
          <Toggle disabled={!prefs.reasoning} label={i18nT("viewMenu.keepOpen", undefined, "Keep open")} hint={i18nT("session.keepReasoningOpenUntilTurnEnds", undefined, "Keep reasoning open until turn ends")} value={prefs.keepReasoningOpenUntilTurnEnds} marked={isOverridden("keepReasoningOpenUntilTurnEnds")} onChange={(v) => patch({ keepReasoningOpenUntilTurnEnds: v })} />
          <Toggle disabled={!prefs.reasoning} label={i18nT("viewMenu.fullHeight", undefined, "Full height")} hint={i18nT("settings.reasoningInlineFlow", undefined, "Inline reasoning flow")} value={prefs.reasoningInlineFlow} marked={isOverridden("reasoningInlineFlow")} onChange={(v) => patch({ reasoningInlineFlow: v })} />
        </Cells>
      </Block>
      <Block
        title={i18nT("viewMenu.toolGroups", undefined, "Tool groups")}
        help={[
          [i18nT("viewMenu.auto", undefined, "Auto"), i18nT("viewMenu.help.auto", undefined, "open while running, fold when done")],
          [i18nT("viewMenu.keepLast", undefined, "Keep last"), i18nT("viewMenu.help.keepLast", undefined, "the newest group stays open until the next one starts or the turn ends")],
          [i18nT("viewMenu.folded", undefined, "Folded"), i18nT("viewMenu.help.folded", undefined, "never open by itself")],
          [i18nT("viewMenu.results", undefined, "Results"), i18nT("viewMenu.help.results", undefined, "show what a tool returned")],
          [i18nT("viewMenu.openLast", undefined, "Open last"), i18nT("viewMenu.help.openLast", undefined, "in an open group, show the last finished call's output")],
        ]}
      >
        <Picker
          testId="tool-group-mode"
          label={i18nT("viewMenu.toolGroups", undefined, "Tool groups")}
          value={toolGroupMode(prefs)}
          marked={modeOverridden}
          options={[
            { value: "auto", label: i18nT("viewMenu.auto", undefined, "Auto") },
            { value: "keep", label: i18nT("viewMenu.keepLast", undefined, "Keep last") },
            { value: "folded", label: i18nT("viewMenu.folded", undefined, "Folded") },
          ]}
          onChange={(v) => patch(toolGroupModePrefs(v as ToolGroupMode))}
        />
        <Cells>
          <Toggle label={i18nT("viewMenu.results", undefined, "Results")} hint={i18nT("common.toolResultBodies", undefined, "Tool result bodies")} value={prefs.toolResults} marked={isOverridden("toolResults")} onChange={(v) => patch({ toolResults: v })} />
          <Toggle disabled={!prefs.toolResults} label={i18nT("viewMenu.openLast", undefined, "Open last")} hint={i18nT("settings.openLastToolCall", undefined, "Open the last call's output")} value={prefs.openLastToolCall} marked={isOverridden("openLastToolCall")} onChange={(v) => patch({ openLastToolCall: v })} />
        </Cells>
      </Block>
      <Block
        title={i18nT("viewMenu.toolTypes", undefined, "Tool types")}
        help={[
          [typeNames.join(", "), i18nT("viewMenu.help.toolTypes", undefined, "show these calls in the chat")],
          [other, i18nT("viewMenu.help.otherTools", undefined, "every other tool, including MCP tools")],
        ]}
      >
        <Cells>
          <Toggle label={i18nT("common.read", undefined, "Read")} value={prefs.toolCalls.read} marked={isToolCallOverridden("read")} onChange={(v) => patch({ toolCalls: { read: v } })} />
          <Toggle label={i18nT("terminal.bash", undefined, "Bash")} value={prefs.toolCalls.bash} marked={isToolCallOverridden("bash")} onChange={(v) => patch({ toolCalls: { bash: v } })} />
          <Toggle label={i18nT("viewMenu.edit", undefined, "Edit")} hint={i18nT("common.editWrite", undefined, "Edit / Write")} value={prefs.toolCalls.edit} marked={isToolCallOverridden("edit")} onChange={(v) => patch({ toolCalls: { edit: v } })} />
          {toolCategories.map((c) => (
            <Toggle
              key={`${c.pluginId}:${c.id}`}
              label={c.label}
              value={prefs.toolCalls[c.id] ?? c.default}
              marked={isToolCallOverridden(c.id)}
              onChange={(v) => patch({ toolCalls: { [c.id]: v } })}
            />
          ))}
          <Toggle label={other} name={i18nT("viewMenu.otherTools", undefined, "Other tools")} value={prefs.toolCalls.generic} marked={isToolCallOverridden("generic")} onChange={(v) => patch({ toolCalls: { generic: v } })} />
        </Cells>
      </Block>
      {/* One toggle per configured custom event group, in configured order,
          including the catch-all `other`. An id absent from prefs resolves
          to the group's configured default. See change:
          add-custom-event-group-filters. */}
      <Block
        title={i18nT("viewMenu.extensions", undefined, "Extensions")}
        help={[
          ...(extensionNames.length > 0
            ? [[extensionNames.join(", "), i18nT("viewMenu.help.extensions", undefined, "entries these extensions add to the chat")] as HelpLine]
            : []),
          [other, i18nT("viewMenu.help.otherEntries", undefined, "entries from any other extension")],
        ]}
      >
        <Cells>
          {extensionGroups.map((g) => (
            <Toggle
              key={g.id}
              label={g.short}
              name={g.name}
              hint={g.label}
              value={prefs.customEventGroups[g.id] ?? g.default}
              marked={isCustomGroupOverridden(g.id)}
              onChange={(v) => patch({ customEventGroups: { [g.id]: v } })}
            />
          ))}
        </Cells>
      </Block>
      <Block
        title={i18nT("common.notifications", undefined, "Notifications")}
        help={[
          [notifyMinLevelLabel("all"), i18nT("viewMenu.help.notifyAll", undefined, "every extension message")],
          [notifyMinLevelLabel("success"), i18nT("viewMenu.help.notifySuccess", undefined, "results and problems, no chatter")],
          [notifyMinLevelLabel("warnings"), i18nT("viewMenu.help.notifyWarnings", undefined, "warnings and failures")],
          [notifyMinLevelLabel("errors"), i18nT("viewMenu.help.notifyErrors", undefined, "failures only; these always show")],
        ]}
      >
        <Picker
          testId="notify-min-level"
          label={i18nT("common.notifications", undefined, "Notifications")}
          value={normalizeNotifyMinLevel(prefs.notifyMinLevel)}
          marked={isOverridden("notifyMinLevel")}
          options={NOTIFY_MIN_LEVELS.map((stop) => ({ value: stop, label: notifyMinLevelLabel(stop) }))}
          onChange={(v) => patch({ notifyMinLevel: v as NotifyMinLevel })}
        />
      </Block>
      <Block
        title={i18nT("viewMenu.layout", undefined, "Layout")}
        help={[
          [i18nT("viewMenu.motion", undefined, "Motion"), i18nT("viewMenu.help.motion", undefined, "animate new rows")],
          [i18nT("viewMenu.statusLine", undefined, "Status line"), i18nT("viewMenu.help.statusLine", undefined, "keep the running-process line's space when idle")],
          [i18nT("viewMenu.debug", undefined, "Debug"), i18nT("viewMenu.help.debug", undefined, "raw bridge events")],
        ]}
      >
        <Cells>
          <Toggle label={i18nT("viewMenu.motion", undefined, "Motion")} hint={i18nT("common.chatMotion", undefined, "Fluid chat motion")} value={prefs.chatMotion} marked={isOverridden("chatMotion")} onChange={(v) => patch({ chatMotion: v })} />
          <Toggle label={i18nT("viewMenu.statusLine", undefined, "Status line")} hint={i18nT("common.reserveProcessLineAtIdle", undefined, "Reserve process line at idle")} value={prefs.reserveProcessLineAtIdle} marked={isOverridden("reserveProcessLineAtIdle")} onChange={(v) => patch({ reserveProcessLineAtIdle: v })} />
          <Toggle label={i18nT("viewMenu.debug", undefined, "Debug")} hint={i18nT("common.debugEvents", undefined, "Debug events")} value={prefs.debugTools} marked={isOverridden("debugTools")} onChange={(v) => patch({ debugTools: v })} />
        </Cells>
      </Block>
    </>
  );
}

/** The sameness rule: a stored override value is "changed" only when it differs from global. */
function differs(value: unknown, globalValue: unknown): boolean {
  return value !== undefined && value !== globalValue;
}

/** Entries of `override` that `differs` from `base`, one level of nested arms per key. */
function countDiffering(override: object, base: Record<string, unknown>): number {
  return Object.entries(override).filter(([k, v]) => differs(v, base[k])).length;
}

/** The two booleans behind the tool-group picker are one control: changed = the effective MODE differs. */
function isToolGroupModeChanged(override: PartialDisplayPrefs | undefined, global: DisplayPrefs): boolean {
  return toolGroupMode(mergeDisplayPrefs(global, override)) !== toolGroupMode(global);
}

/** Controls that `differs` from the baseline (nested arms per key; the tool-group mode once). */
function countChanged(override: PartialDisplayPrefs | undefined, global: DisplayPrefs): number {
  if (!override) return 0;
  const g = global as unknown as Record<string, unknown>;
  const { toolGroupDefaultCollapsed: _folded, keepLastToolGroupOpen: _keep, ...rest } = override;
  return Object.entries(rest).reduce((n, [k, v]) => {
    if (v && typeof v === "object") return n + countDiffering(v, (g[k] ?? {}) as Record<string, unknown>);
    return n + (differs(v, g[k]) ? 1 : 0);
  }, isToolGroupModeChanged(override, global) ? 1 : 0);
}

/** Short label of one `notifyMinLevel` stop. */
function notifyMinLevelLabel(value: NotifyMinLevel): string {
  switch (value) {
    case "all":
      return i18nT("viewMenu.notify.all", undefined, "All");
    case "success":
      return i18nT("viewMenu.notify.success", undefined, "Outcomes");
    case "warnings":
      return i18nT("viewMenu.notify.warnings", undefined, "Problems");
    case "errors":
      return i18nT("viewMenu.notify.errors", undefined, "Failures");
  }
}

/** Short label of a shipped event group; a group the user (or a plugin) labelled keeps its own label. */
function eventGroupLabel(group: { id: string; label: string }): { short: string; name?: string } {
  const shipped = [...SHIPPED_CUSTOM_EVENT_GROUPS, RESERVED_OTHER_GROUP].find((g) => g.id === group.id);
  if (shipped?.label === group.label) {
    switch (group.id) {
      case "memory":
        return { short: i18nT("viewMenu.memory", undefined, "Memory") };
      case "search":
        return { short: i18nT("viewMenu.web", undefined, "Web") };
      case "goals":
        return { short: i18nT("viewMenu.goals", undefined, "Goals") };
      case RESERVED_OTHER_GROUP.id:
        return {
          short: i18nT("viewMenu.other", undefined, "Other"),
          name: i18nT("viewMenu.otherEntries", undefined, "Other entries"),
        };
    }
  }
  return { short: group.label };
}

/** Marks a control whose session value differs from global; sits in the corner, so it never moves the label. */
function OverrideDot({ className }: { className: string }) {
  return (
    <span
      title={i18nT("common.overridesGlobal", undefined, "Overrides global")}
      className={`absolute h-1.5 w-1.5 rounded-full bg-amber-400 ${className}`}
    />
  );
}

type HelpLine = [name: string, text: string];

/** One headed section. The heading row is the help tip's containing block, so the tip spans the menu. */
function Block({ title, help, children }: { title: string; help: HelpLine[]; children: React.ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
      <div className="relative flex items-center gap-0.5 pl-1.5">
        <h3 className="text-[11px] font-semibold text-[var(--text-secondary)]">{title}</h3>
        <HelpTip label={title} fill>
          {help.map(([name, text]) => (
            <span key={name} className="block py-0.5 [overflow-wrap:anywhere]">
              <b className="font-semibold">{name}</b>: {text}
            </span>
          ))}
        </HelpTip>
      </div>
      {children}
    </section>
  );
}

function Cells({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-3 gap-1">{children}</div>;
}

/** On/off control: an equal-width cell with a fixed tick slot, over an invisible native checkbox that fills the cell. */
function Toggle({
  label,
  name = label,
  hint = label,
  value,
  marked,
  disabled,
  onChange,
}: {
  /** Visible short label. */
  label: string;
  /** Accessible name; contains `label`. */
  name?: string;
  /** Long wording, shown as the cell's `title`. */
  hint?: string;
  value: boolean;
  marked: boolean;
  disabled?: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label
      title={hint}
      className={`relative flex min-h-[28px] min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[12px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--focus-ring)] has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50 max-sm:min-h-[44px] ${
        value ? "bg-[var(--bg-tertiary)] font-medium text-[var(--text-primary)]" : "text-[var(--text-secondary)] hover:bg-[var(--bg-hover)]"
      }`}
    >
      <input
        type="checkbox"
        aria-label={name}
        checked={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="absolute inset-0 m-0 size-full cursor-[inherit] opacity-0"
      />
      <span aria-hidden className="inline-flex w-3 shrink-0 text-[var(--accent-text)]">
        {value && <Icon path={mdiCheck} size={0.5} />}
      </span>
      <span className="truncate">{label}</span>
      {marked && <OverrideDot className="right-1 top-1" />}
    </label>
  );
}

/** One-of-many control with every option visible. */
function Picker({
  testId,
  label,
  value,
  options,
  marked,
  onChange,
}: {
  testId: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  marked: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div data-testid={testId} data-overridden={marked ? "true" : "false"} className="relative">
      <Segmented fill label={label} value={value} options={options} onChange={onChange} />
      {marked && <OverrideDot className="-right-0.5 -top-0.5" />}
    </div>
  );
}
