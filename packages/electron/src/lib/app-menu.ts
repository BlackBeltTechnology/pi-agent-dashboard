/**
 * Application menu for all platforms.
 * - macOS: App menu (About, Doctor), Edit, View, Window
 * - Windows/Linux: grouped Dashboard (servers, runtime, quit), Edit, View, Help (doctor, updates, about)
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getRuntimeOverlayDir } from "@blackbelt-technology/pi-dashboard-shared/runtime-overlay/state.js";
import { app, BrowserWindow, dialog, Menu, type MenuItemConstructorOptions, shell } from "electron";
import { checkForUpdatesNow, getUpdateLogPath } from "./app-updater.js";
import { buildBrowserRelayMenuItem } from "./browser-host/consent.js";
import { openDoctorWindow } from "./doctor-window.js";
import { openRemoteConnectWindow, useLocalDashboard } from "./remote-connect-window.js";
import { activationTarget, pickLocalFolder, stopUsingLocalFolder } from "./runtime-overlay.js";
import { getActiveRuntimeContext, runRuntimeSwitch } from "./runtime-overlay-main.js";
import { onServersMenuChanged, serversMenuItem } from "./servers-menu.js";
import { showNoSelfUpdateDialog } from "./update-dialogs.js";

/** True when running an unpackaged dev build; hides the update-check item. */
function isDevMode(): boolean {
  return !!process.env.ELECTRON_DEV || !(process as { resourcesPath?: string }).resourcesPath;
}

/**
 * Manual "Check for updates…" handler. Triggers an immediate check and shows
 * the up-to-date / error dialog. The update-available case is handled by the
 * `update-available` event listener registered in main.ts (no duplication).
 */
export async function handleCheckForUpdates(): Promise<void> {
  const result = await checkForUpdatesNow();
  if (result.type === "up-to-date") {
    dialog.showMessageBox({
      type: "info",
      title: "Check for Updates",
      message: "You're up to date",
      detail: `PI Dashboard v${result.version} is the latest version.`,
      buttons: ["OK"],
    });
  } else if (result.type === "pending") {
    // A consented download (or macOS staging) is in flight; checking again
    // could start a second download. See change: add-macos-update-zip (D5).
    dialog.showMessageBox({
      type: "info",
      title: "Check for Updates",
      message: "An update is already downloading",
      detail: `PI Dashboard v${result.version} is already downloading. You will be asked to restart when it is ready.`,
      buttons: ["OK"],
    });
  } else if (result.type === "no-self-update") {
    await showNoSelfUpdateDialog({
      showMessageBox: (options) => dialog.showMessageBox(options),
      openExternal: (url) => {
        shell.openExternal(url).catch((err: unknown) => console.error("[app-menu] could not open the Releases page:", err));
      },
    });
  } else if (result.type === "error") {
    dialog.showMessageBox({
      type: "warning",
      title: "Check for Updates",
      message: "Update check failed",
      detail: result.message,
      buttons: ["OK"],
    });
  }
  // result.type === "update-available": the standard dialog is shown by the
  // autoUpdater "update-available" listener wired in main.ts.
}

/** Reveal the updater log file in the OS file manager. */
function handleViewUpdateLog(): void {
  const logPath = getUpdateLogPath();
  if (logPath) shell.showItemInFolder(logPath);
  else dialog.showMessageBox({ type: "info", title: "Update Log", message: "No update log available.", buttons: ["OK"] });
}

/**
 * Bundled Git for Windows license probe. Returns the THIRD-PARTY-LICENSE.txt
 * path + parsed git version when the bundled git tree is present (win32
 * installs only). See change: embed-git-bash-on-windows.
 */
function bundledGitLicense(): { file: string; version: string } | null {
  const resourcesPath = (process as { resourcesPath?: string }).resourcesPath;
  if (!resourcesPath) return null;
  const file = path.join(resourcesPath, "git", "THIRD-PARTY-LICENSE.txt");
  if (!existsSync(file)) return null;
  let version = "";
  try {
    const m = readFileSync(file, "utf8").match(/^Git version:\s*(.+)$/m);
    if (m) version = m[1].trim();
  } catch { /* ignore */ }
  return { file, version };
}

function showAboutDialog(): void {
  const git = bundledGitLicense();
  const detail =
    `Version ${app.getVersion()}\n\nMonitor and interact with pi agent sessions.\n\n© Blackbelt Technology` +
    (git ? `\n\nBundled Git for Windows v${git.version || "(bundled)"} — GPLv2` : "");
  const buttons = git ? ["OK", "Open Bundled Git License"] : ["OK"];
  dialog
    .showMessageBox({
      type: "info",
      title: `About ${app.name}`,
      message: `${app.name}`,
      detail,
      buttons,
      defaultId: 0,
      cancelId: 0,
    })
    .then((res) => {
      if (git && res.response === 1) shell.openPath(git.file);
    });
}

/**
 * Open the dedicated Doctor BrowserWindow.
 *
 * Replaces the legacy native dialog. Idempotent: a second click focuses
 * the existing window. See change: doctor-rich-output (task 3.6).
 */
export async function showDoctorDialog(): Promise<void> {
  openDoctorWindow();
}

// ── Runtime → local folder (D7: the ONLY way to enable a local source) ──────
// See change: electron-runtime-overlay-updates.

function logRuntimeMenuError(err: unknown): void {
  console.error("[runtime-overlay] menu action failed:", err);
}

function runtimeNotReady(): void {
  dialog
    .showMessageBox({
      type: "info",
      title: "Runtime",
      message: "The dashboard server is not managed by this app yet.",
      buttons: ["OK"],
    })
    .catch(logRuntimeMenuError);
}

async function handleUseLocalFolder(): Promise<void> {
  const active = getActiveRuntimeContext();
  if (!active) return runtimeNotReady();
  const pick = await dialog.showOpenDialog({
    title: "Use local dashboard checkout",
    properties: ["openDirectory"],
    message: "Pick a built pi-agent-dashboard monorepo checkout",
  });
  if (pick.canceled || pick.filePaths.length === 0) return;
  const res = pickLocalFolder(getRuntimeOverlayDir(), pick.filePaths[0]);
  if (!res.ok) {
    const detail =
      res.error === "request_unreadable"
        ? "Open Settings → Updates once so the dashboard records a runtime selection, then try again."
        : `Not a dashboard checkout (${res.detail ?? "missing packages/server/src/cli.ts"}).`;
    await dialog.showMessageBox({ type: "warning", title: "Runtime", message: "Local folder not used", detail, buttons: ["OK"] });
    return;
  }
  active.onResult(await runRuntimeSwitch(res.runtimeId, active.ctx));
}

async function handleStopUsingLocalFolder(): Promise<void> {
  const active = getActiveRuntimeContext();
  if (!active) return runtimeNotReady();
  const dir = getRuntimeOverlayDir();
  stopUsingLocalFolder(dir);
  active.onResult(await runRuntimeSwitch(activationTarget(dir), active.ctx));
}

function runtimeSubmenu(): MenuItemConstructorOptions {
  return {
    label: "Runtime",
    submenu: [
      { label: "Use Local Folder…", click: () => handleUseLocalFolder().catch(logRuntimeMenuError) },
      { label: "Stop Using Local Folder", click: () => handleStopUsingLocalFolder().catch(logRuntimeMenuError) },
    ],
  };
}

/**
 * Windows/Linux application menu: four top-level menus (Dashboard, Edit, View,
 * Help) instead of a flat row. Pure — builds a fresh template each call and
 * never touches `Menu`, so the structure is unit-testable.
 * `isDev` defaults to `isDevMode()`. See change: electron-menu-submenus.
 *
 * @public Consumed by app-menu.test.ts through a mocked dynamic `import()`
 * wrapper that Knip cannot trace.
 */
export function buildWinLinuxMenuTemplate(opts: { isDev?: boolean } = {}): MenuItemConstructorOptions[] {
  const isDev = opts.isDev ?? isDevMode();
  return [
    {
      label: "Dashboard",
      submenu: [
        serversMenuItem(),
        { label: "Connect to Remote Dashboard…", click: () => openRemoteConnectWindow() },
        { label: "Use Local Dashboard", click: () => useLocalDashboard() },
        runtimeSubmenu(),
        buildBrowserRelayMenuItem(),
        { type: "separator" },
        { role: "quit" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
    {
      label: "View",
      submenu: [
        { label: "Reload", accelerator: "CmdOrCtrl+R", click: () => BrowserWindow.getFocusedWindow()?.webContents.reload() },
        { label: "Force Reload", accelerator: "CmdOrCtrl+Shift+R", click: () => BrowserWindow.getFocusedWindow()?.webContents.reloadIgnoringCache() },
        { role: "toggleDevTools" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "togglefullscreen" },
      ],
    },
    {
      label: "Help",
      submenu: [
        { label: "Doctor", click: () => showDoctorDialog() },
        ...(isDev ? [] : [{ label: "Check for Updates…", click: () => handleCheckForUpdates() }]),
        { label: "View Update Log", click: () => handleViewUpdateLog() },
        { type: "separator" },
        { label: "About", click: () => showAboutDialog() },
      ],
    },
  ];
}
let serversMenuWired = false;

export function setupAppMenu(): void {
  // Rebuild the app menu whenever the keyring changes (Servers submenu).
  if (!serversMenuWired) {
    serversMenuWired = true;
    onServersMenuChanged(() => setupAppMenu());
  }
  if (process.platform === "darwin") {
    const template: MenuItemConstructorOptions[] = [
      {
        label: app.name,
        submenu: [
          { label: `About ${app.name}`, click: () => showAboutDialog() },
          { type: "separator" },
          ...(isDevMode() ? [] : [{ label: "Check for Updates…", click: () => handleCheckForUpdates() }]),
          { label: "View Update Log", click: () => handleViewUpdateLog() },
          { type: "separator" },
          { label: "Doctor...", click: () => showDoctorDialog() },
          serversMenuItem(),
          { label: "Connect to Remote Dashboard…", click: () => openRemoteConnectWindow() },
          { label: "Use Local Dashboard", click: () => useLocalDashboard() },
          runtimeSubmenu(),
          buildBrowserRelayMenuItem(),
          { type: "separator" },
          { role: "hide" },
          { role: "hideOthers" },
          { role: "unhide" },
          { type: "separator" },
          { role: "quit" },
        ],
      },
      {
        label: "Edit",
        submenu: [
          { role: "undo" },
          { role: "redo" },
          { type: "separator" },
          { role: "cut" },
          { role: "copy" },
          { role: "paste" },
          { role: "selectAll" },
        ],
      },
      {
        label: "View",
        submenu: [
          { role: "reload" },
          { role: "forceReload" },
          { role: "toggleDevTools" },
          { type: "separator" },
          { role: "resetZoom" },
          { role: "zoomIn" },
          { role: "zoomOut" },
          { type: "separator" },
          { role: "togglefullscreen" },
        ],
      },
      {
        label: "Window",
        submenu: [
          { role: "minimize" },
          { role: "zoom" },
          { type: "separator" },
          { role: "front" },
          { role: "close" },
        ],
      },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    return;
  }

  // Windows / Linux — grouped Dashboard / Edit / View / Help
  Menu.setApplicationMenu(Menu.buildFromTemplate(buildWinLinuxMenuTemplate()));
}
