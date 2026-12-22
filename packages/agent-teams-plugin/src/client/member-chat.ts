/**
 * Opening a member's live chat, and loading a session that is not the selected one.
 * The chat is a `team-chat:<sessionId>` tab of the host's split pane; below the width
 * where the host shows two panes side by side, the member's own session opens instead.
 * See change: agent-teams-docked-panel.
 */
import { openPluginTabRoute, usePluginSend, useSelectedSessionId, useShellConnectionStatus } from "@blackbelt-technology/dashboard-plugin-runtime";
import { useEffect } from "react";
import { closeMemberView } from "./panel-state.js";
import { sessionPath } from "./routes.js";

/** `editor-pane-tab` path prefix; the manifest repeats it. */
export const TEAM_CHAT_PREFIX = "team-chat";
/** From this width the host shows chat and pane side by side; narrower, the pane would replace the chat. */
const SIDE_BY_SIDE = "(min-width: 1024px)";

const teamChatPath = (memberSessionId: string): string => `${TEAM_CHAT_PREFIX}:${memberSessionId}`;
/** The member session of a tab path. */
export const memberSessionOf = (path: string): string => path.slice(TEAM_CHAT_PREFIX.length + 1);

type Navigate = Parameters<typeof openPluginTabRoute>[0];

/** Open `memberSessionId` beside the chat of `sessionId`. */
export function openMemberChat(navigate: Navigate, sessionId: string, memberSessionId: string): void {
  closeMemberView();
  if (globalThis.matchMedia?.(SIDE_BY_SIDE).matches) openPluginTabRoute(navigate, sessionId, [teamChatPath(memberSessionId)]);
  else navigate(sessionPath(memberSessionId));
}

/**
 * Ask the shell for a session's history. The shell subscribes the selected session on its
 * own; any other one is requested here, and again after every reconnect.
 */
export function useSessionHistory(sessionId: string | undefined): void {
  const send = usePluginSend();
  const connected = useShellConnectionStatus() === "connected";
  const selected = useSelectedSessionId() === sessionId;
  useEffect(() => {
    if (!sessionId || !connected || selected) return;
    void Promise.resolve(send({ type: "subscribe", sessionId, lastSeq: 0 })).catch((err: unknown) => console.error("[agent-teams] member history request failed:", err));
  }, [sessionId, connected, selected, send]);
}
