/**
 * Manual "Check for updates…" — the fourth result (test-plan #F4): while a
 * consented download is in flight the check returns `pending` and the menu
 * handler says so instead of checking again.
 *
 * See change: add-macos-update-zip (D5).
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { showMessageBox, checkForUpdatesNow } = vi.hoisted(() => ({
  showMessageBox: vi.fn(async () => ({ response: 0 })),
  checkForUpdatesNow: vi.fn(),
}));

vi.mock("electron", () => ({
  app: { getVersion: () => "0.12.0", getName: () => "PI Dashboard" },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showMessageBox },
  Menu: { buildFromTemplate: vi.fn(), setApplicationMenu: vi.fn() },
  shell: { showItemInFolder: vi.fn(), openExternal: vi.fn() },
}));
vi.mock("../lib/app-updater.js", () => ({ checkForUpdatesNow, getUpdateLogPath: () => null }));
vi.mock("@blackbelt-technology/pi-dashboard-shared/runtime-overlay/state.js", () => ({ getRuntimeOverlayDir: () => "/tmp" }));
vi.mock("../lib/browser-host/consent.js", () => ({ buildBrowserRelayMenuItem: vi.fn() }));
vi.mock("../lib/doctor-window.js", () => ({ openDoctorWindow: vi.fn() }));
vi.mock("../lib/remote-connect-window.js", () => ({ openRemoteConnectWindow: vi.fn(), useLocalDashboard: vi.fn() }));
vi.mock("../lib/runtime-overlay.js", () => ({ activationTarget: vi.fn(), pickLocalFolder: vi.fn(), stopUsingLocalFolder: vi.fn() }));
vi.mock("../lib/runtime-overlay-main.js", () => ({ getActiveRuntimeContext: vi.fn(), runRuntimeSwitch: vi.fn() }));
vi.mock("../lib/servers-menu.js", () => ({ onServersMenuChanged: vi.fn(), serversMenuItem: vi.fn() }));

import { handleCheckForUpdates } from "../lib/app-menu.js";

describe("F4: manual check while an update is already downloading", () => {
  beforeEach(() => {
    showMessageBox.mockClear();
    checkForUpdatesNow.mockReset();
  });

  it("shows one dialog naming the in-flight version", async () => {
    checkForUpdatesNow.mockResolvedValue({ type: "pending", version: "0.13.0" });
    await handleCheckForUpdates();
    expect(showMessageBox).toHaveBeenCalledOnce();
    const opts = (showMessageBox.mock.calls[0] as unknown as [{ message: string; detail?: string }])[0];
    const text = `${opts.message}\n${opts.detail ?? ""}`;
    expect(text).toMatch(/already downloading/i);
    expect(text).toContain("0.13.0");
  });

  it("update-available still shows no dialog here (the listener in main.ts owns it)", async () => {
    checkForUpdatesNow.mockResolvedValue({ type: "update-available", version: "0.13.0" });
    await handleCheckForUpdates();
    expect(showMessageBox).not.toHaveBeenCalled();
  });
});
