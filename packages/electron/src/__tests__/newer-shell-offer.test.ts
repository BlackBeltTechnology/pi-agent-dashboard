/**
 * A runtime that needs a newer shell, on an install that cannot update itself
 * (test-plan E8). Settings → "Check for app update" reaches the main process as
 * `dashboard:check-app-update`, handled by `handleCheckForUpdates()`; here that
 * handler runs with the REAL updater module and an injected updater.
 *
 * @structural-pin main.ts cannot be imported without an Electron runtime, so the
 * channel → handler wiring is checked on its source.
 * See change: add-linux-install-methods (D6).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

const { showMessageBox, openExternal } = vi.hoisted(() => ({
  showMessageBox: vi.fn(async (_options: unknown) => ({ response: 0 })),
  openExternal: vi.fn(async (_url: string) => {}),
}));

vi.mock("electron", () => ({
  app: { isPackaged: true, getVersion: () => "0.13.0", getPath: () => "/tmp/logs" },
  autoUpdater: null,
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showMessageBox },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() },
  shell: { showItemInFolder: vi.fn(), openExternal },
}));
vi.mock("../lib/browser-host/consent.js", () => ({ buildBrowserRelayMenuItem: vi.fn() }));
vi.mock("../lib/doctor-window.js", () => ({ openDoctorWindow: vi.fn() }));
vi.mock("../lib/remote-connect-window.js", () => ({ openRemoteConnectWindow: vi.fn(), useLocalDashboard: vi.fn() }));
vi.mock("../lib/runtime-overlay-main.js", () => ({ getActiveRuntimeContext: vi.fn(), runRuntimeSwitch: vi.fn() }));
vi.mock("../lib/servers-menu.js", () => ({ onServersMenuChanged: vi.fn(), serversMenuItem: vi.fn() }));

import { handleCheckForUpdates } from "../lib/app-menu.js";
import { __setTestAutoUpdater, __setTestPlatform } from "../lib/app-updater.js";
import { RELEASES_URL } from "../lib/update-dialogs.js";

describe("Settings app-update offer on a Linux install without self-update", () => {
  afterEach(() => {
    __setTestAutoUpdater(null);
    __setTestPlatform(null);
    vi.unstubAllEnvs();
  });

  it("opens the Releases page and downloads nothing", async () => {
    const updater = { checkForUpdates: vi.fn(), downloadUpdate: vi.fn() };
    __setTestAutoUpdater(updater);
    __setTestPlatform("linux");
    vi.stubEnv("APPIMAGE", undefined);

    await handleCheckForUpdates();

    expect(openExternal).toHaveBeenCalledExactlyOnceWith(RELEASES_URL);
    expect(updater.checkForUpdates).not.toHaveBeenCalled();
    expect(updater.downloadUpdate).not.toHaveBeenCalled();
  });

  it("the Settings offer reaches that handler", () => {
    const main = readFileSync(path.resolve(import.meta.dirname, "..", "main.ts"), "utf8");
    expect(main).toMatch(/ipcMain\.handle\("dashboard:check-app-update", \(\) => handleCheckForUpdates\(\)\)/);
  });
});
