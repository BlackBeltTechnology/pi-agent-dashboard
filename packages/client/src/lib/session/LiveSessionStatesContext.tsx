/**
 * The shell's live per-session chat states, for a chat of a session that is not the
 * selected one (`ui:chat-view` in a plugin pane). The shell applies prompts, history gaps
 * and optimistic rows to these states only, so a fold of the raw event stream cannot show
 * them. Absent provider (standalone embed) → the consumer folds the stream itself.
 * See change: agent-teams-docked-panel.
 */
import { createContext, useContext } from "react";
import type { SessionState } from "../chat/event-reducer.js";

export interface LiveSessionStates {
  states: ReadonlyMap<string, SessionState>;
  /** Answer an interactive request of any session. */
  respondToUi: (sessionId: string, requestId: string, result?: unknown, cancelled?: boolean) => void;
}

const LiveSessionStatesContext = createContext<LiveSessionStates | null>(null);
export const LiveSessionStatesProvider = LiveSessionStatesContext.Provider;
export const useLiveSessionStates = (): LiveSessionStates | null => useContext(LiveSessionStatesContext);
