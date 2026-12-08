/**
 * Builds the {@link FolderSettingsActions} the Folder settings "Folder" section runs, from the app's
 * live state. Pure: `App` calls it once per `DirectorySettings` mount. The live-session rule and the
 * project-init prompt match the sidebar's folder card (`SessionList`), so the page and the card agree.
 * See change: redesign-settings-ux-and-onboarding (task 16.3).
 */
import type { Workspace } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { initializeSpawnOpts } from "../../lib/spawn/spawn-opts.js";
import type { FolderSettingsActions } from "./FolderActionsSection.js";

const PROJECT_INIT_PROMPT = "/skill:project-init";
const norm = (p: string) => p.replace(/[\\/]+$/, "");

export function buildFolderSettingsActions(cwd: string, deps: {
  sessions: Iterable<DashboardSession>;
  pinnedDirectories: ReadonlyArray<string>;
  workspaces: ReadonlyArray<Workspace>;
  send: FolderSettingsActions["send"];
  onPin?: (cwd: string) => void;
  onUnpin?: (cwd: string) => void;
  onRemoveFromWorkspace?: (workspaceId: string, cwd: string) => void;
  onShutdown?: (sessionId: string) => void;
  onSpawnSession?: (cwd: string, attachProposal?: string, opts?: ReturnType<typeof initializeSpawnOpts>) => void;
}): FolderSettingsActions {
  const key = norm(cwd);
  return {
    pinned: deps.pinnedDirectories.some((p) => norm(p) === key),
    workspaceId: deps.workspaces.find((w) => w.folders.some((f) => norm(f) === key))?.id,
    liveSessions: [...deps.sessions].filter((s) => norm(s.cwd) === key && s.status !== "ended"),
    send: deps.send,
    onPin: deps.onPin,
    onUnpin: deps.onUnpin,
    onRemoveFromWorkspace: deps.onRemoveFromWorkspace,
    onShutdown: deps.onShutdown,
    onInitializeProject: deps.onSpawnSession ? (c) => deps.onSpawnSession?.(c, undefined, initializeSpawnOpts(c, PROJECT_INIT_PROMPT)) : undefined,
  };
}
