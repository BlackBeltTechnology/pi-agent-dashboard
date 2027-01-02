/**
 * Dialogs that send the user to the Releases page: a consented update attempt
 * that failed (Download click → restart), and a manual check on an install that
 * cannot update itself. Every Electron dependency is passed in, so the module is testable
 * without an Electron runtime; main.ts wires the real `dialog.showMessageBox`,
 * `safeOpenExternal` and the quit-state reset.
 *
 * See change: add-macos-update-zip (D5), add-linux-install-methods (D6).
 */
import type { UpdateFailureInfo } from "./app-updater.js";

/** Public Releases page — matches electron-builder.yml `publish` (build-config-parity.test.ts). */
export const RELEASES_URL = "https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases";

export interface ReleasesDialogDeps {
  showMessageBox: (options: {
    type: "warning" | "info";
    title: string;
    message: string;
    detail: string;
    buttons: string[];
    defaultId: number;
    cancelId: number;
  }) => Promise<{ response: number }>;
  openExternal: (url: string) => void;
}

export interface UpdateFailureDialogDeps extends ReleasesDialogDeps {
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

/** Manual check on a .deb install: no claim about being current, only where updates come from. */
export async function showNoSelfUpdateDialog(deps: ReleasesDialogDeps): Promise<void> {
  const { response } = await deps.showMessageBox({
    type: "info",
    title: "Check for Updates",
    message: "This install does not update itself",
    detail: "Update PI Dashboard by installing the new package from the Releases page.",
    buttons: ["Open Releases Page", "Close"],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) deps.openExternal(RELEASES_URL);
}
