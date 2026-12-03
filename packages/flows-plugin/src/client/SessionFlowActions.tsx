import { usePluginSend, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import React, { useMemo } from "react";
import { formatRemaining, nearestExpiry, openQuestions, waitingState } from "../flow-questions.js";
import type { FlowState } from "../types.js";
import { AskSessionButton, AskSessionProvider, useAskSessionApi } from "./AskSession.js";
import { openQuestionIds } from "./ask-session-store.js";
import { FlowActivityBadge } from "./FlowActivityBadge.js";
import { useFlowsSessionState } from "./FlowsSessionStateContext.js";
import { makeSafeSend } from "./send-safe.js";
import { useMinuteClock } from "./useMinuteClock.js";

/**
 * FLOWS-subcard body: flow STATUS only — `FlowActivityBadge` (with Abort while
 * running, and the waiting variants plus **Ask session** while steps wait on
 * parent questions) when the session has a flow state, else null. The flow actions
 * (Run / Open / New-Edit / Delete), their dialogs and the edit-mode reconcile
 * live in `SessionFlowMenuClaim`. See change: add-session-actions-flyout (D12).
 */
export function SessionFlowActions({
  flowState,
  onAbortFlow,
  sessionId,
  flowStates,
}: {
  /** Current flow state for this session. Drives the status pill. */
  flowState?: FlowState | null;
  /** Dispatch the `flow.abort` plugin_action. Called by the running-flow pill's Abort button. */
  onAbortFlow?: () => void;
  /** Session id: enables **Ask session** for open parent questions. */
  sessionId?: string;
  /** Every run of the session (Ask session keeps their open questions). */
  flowStates?: ReadonlyMap<string, FlowState>;
}) {
  if (!flowState) return null;
  if (!sessionId) return <FlowBadge flowState={flowState} onAbortFlow={onAbortFlow} />;
  return (
    <AskSessionProvider sessionId={sessionId} openIds={openQuestionIds([flowState, ...(flowStates?.values() ?? [])])}>
      <FlowBadge flowState={flowState} onAbortFlow={onAbortFlow} />
    </AskSessionProvider>
  );
}

/** The badge with the waiting / mixed variants and one 30 s clock.
 *  See change: adopt-flow-parent-mailbox (D6). */
function FlowBadge({ flowState, onAbortFlow }: { flowState: FlowState; onAbortFlow?: () => void }) {
  const t = useT();
  const api = useAskSessionApi();
  // Compute running-flow badge inputs from flowState.
  // See change: fix-flows-plugin-polish (A5 + A6).
  const agents = flowState.agents;
  const done = Array.from(agents.values()).filter(
    (a) => a.status === "complete" || a.status === "error" || a.status === "blocked",
  ).length;
  const running = flowState.status === "running";
  const open = running ? openQuestions(flowState) : [];
  const expiry = running ? nearestExpiry(flowState) : undefined;
  const now = useMinuteClock(expiry !== undefined);
  const w = running ? waitingState(flowState) : null;
  const ids = open.map((q) => q.id);
  const unsent = api ? api.unsent(ids) : [];
  return (
    <FlowActivityBadge
      flowName={flowState.flowName}
      agentsDone={done}
      agentsTotal={agents.size}
      status={flowState.status}
      onAbort={running ? onAbortFlow : undefined}
      waiting={w ? { ...w, remaining: expiry !== undefined ? formatRemaining(expiry, now, t) : null } : null}
      askSession={
        api && ids.length > 0 ? (
          <AskSessionButton
            size="line"
            testId="flow-badge-ask-session"
            view={{ note: "unread", disabled: unsent.length === 0, sent: false }}
            onAsk={() => api.ask(unsent)}
          />
        ) : null
      }
    />
  );
}

/**
 * Slot-consumer wrapper for the `session-card-flows` claim (FLOWS subcard).
 * Reads the per-session flow state and dispatches abort via pluginContext.send.
 * Visibility is gated by `shouldRenderFlowsSubcard` (any flow event). See change:
 * pluginize-flows-via-registry, add-session-actions-flyout.
 */
export function SessionFlowActionsClaim({ session }: { session: DashboardSession }) {
  const { flowState, flowStates } = useFlowsSessionState(session.id);
  const send = usePluginSend();
  const safeSend = useMemo(() => makeSafeSend(send), [send]);
  return (
    <SessionFlowActions
      flowState={flowState}
      sessionId={session.id}
      flowStates={flowStates}
      onAbortFlow={() => {
        // Abort also closes the running slot run by runId, so it never reopens.
        // See change: fix-flow-reattach-per-run-state (D6).
        const msgs: Record<string, unknown>[] = [{ type: "plugin_action", pluginId: "flows", sessionId: session.id, action: "flow.abort" }];
        if (flowState?.status === "running" && flowState.runId) {
          msgs.push({ type: "plugin_action", pluginId: "flows", sessionId: session.id, action: "flow.dismiss-summary", payload: { runId: flowState.runId } });
        }
        for (const m of msgs) safeSend(m);
      }}
    />
  );
}
