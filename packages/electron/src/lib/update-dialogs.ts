/**
 * Dialogs for a consented update attempt that failed (Download click →
 * restart). Every Electron dependency is passed in, so the module is testable
 * without an Electron runtime; main.ts wires the real `dialog.showMessageBox`,
 * `safeOpenExternal` and the quit-state reset.
 *
 * See change: add-macos-update-zip (D5).
 */
import type { UpdateFailureInfo } from "./app-updater.js";

/** Public Releases page — matches electron-builder.yml `publish` (build-config-parity.test.ts). */
export const RELEASES_URL = "https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases";

export interface UpdateFailureDialogDeps {
  showMessageBox: (options: {
    type: "warning";
    title: string;
    message: string;
    detail: string;
    buttons: string[];
    defaultId: number;
    cancelId: number;
  }) => Promise<{ response: number }>;
  openExternal: (url: string) => void;
  /** Undo the "Restart Now" quitting state so closing the window hides to tray again. */
  resetQuitState: () => void;
}

/** Show the failure, its cause and the log path; offer the Releases page. */
export async function showUpdateFailureDialog(info: UpdateFailureInfo, deps: UpdateFailureDialogDeps): Promise<void> {
  deps.resetQuitState();
  const { response } = await deps.showMessageBox({
    type: "warning",
    title: "Update Failed",
    message: `PI Dashboard v${info.version} could not be installed.`,
    detail: `${info.cause}\n\nLog file: ${info.logPath ?? "unavailable"}`,
    buttons: ["Open Releases Page", "Close"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) deps.openExternal(RELEASES_URL);
}
