/**
 * Side-thread (`/btw`) capability gate — pure decisions, no I/O.
 *
 * ONE rule, enforced where the server sends `send_prompt` to a session
 * (`piGateway.sendToSession`) and again by the browser handlers so the sender
 * gets a visible explanation: a `btw_command`, or any prompt whose text
 * `parseBtwCommand` recognises, only reaches a session that reported
 * `capabilities.btw === 1` (ACP, bridge-less, team-confined, old-bridge and
 * resuming-not-yet-hydrated sessions never do). Non-`/btw` prompts are never
 * touched.
 *
 * See change: add-btw-side-thread (design D2).
 */
import { isBtwCommandText, parseBtwCommand } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { ServerToExtensionMessage } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";

/** Feedback for a refused side-thread command or `/btw` prompt. */
export const BTW_UNAVAILABLE_MESSAGE =
  "Side thread unavailable for this session — it needs a pi session running the side-thread-capable dashboard bridge (not available for ACP, team or older sessions).";

/** Feedback for a browser-origin `/btw:inject` / `/btw:summarize` prompt (old client, no preview). */
export const BTW_UPDATE_DASHBOARD_MESSAGE =
  "Update the dashboard: hand-off from the side thread needs the preview in the latest dashboard, so /btw:inject and /btw:summarize were not sent.";

/** The one capability test: `session_register.capabilities.btw === 1`, copied onto the record. */
export function hasBtwCapability(session: Pick<DashboardSession, "capabilities"> | undefined): boolean {
  return session?.capabilities?.btw === 1;
}

/**
 * Gate for any `send_prompt`-shaped message to `session`. Null = allowed
 * (including every non-`/btw` prompt); otherwise the refusal text.
 */
export function btwSendRefusal(
  session: Pick<DashboardSession, "capabilities"> | undefined,
  msg: { type: string; text?: unknown },
): string | null {
  if (msg.type !== "send_prompt" || !isBtwCommandText(msg.text)) return null;
  return hasBtwCapability(session) ? null : BTW_UNAVAILABLE_MESSAGE;
}

/**
 * Browser-origin extra rule: hand-off prompt text means an old client that
 * skipped the preview. Null = fine.
 */
export function btwBrowserPromptRefusal(text: unknown): string | null {
  if (typeof text !== "string") return null;
  return parseBtwCommand(text)?.kind === "handoff" ? BTW_UPDATE_DASHBOARD_MESSAGE : null;
}

/**
 * Gate for a typed `btw_command` (browser). Unknown and ended sessions are
 * rejected like a missing capability; null = may forward to the bridge.
 */
export function btwCommandRefusal(
  session: Pick<DashboardSession, "capabilities" | "status"> | undefined,
): string | null {
  if (!session || session.status === "ended") return BTW_UNAVAILABLE_MESSAGE;
  return hasBtwCapability(session) ? null : BTW_UNAVAILABLE_MESSAGE;
}

/** Minimal deps to surface a refusal in a session's chat as `command_feedback`. */
export interface BtwFeedbackDeps {
  eventStore: { insertEvent(sessionId: string, event: any): number; getEvent?(sessionId: string, seq: number): any };
  broadcastEvent(sessionId: string, seq: number, event: any): void;
}

/** Store + fan out a `command_feedback` error (never logs the prompt text). */
export function emitBtwRefusalFeedback(
  deps: BtwFeedbackDeps,
  sessionId: string,
  message: string,
  command = "send_prompt",
): void {
  try {
    const event = {
      eventType: "command_feedback",
      timestamp: Date.now(),
      data: { command, status: "error", message },
    };
    const seq = deps.eventStore.insertEvent(sessionId, event);
    deps.broadcastEvent(sessionId, seq, deps.eventStore.getEvent?.(sessionId, seq) ?? event);
  } catch (err) {
    console.warn("[btw-gate] failed to surface side-thread refusal:", err);
  }
}

/** Deps for a server-originated `send_prompt` (plugin send, initial prompt, pending resume). */
export interface BtwPromptSendDeps extends BtwFeedbackDeps {
  sessionManager: { get(id: string): Pick<DashboardSession, "capabilities"> | undefined };
  piGateway: { sendToSession(sessionId: string, msg: ServerToExtensionMessage): boolean };
}

/**
 * Send a non-browser `send_prompt`. A `/btw` prompt for a session without the
 * capability is refused here with an explanation in the session's chat
 * (`piGateway.sendToSession` would refuse it too, silently); everything else
 * goes straight to `sendToSession`. Returns whether it was transmitted.
 */
export function sendPromptExplainingBtwRefusal(
  deps: BtwPromptSendDeps,
  sessionId: string,
  msg: Extract<ServerToExtensionMessage, { type: "send_prompt" }>,
): boolean {
  const refusal = btwSendRefusal(deps.sessionManager.get(sessionId), msg);
  if (refusal !== null) {
    emitBtwRefusalFeedback(deps, sessionId, refusal);
    return false;
  }
  return deps.piGateway.sendToSession(sessionId, msg);
}
