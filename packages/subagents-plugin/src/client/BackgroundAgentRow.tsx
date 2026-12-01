/**
 * BackgroundAgentRow — ONE row for a background subagent, used by the dock's background
 * group, the AgentControl tool renderer and both producer chat-entry renderers.
 *
 * Built on the shell's `ComposerDockRow` plus one latest line. The icon shows the state
 * (design D4): tray while running, `?` when asking (the question as the latest line), tick
 * when finished (first result line), stop mark when stopped, red mark when failed (the
 * error line), clock while queued. Stop shows only while live and `stoppable`; Open has no
 * new-window icon and is disabled while queued. `oneLine` drops the latest line.
 *
 * Text is rendered as React text nodes only (producer / model text is untrusted).
 *
 * See change: background-subagent-ux (D4).
 */
import { ComposerDockRow, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import {
  mdiAlertCircleOutline,
  mdiCheck,
  mdiClockOutline,
  mdiHelpCircleOutline,
  mdiStopCircleOutline,
  mdiTrayArrowDown,
} from "@mdi/js";
import { Icon } from "@mdi/react";
import { Link } from "wouter";
import { isTerminalSubagentStatus } from "../subagent-types.js";
import type { PluginSubagentState } from "./sessionEventReducer.js";
import { requestSubagentStop, useSubagentStopState } from "./subagentStop.js";
import type { SubagentState } from "./types.js";

/**
 * Copy of the shell's Kill button classes (`ProcessesLaneBody.tsx`
 * `ACTION_BUTTON` + `KILL_BUTTON`; the shell constant is not exported). A test
 * pins it to the shell source so the two cannot drift.
 */
export const DOCK_STOP_BUTTON_CLASS =
  "focus-ring inline-flex items-center gap-1 rounded px-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:text-[var(--text-muted)] disabled:hover:bg-transparent hover:bg-[var(--tint-red-bg)] hover:text-[var(--tint-red-fg)]";

const OPEN_CLASS =
  "focus-ring inline-flex items-center gap-1 rounded px-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent";

export type BackgroundRowState = "queued" | "running" | "asking" | "completed" | "stopped" | "failed";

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

/** Compact duration like the card's elapsed badge. */
const formatRowDuration = (ms: number): string => {
  const sec = Math.max(0, Math.round(ms / 1000));
  return sec < 60 ? `${sec}s` : `${Math.floor(sec / 60)}m ${String(sec % 60).padStart(2, "0")}s`;
};

function rowIcon(state: BackgroundRowState) {
  switch (state) {
    case "asking":
      return <Icon path={mdiHelpCircleOutline} size={0.6} className="text-[var(--severity-warning-fg)]" data-row-icon="asking" />;
    case "completed":
      return <Icon path={mdiCheck} size={0.6} className="text-[var(--severity-success-fg)]" data-row-icon="completed" />;
    case "stopped":
      return <Icon path={mdiStopCircleOutline} size={0.6} className="text-[var(--text-tertiary)]" data-row-icon="stopped" />;
    case "failed":
      return <Icon path={mdiAlertCircleOutline} size={0.6} className="text-[var(--severity-error-fg)]" data-row-icon="failed" />;
    case "queued":
      return <Icon path={mdiClockOutline} size={0.6} data-row-icon="queued" />;
    default:
      return <Icon path={mdiTrayArrowDown} size={0.6} data-row-icon="running" />;
  }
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

function stateMeta(view: BackgroundAgentView, t: Translate): string | undefined {
  switch (view.state) {
    case "queued":
      return view.queuePos !== undefined
        ? t("agentQueuePos", { pos: view.queuePos }, "#{pos} in queue")
        : t("dockPending", undefined, "pending");
    case "asking":
      return t("rowAsking", undefined, "asking");
    case "stopped":
      return t("rowStoppedShort", undefined, "stopped");
    case "failed":
      return t("rowFailed", undefined, "failed");
    case "completed":
      return view.durationMs !== undefined ? formatRowDuration(view.durationMs) : undefined;
    default:
      return undefined; // running: the elapsed time is the meta
  }
}

export interface BackgroundAgentRowProps {
  sessionId: string | undefined;
  view: BackgroundAgentView;
  /** Drop the latest line (long running lists). */
  oneLine?: boolean;
}

/** One background agent row: state icon, meta, Stop, Open and one latest line. */
export function BackgroundAgentRow({ sessionId, view, oneLine = false }: BackgroundAgentRowProps) {
  const t = useT();
  const stopState = useSubagentStopState(sessionId, view.agentId);
  const live = view.state === "running" || view.state === "asking" || view.state === "queued";
  const meta = (live ? stopMeta(stopState?.phase, t) : undefined) ?? stateMeta(view, t);
  const canStop = live && view.stoppable === true && Boolean(sessionId && view.agentId);
  const queued = view.state === "queued";
  const openLabel = t("dockOpenSubagent", { name: view.title, task: view.task ?? "" }, "Open subagent {name}: {task}");
  const stopLabel = queued
    ? t("dockRemoveFromQueueNamed", { name: view.title }, "Remove subagent {name} from queue")
    : t("dockStopNamed", { name: view.title }, "Stop subagent {name}");
  const openText = t("dockOpen", undefined, "Open");
  return (
    <div className="min-w-0" data-testid="background-agent-row" data-state={view.state}>
      <ComposerDockRow
        icon={rowIcon(view.state)}
        title={view.title}
        detail={view.task}
        meta={meta}
        startedAt={view.state === "running" || view.state === "asking" ? view.startedAt : undefined}
        actions={
          view.agentId && sessionId ? (
            <>
              {canStop && (
                <button
                  type="button"
                  disabled={stopState?.phase === "pending"}
                  onClick={() => void requestSubagentStop(sessionId, view.agentId!)}
                  aria-label={stopLabel}
                  title={t("dockStopTitle", undefined, "Stop this subagent (the turn continues)")}
                  className={DOCK_STOP_BUTTON_CLASS}
                >
                  {t("dockStop", undefined, "Stop")}
                </button>
              )}
              {queued ? (
                <button type="button" disabled aria-label={openLabel} title={openLabel} className={OPEN_CLASS}>
                  {openText}
                </button>
              ) : (
                <Link
                  href={`/session/${encodeURIComponent(sessionId)}/subagent/${encodeURIComponent(view.agentId)}`}
                  aria-label={openLabel}
                  title={openLabel}
                  className={OPEN_CLASS}
                >
                  {openText}
                </Link>
              )}
            </>
          ) : undefined
        }
      />
      {view.latest && !oneLine && (
        <div
          data-testid="background-agent-row-latest"
          title={view.latest}
          className={`truncate pb-1 pl-7 pr-2 text-[11px] ${
            view.state === "asking"
              ? "text-[var(--severity-warning-fg)]"
              : view.state === "failed"
                ? "text-[var(--severity-error-fg)]"
                : "italic text-[var(--text-tertiary)]"
          }`}
        >
          {view.latest}
        </div>
      )}
    </div>
  );
}
