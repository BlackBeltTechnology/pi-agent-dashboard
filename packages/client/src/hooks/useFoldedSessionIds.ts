/**
 * The sessions the sidebar shows inside another session's card instead of as a card of
 * their own. Empty on phones (the phone card has no subcards) and while a list filter is
 * active (a match must show its own card). See change: agent-teams-docked-panel.
 */
import { useCardSectionHasContent } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { folderKeyForSession, resolveCardSectionVisible } from "@blackbelt-technology/pi-dashboard-shared/card-sections.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { useMemo } from "react";
import { foldedSessionIds } from "../lib/session/session-grouping.js";
import { useCardSectionPrefs } from "../lib/state/CardSectionsContext.js";
import { useMobile } from "./useMobile.js";

const NONE: ReadonlySet<string> = new Set();

export function useFoldedSessionIds(sessions: ReadonlyArray<DashboardSession>, filterActive: boolean): ReadonlySet<string> {
  const isMobile = useMobile();
  const prefs = useCardSectionPrefs();
  const hasContent = useCardSectionHasContent();
  return useMemo(() => {
    if (isMobile || filterActive) return NONE;
    return foldedSessionIds(
      sessions,
      (parent, sectionId) => resolveCardSectionVisible(prefs, folderKeyForSession(parent), sectionId) && hasContent(sectionId, parent),
    );
  }, [sessions, isMobile, filterActive, prefs, hasContent]);
}
