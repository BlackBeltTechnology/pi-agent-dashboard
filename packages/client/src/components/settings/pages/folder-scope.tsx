/**
 * Folder scope of a settings page: Folder settings renders the SAME page modules as Settings, wrapped
 * in this provider so a page can switch to its per-folder behaviour (`useFolderScope()` is `null` in
 * global Settings). See change: redesign-settings-ux-and-onboarding (tasks 16.1, 16.4).
 */
import type { GroupByMode, GroupByPrefs } from "@blackbelt-technology/pi-dashboard-shared/session-group-by.js";
import { createContext, type ReactNode, useContext } from "react";

export interface FolderScope {
  /** Absolute folder path the page edits. */
  cwd: string;
  /** Leaf name of the folder (header, "As in <name>"). */
  name: string;
  /** Server-owned grouping prefs + the per-folder setter (`null` = use default); absent = row hidden. */
  groupByPrefs?: GroupByPrefs;
  onSetFolderGroupBy?: (path: string, mode: GroupByMode | null) => void;
}

const FolderScopeCtx = createContext<FolderScope | null>(null);
export const FolderScopeProvider = ({ value, children }: { value: FolderScope; children: ReactNode }) => (
  <FolderScopeCtx.Provider value={value}>{children}</FolderScopeCtx.Provider>
);
export const useFolderScope = (): FolderScope | null => useContext(FolderScopeCtx);

/** Leaf name of a path (`/a/b/` → `b`; `/` → `/`). */
export function folderLeafName(cwd: string): string {
  const parts = cwd.replace(/[\\/]+$/, "").split(/[\\/]/);
  return parts[parts.length - 1] || cwd;
}
