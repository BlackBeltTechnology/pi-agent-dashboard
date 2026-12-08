/**
 * Live app facts the setup flow cannot fetch itself: pinned folders, folders inside workspaces and the
 * two write paths App already owns (`pin_directory`, spawn). App publishes them; the flow and the
 * Settings "Get started" entry read them. Module store (no new persisted state).
 * See change: redesign-settings-ux-and-onboarding (design A5).
 */
import { useSyncExternalStore } from "react";

export interface SetupEnv {
  /** Pinned folder paths (sidebar). */
  pinned: readonly string[];
  /** First folder to start a session in: the first pinned one, else the first in a workspace. */
  firstFolder?: string;
  /** Folders that sit inside a workspace (a workspace folder counts as a project folder). */
  workspaceFolderCount: number;
  /** The Add folder dialog's write path: pins `path` with its "Trust this folder" choice. */
  pinFolder?: (path: string, piTrust: boolean) => void;
  /** Spawns a session in `cwd` with the default model. */
  startSession?: (cwd: string) => void;
}

const EMPTY: SetupEnv = { pinned: [], workspaceFolderCount: 0 };
let env: SetupEnv = EMPTY;
const listeners = new Set<() => void>();

export function publishSetupEnv(next: SetupEnv): void {
  env = next;
  for (const l of listeners) l();
}

/** Test seam. */
export function resetSetupEnv(): void {
  publishSetupEnv(EMPTY);
}

export function useSetupEnv(): SetupEnv {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => env,
    () => EMPTY,
  );
}

/** A folder is pinned or sits in a workspace (Project folder done). */
export function hasProjectFolder(e: Pick<SetupEnv, "pinned" | "workspaceFolderCount">): boolean {
  return e.pinned.length > 0 || e.workspaceFolderCount > 0;
}
