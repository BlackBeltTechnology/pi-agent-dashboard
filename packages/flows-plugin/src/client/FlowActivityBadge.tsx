/**
 * FlowActivityBadge — renderer for the running-flow status pill.
 *
 * Previously claimed the `session-card-badge` slot (which the shell
 * mounts inside the WORKSPACE subcard — wrong place for flow status).
 * The slot claim was dropped in `fix-flows-plugin-polish`; the badge
 * is now consumed only by `SessionFlowActions` (rendered inside the
 * `session-card-flows` slot, i.e. the FLOWS subcard).
 *
 * See change: fix-flows-plugin-polish (A5).
 */

import { useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { FlowStatus } from "../types.js";
import { mdiAlertCircle, mdiCheckCircle, mdiHelpCircleOutline, mdiLoading, mdiStop, mdiStopCircle } from "@mdi/js";
import { Icon } from "@mdi/react";
import React, { type ReactNode } from "react";

const statusConfig: Record<string, { icon: ReactNode; color: string }> = {
  running: { icon: <Icon path={mdiLoading} size={0.45} className="animate-spin" />, color: "text-[var(--accent-blue-text)]" },
  success: { icon: <Icon path={mdiCheckCircle} size={0.45} />, color: "text-[var(--accent-green-text)]" },
  error: { icon: <Icon path={mdiAlertCircle} size={0.45} />, color: "text-[var(--accent-red-text)]" },
  aborted: { icon: <Icon path={mdiStopCircle} size={0.45} />, color: "text-[var(--accent-orange-text)]" },
};

export interface FlowActivityBadgeProps {
  flowName: string;
  agentsDone?: number;
  agentsTotal?: number;
  status?: FlowStatus;
  /** When provided AND status === "running", renders an "Abort" button after the badge. */
  onAbort?: () => void;
  /** Whole-run waiting state (open parent questions). `waiting`: a static
   *  purple `?`, `· waiting` and the nearest time; `mixed`: spinner, counts and
   *  a purple `?N`. See change: adopt-flow-parent-mailbox (D6). */
  waiting?: { kind: "waiting" | "mixed"; n: number; remaining?: string | null } | null;
  /** **Ask session** control, rendered before Abort while waiting / mixed. */
  askSession?: ReactNode;
}

export function FlowActivityBadge({
  flowName,
  agentsDone,
  agentsTotal,
  status,
  onAbort,
  waiting,
  askSession,
}: FlowActivityBadgeProps) {
  const t = useT();
  const isRunning = status === "running";
  const isWaiting = isRunning && waiting?.kind === "waiting";
  const isMixed = isRunning && waiting?.kind === "mixed";
  const base = statusConfig[status ?? "running"] ?? statusConfig.running;
  const { icon, color } = isWaiting
    ? {
        icon: <Icon path={mdiHelpCircleOutline} size={0.45} aria-label={t("waitingAria", undefined, "waiting for an answer")} />,
        color: "text-[var(--accent-purple-text)]",
      }
    : base;

  return (
    <div className={`text-[11px] flex items-center gap-1 ${color}`}>
      <span className="inline-flex">{icon}</span>
      <span className="truncate flex-1 min-w-0">
        {flowName}
        {isWaiting && (
          <span className="font-medium" title={t("waitingAria", undefined, "waiting for an answer")}>
            {" · "}
            {t("waitingShort", undefined, "waiting")}
          </span>
        )}
        {isRunning && !isWaiting && agentsTotal != null && agentsTotal > 0 && (
          <span className="text-[var(--text-secondary)]"> · {agentsDone ?? 0}/{agentsTotal} agents</span>
        )}
        {!isRunning && (
          <span className="text-[var(--text-secondary)]"> · {status}</span>
        )}
      </span>
      {isWaiting && waiting?.remaining && (
        <span data-testid="flow-badge-remaining" className="text-[var(--text-tertiary)] flex-shrink-0">
          {waiting.remaining}
        </span>
      )}
      {isMixed && waiting && (
        <span
          data-testid="flow-badge-waiting-count"
          title={t("nWaitingForAnswer", { n: waiting.n }, `${waiting.n} waiting for answer`)}
          className="inline-flex items-center gap-0.5 rounded-full border border-[var(--tint-purple-border)] bg-[var(--tint-purple-bg)] px-1 font-medium text-[var(--accent-purple-text)] flex-shrink-0"
        >
          <Icon path={mdiHelpCircleOutline} size={0.4} />
          {waiting.n}
        </span>
      )}
      {(isWaiting || isMixed) && askSession}
      {isRunning && onAbort && (
        <button
          type="button"
          onClick={(e) => { e.stopPropagation(); onAbort(); }}
          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[12px] rounded border border-[var(--tint-red-border)] text-[var(--tint-red-fg)] bg-[var(--tint-red-bg)] hover:brightness-110 transition-colors flex-shrink-0"
          title={t("abortRunningFlow", undefined, "Abort running flow")}
        >
          <Icon path={mdiStop} size={0.4} />
          {t("abort", undefined, "Abort")}
        </button>
      )}
    </div>
  );
}
