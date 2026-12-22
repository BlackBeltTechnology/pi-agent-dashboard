/**
 * React bindings of the teams store: `useSyncExternalStore` over stable entry
 * references (an unchanged snapshot — the 304 path — causes no re-render).
 * `useSessionTeam` resolves a session to its team and names the one state every surface renders.
 * See change: add-agent-teams-ui (task 7.1), agent-teams-docked-panel.
 */
import { useSyncExternalStore } from "react";
import type { TeamUiSnapshot } from "../shared/ui-protocol.js";
import { type LookupEntry, type TeamEntry, type TeamsStore, teamsStore } from "./teams-store.js";

/** Cache entry of a team, `undefined` until the store was asked for it. */
export function useTeamEntry(teamId: string | null | undefined, store: TeamsStore = teamsStore): TeamEntry | undefined {
  return useSyncExternalStore(
    store.subscribe,
    () => (teamId ? store.getTeam(teamId) : undefined),
    () => undefined,
  );
}

/** Session → team lookup state (`teamId: null` = the session has no visible team). */
export function useSessionLookup(sessionId: string, store: TeamsStore = teamsStore): LookupEntry | undefined {
  return useSyncExternalStore(
    store.subscribe,
    () => store.getLookup(sessionId),
    () => undefined,
  );
}

export type TeamPhase = "ready" | "loading" | "error" | "not_found" | "none";

/** `none` covers an empty lookup and a team that never resolved (no existence oracle). */
export function teamPhase(lookup: LookupEntry | undefined, entry: TeamEntry | undefined): TeamPhase {
  if (entry?.snapshot) return "ready";
  if (!lookup || lookup.phase === "loading" || (lookup.phase === "resolved" && lookup.teamId && (!entry || entry.phase === "loading"))) return "loading";
  if (lookup.phase === "error" || entry?.phase === "error") return "error";
  return entry?.phase === "not_found" ? "not_found" : "none";
}

export interface SessionTeam {
  phase: TeamPhase;
  snapshot: TeamUiSnapshot | undefined;
  stale: boolean;
  retry: () => void;
}

/** The team of a session. A `TeamsFeeder` for the same session must be mounted by the caller. */
export function useSessionTeam(sessionId: string, store: TeamsStore = teamsStore): SessionTeam {
  const lookup = useSessionLookup(sessionId, store);
  const teamId = lookup?.teamId ?? undefined;
  const entry = useTeamEntry(teamId, store);
  return {
    phase: teamPhase(lookup, entry),
    snapshot: entry?.snapshot,
    stale: entry?.stale === true,
    retry: () => (teamId && lookup?.phase !== "error" ? store.retryTeam(teamId) : store.retrySession(sessionId)),
  };
}
