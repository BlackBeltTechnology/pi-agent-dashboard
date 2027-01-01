/**
 * The session most recently selected in this page load — the relay badge's pane
 * target while no session is selected (a phone shows the app bar only then).
 *
 * Recorded by `BrowserRelayFeed`, which stays mounted when a collapsed sidebar
 * unmounts the badge. See change: add-app-bar-status-slot (D4).
 */
import { useSelectedSessionId, useSessionState } from "@blackbelt-technology/dashboard-plugin-runtime";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useEffect } from "react";

let lastSelected: string | undefined;

/** Called ONLY by `BrowserRelayFeed`. */
export function useRecordLastSession(): void {
  const selected = useSelectedSessionId();
  useEffect(() => {
    if (selected) lastSelected = selected;
  }, [selected]);
}

/** Selected session, else the last selected one that still exists; `undefined` = no target. */
export function useTargetSession(): { id: string; name: string } | undefined {
  const selected = useSelectedSessionId();
  const id = selected ?? lastSelected;
  const session = useSessionState(id ?? "");
  if (!id || (!selected && !session)) return undefined;
  return { id, name: session ? sessionName(session) : id.slice(0, 8) };
}

/** Same order as the shell's session names: name, first message, folder. */
function sessionName(s: DashboardSession): string {
  return s.name?.trim() || s.firstMessage?.trim().slice(0, 50) || s.cwd?.split(/[\\/]/).pop() || s.id.slice(0, 8);
}

export function __resetLastSessionForTests(): void {
  lastSelected = undefined;
}
