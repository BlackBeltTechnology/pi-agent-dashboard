/**
 * BackgroundAgentRow — the background row helpers: the subagent → view mapping
 * (`viewOfSubagent`, `typeLabel`, `queuePositionOf`), the row-state → roster-pill map
 * (`LIVE_STATE`), stop feedback text (`stopMeta`) and the dock Stop button classes.
 * The chat cards and the dock's `DockRosterRow` build their rows from these; the
 * row itself is `RosterRow`.
 *
 * Text is rendered as React text nodes only (producer / model text is untrusted).
 *
 * See change: background-subagent-ux (D4); dock-background-roster-rows (D2, D6).
 */
import type { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import { isTerminalSubagentStatus } from "../subagent-types.js";
import type { RosterState } from "./RosterRow.js";
import type { PluginSubagentState } from "./sessionEventReducer.js";
import type { useSubagentStopState } from "./subagentStop.js";
import type { SubagentState } from "./types.js";

/**
 * Copy of the shell's Kill button classes (`ProcessesLaneBody.tsx`
 * `ACTION_BUTTON` + `KILL_BUTTON`; the shell constant is not exported). A test
 * pins it to the shell source so the two cannot drift.
 */
export const DOCK_STOP_BUTTON_CLASS =
  "focus-ring inline-flex items-center gap-1 rounded px-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)] disabled:hover:bg-transparent hover:bg-[var(--tint-red-bg)] hover:text-[var(--tint-red-fg)]";

export type BackgroundRowState = "queued" | "running" | "asking" | "completed" | "stopped" | "failed";

/** Row state → roster pill state (chat cards and dock rows). */
export const LIVE_STATE: Record<BackgroundRowState, RosterState> = {
  queued: "queued",
  running: "running",
  asking: "asking",
  completed: "done",
  stopped: "stopped",
  failed: "failed",
};

/** What a background row shows. `agentId` absent = a minimal row (no Open / Stop). */
export interface BackgroundAgentView {
  agentId?: string;
  title: string;
  task?: string;
  state: BackgroundRowState;
  /** Run start, shown as elapsed while running. */
  startedAt?: number;
  durationMs?: number;
  /** Live tail, the question, the first result line or the error line. */
  latest?: string;
  /** 1-based queue place while queued; absent = `pending`. */
  queuePos?: number;
  stoppable?: boolean;
}

/**
 * A subagent waiting for a spawn slot. The session map stores no `queued`
 * status (the tool's own details carry it), so waiting is read from the queue
 * fields: a 1-based position and no slot grant yet.
 */
export function queuePositionOf(sub: SubagentState): number | undefined {
  const pos = sub.queuePosition;
  return typeof pos === "number" && Number.isSafeInteger(pos) && pos > 0 && sub.slotGrantedAt === undefined ? pos : undefined;
}

/** Type shown for a row: never the literal `unknown` (legacy stub rows) — falls back to the short id. */
export const typeLabel = (sub: SubagentState): string =>
  sub.type && sub.type !== "unknown" ? sub.type : sub.id.slice(0, 8);

const firstLine = (s: string | undefined): string | undefined => {
  const line = s?.trim().split("\n")[0]?.trim();
  return line || undefined;
};

/** Last characters of the live block / tail / activity (the row truncates visually). */
function liveLine(sub: SubagentState): string | undefined {
  const raw = sub.liveBlock?.text || (sub.liveTail?.kind !== "none" ? sub.liveTail?.text : undefined) || sub.activity;
  if (!raw) return undefined;
  const flat = raw.replace(/\s+/g, " ").trim();
  return flat.length > 200 ? `…${flat.slice(-200)}` : flat || undefined;
}

/** Row state of a subagent map entry. */
function rowStateOf(sub: SubagentState): BackgroundRowState {
  if (sub.status === "completed") return "completed";
  if (sub.status === "stopped") return "stopped";
  if (sub.status === "failed") return "failed";
  // A question proves the agent runs, even before its `started` frame lands.
  if ((sub as PluginSubagentState).asking) return "asking";
  if (sub.status === "created" || queuePositionOf(sub) !== undefined) return "queued";
  return "running";
}

/** Map a subagent state to its row view. */
export function viewOfSubagent(sub: SubagentState): BackgroundAgentView {
  const p = sub as PluginSubagentState;
  const state = rowStateOf(sub);
  const latest =
    state === "asking"
      ? p.asking?.question
      : state === "running"
        ? liveLine(sub)
        : state === "completed"
          ? firstLine(sub.result)
          : state === "failed"
            ? firstLine(sub.error)
            : undefined;
  return {
    agentId: sub.id,
    title: sub.displayName ?? typeLabel(sub),
    task: sub.description || undefined,
    state,
    startedAt: isTerminalSubagentStatus(sub.status) ? undefined : (p.runStartedAt ?? sub.slotGrantedAt ?? sub.startedAt),
    durationMs: sub.durationMs,
    latest,
    queuePos: queuePositionOf(sub),
    stoppable: sub.stoppable === true,
  };
}

type Translate = ReturnType<typeof useT>;
type StopPhase = NonNullable<ReturnType<typeof useSubagentStopState>>["phase"];

/** Stop feedback text for a row, or `undefined` when no stop is in flight. */
export function stopMeta(phase: StopPhase | undefined, t: Translate): string | undefined {
  if (phase === "pending") return t("dockStopping", undefined, "Stopping…");
  if (phase === "unconfirmed") return t("dockStillRunning", undefined, "Still running");
  if (phase === "error") return t("dockStopFailed", undefined, "Stop failed");
  return undefined;
}
