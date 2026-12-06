/**
 * ChatViewMenu — Discord-style "⚙ View ▾" popover for per-session
 * display overrides. Lives in the ChatView toolbar; sends
 * `setSessionDisplayPrefs` WS messages.
 *
 * See change: configurable-chat-display.
 */

import { useDeclaredToolCallCategories } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import type {
  DisplayPrefs,
  NotifyMinLevel,
  PartialDisplayPrefs,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import {
  DISPLAY_PRESETS,
  NOTIFY_MIN_LEVELS,
  normalizeNotifyMinLevel,
} from "@blackbelt-technology/pi-dashboard-shared/display-prefs.js";
import { mdiCircleSmall, mdiCog } from "@mdi/js";
import { Icon } from "@mdi/react";
import type React from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useDisplayPrefs } from "../../hooks/useDisplayPrefs.js";
import { usePopoverFlip } from "../../hooks/usePopoverFlip.js";
import { t as i18nT } from "../../lib/i18n/i18n.js";
import { useCustomEventGroups } from "../../lib/state/custom-event-groups.js";
import { useDisplayPrefsContext } from "../../lib/state/DisplayPrefsContext.js";
import { usePopoverBoundary } from "../../lib/state/PopoverBoundaryContext.js";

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
    estimatedWidth: 288, // w-72 natural width (fits the notify select's longest label)
    // The menu (~20 rows) never fits a 200px strip: always open toward the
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
          className={`absolute z-30 flex w-72 flex-col overflow-hidden bg-[var(--bg-secondary)] border border-[var(--border-secondary)] rounded-lg shadow-lg text-xs ${
            anchorRight ? "right-0" : "left-0"
          } ${flipUp ? "bottom-full mb-1" : "top-full mt-1"} max-sm:fixed max-sm:inset-x-0 max-sm:top-auto max-sm:bottom-0 max-sm:z-50 max-sm:m-0 max-sm:w-auto max-sm:rounded-b-none max-sm:max-h-[75vh]! max-sm:min-h-0! max-sm:max-w-none!`}
        >
          <div data-testid="chat-view-list" className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-2">
          {/* Locked while Set as global is pending: an edit made mid-save would be wiped by the override clear. */}
          <fieldset data-testid="chat-view-rows" disabled={saving} className="m-0 min-w-0 border-0 p-0">
          <Row label={i18nT("common.tokenStatsBar", undefined, "Token stats bar")} value={prefs.tokenStatsBar} marked={isOverridden("tokenStatsBar")} onChange={(v) => patch({ tokenStatsBar: v })} />
          <Row label={i18nT("common.contextUsageBar", undefined, "Context usage bar")} value={prefs.contextUsageBar} marked={isOverridden("contextUsageBar")} onChange={(v) => patch({ contextUsageBar: v })} />
          <Row label={i18nT("session.reasoningBlocks", undefined, "Reasoning blocks")} value={prefs.reasoning} marked={isOverridden("reasoning")} onChange={(v) => patch({ reasoning: v })} />
          <Row label={i18nT("session.keepReasoningOpenUntilTurnEnds", undefined, "Keep reasoning open until turn ends")} value={prefs.keepReasoningOpenUntilTurnEnds} marked={isOverridden("keepReasoningOpenUntilTurnEnds")} onChange={(v) => patch({ keepReasoningOpenUntilTurnEnds: v })} />
          <Row label={i18nT("settings.reasoningInlineFlow", undefined, "Inline reasoning flow")} value={prefs.reasoningInlineFlow} marked={isOverridden("reasoningInlineFlow")} onChange={(v) => patch({ reasoningInlineFlow: v })} />
          <Row label={i18nT("common.chatMotion", undefined, "Fluid chat motion")} value={prefs.chatMotion} marked={isOverridden("chatMotion")} onChange={(v) => patch({ chatMotion: v })} />
          <Row label={i18nT("common.keepToolGroupsCollapsed", undefined, "Keep tool groups collapsed")} value={prefs.toolGroupDefaultCollapsed} marked={isOverridden("toolGroupDefaultCollapsed")} onChange={(v) => patch({ toolGroupDefaultCollapsed: v })} />
          <Row label={i18nT("common.toolResultBodies", undefined, "Tool result bodies")} value={prefs.toolResults} marked={isOverridden("toolResults")} onChange={(v) => patch({ toolResults: v })} />
          <Row label={i18nT("session.turnMetadata", undefined, "Turn metadata")} value={prefs.turnMetadata} marked={isOverridden("turnMetadata")} onChange={(v) => patch({ turnMetadata: v })} />
          <Row label={i18nT("common.changeSummaryTable", undefined, "Per-turn change summary")} value={prefs.changeSummaryTable} marked={isOverridden("changeSummaryTable")} onChange={(v) => patch({ changeSummaryTable: v })} />
          <Row label={i18nT("common.showOutOfCwdSessionDiffs", undefined, "Show out-of-workspace diffs")} value={prefs.showOutOfCwdSessionDiffs} marked={isOverridden("showOutOfCwdSessionDiffs")} onChange={(v) => patch({ showOutOfCwdSessionDiffs: v })} />
          <Row label={i18nT("common.reserveProcessLineAtIdle", undefined, "Reserve process line at idle")} value={prefs.reserveProcessLineAtIdle} marked={isOverridden("reserveProcessLineAtIdle")} onChange={(v) => patch({ reserveProcessLineAtIdle: v })} />
          <Row label={i18nT("common.debugEvents", undefined, "Debug events")} value={prefs.debugTools} marked={isOverridden("debugTools")} onChange={(v) => patch({ debugTools: v })} />
          <SelectRow
            label={i18nT("common.notifications", undefined, "Notifications")}
            value={normalizeNotifyMinLevel(prefs.notifyMinLevel)}
            marked={isOverridden("notifyMinLevel")}
            onChange={(v) => patch({ notifyMinLevel: v })}
          />
          {/* Extension-row visibility — one toggle per configured custom
              event group, in configured order, including the catch-all
              `other`. An id absent from prefs resolves to the group's
              configured default. See change:
              add-custom-event-group-filters. */}
          <div className="text-[var(--text-tertiary)] mb-1">{i18nT("settings.customEventGroups", undefined, "Custom event groups")}</div>
          {(customGroups ?? []).map((g) => (
            <Row
              key={g.id}
              label={g.label}
              value={prefs.customEventGroups[g.id] ?? g.default}
              marked={isCustomGroupOverridden(g.id)}
              onChange={(v) => patch({ customEventGroups: { [g.id]: v } })}
            />
          ))}
          <div className="my-2 border-t border-[var(--border-subtle)]" />
          <div className="text-[var(--text-tertiary)] mb-1">{i18nT("common.toolCalls", undefined, "Tool calls")}</div>
          <Row label={i18nT("common.read", undefined, "Read")} value={prefs.toolCalls.read} marked={isToolCallOverridden("read")} onChange={(v) => patch({ toolCalls: { read: v } })} />
          <Row label={i18nT("terminal.bash", undefined, "Bash")} value={prefs.toolCalls.bash} marked={isToolCallOverridden("bash")} onChange={(v) => patch({ toolCalls: { bash: v } })} />
          <Row label={i18nT("common.editWrite", undefined, "Edit / Write")} value={prefs.toolCalls.edit} marked={isToolCallOverridden("edit")} onChange={(v) => patch({ toolCalls: { edit: v } })} />
          {toolCategories.map((c) => (
            <Row
              key={`${c.pluginId}:${c.id}`}
              label={c.label}
              value={prefs.toolCalls[c.id] ?? c.default}
              marked={isToolCallOverridden(c.id)}
              onChange={(v) => patch({ toolCalls: { [c.id]: v } })}
            />
          ))}
          <Row label={i18nT("common.other", undefined, "Other")} value={prefs.toolCalls.generic} marked={isToolCallOverridden("generic")} onChange={(v) => patch({ toolCalls: { generic: v } })} />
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

/** The sameness rule: a stored override value is "changed" only when it differs from global. */
function differs(value: unknown, globalValue: unknown): boolean {
  return value !== undefined && value !== globalValue;
}

/** Entries of `override` that `differs` from `base`, one level of nested arms per key. */
function countDiffering(override: object, base: Record<string, unknown>): number {
  return Object.entries(override).filter(([k, v]) => differs(v, base[k])).length;
}

/** Override leaves that `differs` from the baseline (nested arms per key). */
function countChanged(override: PartialDisplayPrefs | undefined, global: DisplayPrefs): number {
  if (!override) return 0;
  const g = global as unknown as Record<string, unknown>;
  return Object.entries(override).reduce((n, [k, v]) => {
    if (v && typeof v === "object") return n + countDiffering(v, (g[k] ?? {}) as Record<string, unknown>);
    return n + (differs(v, g[k]) ? 1 : 0);
  }, 0);
}

/** i18n label for one `notifyMinLevel` stop. */
function notifyMinLevelLabel(value: NotifyMinLevel): string {
  switch (value) {
    case "all":
      return i18nT("common.notifyMinLevel.all", undefined, "All");
    case "success":
      return i18nT("common.notifyMinLevel.success", undefined, "Outcomes and problems");
    case "warnings":
      return i18nT("common.notifyMinLevel.warnings", undefined, "Problems only");
    case "errors":
      return i18nT("common.notifyMinLevel.errors", undefined, "Failures only");
  }
}

/**
 * Value-selecting popover row — the first non-boolean control here.
 *
 * Keeps the label-left / control-right rhythm of its boolean siblings and
 * yields the platform picker on mobile. Lands at `min-h-[44px]` (matching
 * `ThinkingLevelSelector`) rather than copying the ~26px `py-1` sibling rows;
 * restyling those siblings is deliberately out of scope (design D8).
 * See change: gate-notify-rows-by-level.
 */
function SelectRow({
  label,
  value,
  marked,
  onChange,
}: {
  label: string;
  value: NotifyMinLevel;
  marked: boolean;
  onChange: (v: NotifyMinLevel) => void;
}) {
  return (
    <label
      data-testid="notify-min-level-row"
      data-overridden={marked ? "true" : "false"}
      className="flex items-center justify-between gap-2 px-2 py-1 min-h-[44px] rounded hover:bg-[var(--bg-hover)] cursor-pointer"
    >
      <span className="flex items-center gap-1 text-[var(--text-secondary)]">
        {marked && (
          <span title={i18nT("common.overridesGlobal", undefined, "Overrides global")} className="text-amber-400 inline-flex">
            <Icon path={mdiCircleSmall} size={0.7} />
          </span>
        )}
        {label}
      </span>
      <select
        data-testid="notify-min-level"
        value={value}
        onChange={(e) => onChange(e.target.value as NotifyMinLevel)}
        className="min-w-0 bg-[var(--bg-tertiary)] border border-[var(--border-subtle)] rounded px-1.5 py-1 text-xs text-[var(--text-primary)]"
      >
        {NOTIFY_MIN_LEVELS.map((stop) => (
          <option key={stop} value={stop}>
            {notifyMinLevelLabel(stop)}
          </option>
        ))}
      </select>
    </label>
  );
}

function Row({
  label,
  value,
  marked,
  onChange,
}: {
  label: string;
  value: boolean;
  marked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 px-2 py-1 rounded hover:bg-[var(--bg-hover)] cursor-pointer max-sm:min-h-[44px]">
      <span className="flex items-center gap-1 text-[var(--text-secondary)]">
        {marked && (
          <span title={i18nT("common.overridesGlobal", undefined, "Overrides global")} className="text-amber-400 inline-flex">
            <Icon path={mdiCircleSmall} size={0.7} />
          </span>
        )}
        {label}
      </span>
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => onChange(e.target.checked)}
        className="accent-blue-500"
      />
    </label>
  );
}
