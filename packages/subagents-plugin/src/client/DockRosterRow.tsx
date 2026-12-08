/**
 * DockRosterRow — one background subagent in the composer dock's Processes lane: the
 * chat cards' `RosterRow` plus dock-owned controls (`DockRowControls`: elapsed, stop
 * feedback, Stop). `RosterRow` gets no Stop and no timer (design D1).
 *
 *   - running / queued: the compact roster row; controls beside it, wrapping to their own
 *     right-aligned line when they do not fit (phone lanes);
 *   - asking: the full roster row with the "Asks the parent" callout; controls on a
 *     right-aligned line under it. At `max-md` the question clamps to 2 lines with a
 *     "Show full question" / "Show less" toggle, rendered only while it overflows or
 *     is expanded (D5).
 *
 * The wrapper styles `RosterRow`'s inert `data-roster-*` hooks: the title truncates at
 * every width, the `bg-` id hides at `max-md` (D4). It also carries the dock action
 * target floor (`DOCK_ACTION_TARGETS`, a pinned copy of `ComposerDockRow`'s, D7).
 *
 * Text is rendered as React text nodes only (producer / model text is untrusted).
 *
 * See change: dock-background-roster-rows (D1–D5, D7).
 */
import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { DOCK_STOP_BUTTON_CLASS, LIVE_STATE, stopMeta, viewOfSubagent } from "./BackgroundAgentRow.js";
import { RosterRow, type RosterView, resolveOpenAgent } from "./RosterRow.js";
import type { PluginSubagentState } from "./sessionEventReducer.js";
import { requestSubagentStop, useSubagentStopState } from "./subagentStop.js";
import type { SubagentState } from "./types.js";

type Translate = ReturnType<typeof useT>;

/**
 * Copy of `ComposerDockRow`'s private `ACTION_TARGETS` (24×24 px, 44×44 at `max-md`).
 * A source-pin test compares the strings so the two cannot drift.
 */
export const DOCK_ACTION_TARGETS = [
  "[&_button]:min-h-6 [&_button]:min-w-6 max-md:[&_button]:min-h-11 max-md:[&_button]:min-w-11",
  "[&_a]:min-h-6 [&_a]:min-w-6 max-md:[&_a]:min-h-11 max-md:[&_a]:min-w-11",
  "[&_[role=button]]:min-h-6 [&_[role=button]]:min-w-6 max-md:[&_[role=button]]:min-h-11 max-md:[&_[role=button]]:min-w-11",
  // Centre the glyph inside the enlarged target.
  "[&_button]:inline-flex [&_button]:items-center [&_button]:justify-center [&_a]:inline-flex [&_a]:items-center [&_a]:justify-center",
].join(" ");

/**
 * Title ellipsis at every width; no `bg-` id on a phone (D4). The id also shrinks to an
 * ellipsis, so a narrow lane on a wide screen (where `max-md` does not apply) still keeps
 * the pill and Open inside the row.
 */
const ROW_HOOKS =
  "[&_[data-roster-title]]:min-w-0 [&_[data-roster-title]]:shrink [&_[data-roster-title]]:truncate [&_[data-roster-id]]:min-w-0 [&_[data-roster-id]]:shrink [&_[data-roster-id]]:truncate max-md:[&_[data-roster-id]]:hidden";

/** Phone clamp of the question text while collapsed (D5). */
const QUESTION_CLAMP = "max-md:[&_[data-roster-question]]:line-clamp-2";

/** Copy of `ComposerDockRow`'s `formatElapsed` (source-pinned): `5s` · `1m 03s` · `1h 02m`. */
export function formatDockElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  if (total < 60) return `${total}s`;
  const minutes = Math.floor(total / 60);
  if (minutes < 60) return `${minutes}m ${String(total % 60).padStart(2, "0")}s`;
  return `${Math.floor(minutes / 60)}h ${String(minutes % 60).padStart(2, "0")}m`;
}

/** Leaf: owns the 1 s tick so nothing above it re-renders. No `aria-live`. */
function DockElapsed({ startedAt }: { startedAt: number }) {
  const [now, setNow] = useState(() => Date.now());
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new start time restarts the tick.
  useEffect(() => {
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  return (
    <span data-testid="background-dock-row-elapsed" className="shrink-0 whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
      {formatDockElapsed(now - startedAt)}
    </span>
  );
}

/** Roster view of a live background subagent (D2). `subagents` is the session map (Open rule). */
function dockRosterView(sub: SubagentState, subagents: ReadonlyMap<string, SubagentState>, t: Translate): RosterView {
  const v = viewOfSubagent(sub);
  const p = sub as PluginSubagentState;
  const view: RosterView = {
    key: sub.id,
    title: v.title,
    type: sub.type,
    task: v.task,
    state: LIVE_STATE[v.state],
    bgId: p.backgroundId,
  };
  if (v.state === "queued") {
    view.activity =
      v.queuePos !== undefined ? t("agentQueuePos", { pos: v.queuePos }, "#{pos} in queue") : t("dockPending", undefined, "pending");
    view.openDisabledReason = t("dockQueuedOpenReason", undefined, "Waiting for a slot");
    return view;
  }
  if (v.state === "running") view.activity = v.latest;
  if (v.state === "asking" && p.asking) view.question = { id: p.asking.questionId, text: p.asking.question };
  view.openAgentId = resolveOpenAgent(subagents, { agentId: sub.id, bgId: p.backgroundId });
  return view;
}

/** Dock-owned controls: elapsed (running / asking), stop feedback, Stop (when `stoppable`). */
function DockRowControls({ sessionId, sub, className = "" }: { sessionId: string; sub: SubagentState; className?: string }) {
  const t = useT();
  const stopState = useSubagentStopState(sessionId, sub.id);
  const v = viewOfSubagent(sub);
  const feedback = stopMeta(stopState?.phase, t);
  const timed = (v.state === "running" || v.state === "asking") && v.startedAt !== undefined;
  const stopLabel =
    v.state === "queued"
      ? t("dockRemoveFromQueueNamed", { name: v.title }, "Remove subagent {name} from queue")
      : t("dockStopNamed", { name: v.title }, "Stop subagent {name}");
  if (!timed && !feedback && sub.stoppable !== true) return null;
  return (
    <span data-testid="background-dock-row-controls" className={`flex items-center gap-1 text-xs ${className}`}>
      {feedback && (
        <span data-testid="background-dock-row-stop-feedback" className="shrink-0 whitespace-nowrap text-[var(--text-secondary)]">
          {feedback}
        </span>
      )}
      {timed && <DockElapsed startedAt={v.startedAt!} />}
      {sub.stoppable === true && (
        <button
          type="button"
          disabled={stopState?.phase === "pending"}
          onClick={() => void requestSubagentStop(sessionId, sub.id)}
          aria-label={stopLabel}
          title={t("dockStopTitle", undefined, "Stop this subagent (the turn continues)")}
          className={DOCK_STOP_BUTTON_CLASS}
        >
          {t("dockStop", undefined, "Stop")}
        </button>
      )}
    </span>
  );
}

/** Phone question toggle state: shown while the clamped question overflows, or while expanded (D5). */
function useQuestionToggle(text: string | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `text` is the re-measure trigger (the node's content changed).
  useLayoutEffect(() => {
    const node = ref.current?.querySelector<HTMLElement>("[data-roster-question]");
    if (!node || expanded) {
      if (!node) setOverflows(false);
      return;
    }
    const measure = () => setOverflows(node.scrollHeight > node.clientHeight);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(node);
    return () => ro.disconnect();
  }, [text, expanded]);
  return { ref, expanded, setExpanded, showToggle: Boolean(text) && (expanded || overflows) };
}

/** One background dock row: roster row + dock controls in one `background-dock-row` wrapper. */
export function DockRosterRow({
  sessionId,
  sub,
  subagents,
}: {
  sessionId: string;
  sub: SubagentState;
  subagents: ReadonlyMap<string, SubagentState>;
}) {
  const t = useT();
  const view = dockRosterView(sub, subagents, t);
  const toggle = useQuestionToggle(view.question?.text);
  if (view.state !== "asking") {
    return (
      <div
        data-testid="background-dock-row"
        data-state={view.state}
        className={`flex min-w-0 flex-wrap items-center ${ROW_HOOKS} ${DOCK_ACTION_TARGETS}`}
      >
        <div className="min-w-0 flex-[1_1_18rem] overflow-hidden">
          <RosterRow sessionId={sessionId} view={view} compact />
        </div>
        <DockRowControls sessionId={sessionId} sub={sub} className="ml-auto shrink-0 pr-1" />
      </div>
    );
  }
  return (
    <div
      ref={toggle.ref}
      data-testid="background-dock-row"
      data-state={view.state}
      className={`min-w-0 ${ROW_HOOKS} ${toggle.expanded ? "" : QUESTION_CLAMP} ${DOCK_ACTION_TARGETS}`}
    >
      <RosterRow sessionId={sessionId} view={view} />
      <div className="flex items-center justify-end gap-1 pb-1 pr-1">
        {toggle.showToggle && (
          <button
            type="button"
            data-testid="background-dock-row-question-toggle"
            aria-expanded={toggle.expanded}
            onClick={() => toggle.setExpanded(!toggle.expanded)}
            className="focus-ring mr-auto ml-11 rounded text-[11px] font-medium text-[var(--accent-text)] hover:underline"
          >
            {toggle.expanded
              ? t("dockShowLess", undefined, "Show less")
              : t("dockShowFullQuestion", undefined, "Show full question")}
          </button>
        )}
        <DockRowControls sessionId={sessionId} sub={sub} className="shrink-0" />
      </div>
    </div>
  );
}
