/**
 * Tab-strip label of a `team-chat:<sessionId>` tab. Eager (the host resolves label
 * components from the main entry), so it reads the session stamps only: no store, no icon.
 * See change: agent-teams-docked-panel.
 */
import { useSessionState, useT } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { ReactElement } from "react";
import { memberNameOf } from "./team-refs.js";

export function TeamChatLabel({ path }: { path: string }): ReactElement {
  const t = useT();
  const session = useSessionState(path.slice(path.indexOf(":") + 1));
  return (
    <span className="truncate" data-testid="team-chat-label">
      {memberNameOf(session) ?? t("badgeTeam", undefined, "Team")}
    </span>
  );
}
