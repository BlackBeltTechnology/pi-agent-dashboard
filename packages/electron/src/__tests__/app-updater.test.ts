import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const electron = vi.hoisted(() => ({
  app: { isPackaged: false, getPath: vi.fn((_name: string): string => "/tmp/logs"), getVersion: vi.fn(() => "9.9.9") },
  autoUpdater: null,
}));
vi.mock("electron", () => electron);

import {
  __setTestAutoUpdater,
  __setTestAutoUpdaterLoadError,
  __setTestLogSink,
  __setTestPlatform,
  type AppUpdateCallbacks,
  checkForUpdatesNow,
  classifyUpdateError,
  downloadAndInstall,
  initAutoUpdater,
  quitAndInstall,
} from "../lib/app-updater.js";

describe("app-updater", () => {
  it("returns noop cleanup in dev mode", () => {
    const origDev = process.env.ELECTRON_DEV;
    process.env.ELECTRON_DEV = "1";
    try {
      const callbacks: AppUpdateCallbacks = {
        onUpdateAvailable: vi.fn(),
        onUpdateDownloaded: vi.fn(),
        onError: vi.fn(),
      };
      const cleanup = initAutoUpdater(callbacks);
      expect(typeof cleanup).toBe("function");
      cleanup(); // should not throw
    } finally {
      if (origDev !== undefined) process.env.ELECTRON_DEV = origDev;
      else delete process.env.ELECTRON_DEV;
    }
  });
});

describe("classifyUpdateError", () => {
  it("classifies update-not-available as debug", () => {
    expect(classifyUpdateError(new Error("No published versions on GitHub"))).toBe("debug");
    expect(classifyUpdateError(new Error("update-not-available"))).toBe("debug");
  });

  it("classifies signature / sha512 / parse failures as error", () => {
    expect(classifyUpdateError(new Error("sha512 checksum mismatch"))).toBe("error");
    expect(classifyUpdateError(new Error("code signature did not verify"))).toBe("error");
    expect(classifyUpdateError(new Error("Cannot parse latest.yml"))).toBe("error");
  });

  it("classifies network failures as warn", () => {
    expect(classifyUpdateError(new Error("connect ECONNREFUSED 1.2.3.4:443"))).toBe("warn");
    expect(classifyUpdateError(new Error("getaddrinfo ENOTFOUND github.com"))).toBe("warn");
    expect(classifyUpdateError(new Error("HTTP 503 Service Unavailable"))).toBe("warn");
  });
});

describe("checkForUpdatesNow", () => {
  afterEach(() => __setTestAutoUpdater(null));

  it("returns update-available when a newer version is reported", async () => {
    __setTestAutoUpdater({
      currentVersion: { version: "1.0.0" },
      checkForUpdates: vi.fn().mockResolvedValue({
        isUpdateAvailable: true,
        updateInfo: { version: "1.2.3" },
      }),
    });
    const result = await checkForUpdatesNow();
    expect(result).toEqual({ type: "update-available", version: "1.2.3" });
  });

  it("returns up-to-date when no newer version exists", async () => {
    __setTestAutoUpdater({
      currentVersion: { version: "1.2.3" },
      checkForUpdates: vi.fn().mockResolvedValue({
        isUpdateAvailable: false,
        updateInfo: { version: "1.2.3" },
      }),
    });
    const result = await checkForUpdatesNow();
    expect(result).toEqual({ type: "up-to-date", version: "1.2.3" });
  });

  it("returns error when the check throws", async () => {
    __setTestAutoUpdater({
      currentVersion: { version: "1.0.0" },
      checkForUpdates: vi.fn().mockRejectedValue(new Error("network unreachable")),
    });
    const result = await checkForUpdatesNow();
    expect(result).toEqual({ type: "error", message: "network unreachable" });
  });
});

// test-plan E7 (add-linux-install-methods, D6): electron-updater stays inactive on
// a .deb install and reports nothing, which used to read as "up to date".
describe("checkForUpdatesNow on installs without self-update", () => {
  beforeEach(() => {
    electron.app.isPackaged = true;
  });
  afterEach(() => {
    electron.app.isPackaged = false;
    __setTestAutoUpdater(null);
    __setTestPlatform(null);
    vi.unstubAllEnvs();
  });

  it.each([
    { name: "Linux package", platform: "linux", appImage: undefined, expected: { type: "no-self-update" }, checks: 0 },
    { name: "Linux AppImage", platform: "linux", appImage: "/home/u/PI.AppImage", expected: { type: "up-to-date", version: "1.0.0" }, checks: 1 },
    { name: "macOS", platform: "darwin", appImage: undefined, expected: { type: "up-to-date", version: "1.0.0" }, checks: 1 },
    { name: "Windows", platform: "win32", appImage: undefined, expected: { type: "up-to-date", version: "1.0.0" }, checks: 1 },
  ] as const)("$name", async ({ platform, appImage, expected, checks }) => {
    const checkForUpdates = vi.fn().mockResolvedValue({ isUpdateAvailable: false, updateInfo: { version: "1.0.0" } });
    __setTestAutoUpdater({ currentVersion: { version: "1.0.0" }, checkForUpdates });
    __setTestPlatform(platform);
    vi.stubEnv("APPIMAGE", appImage);
    expect(await checkForUpdatesNow()).toEqual(expected);
    expect(checkForUpdates).toHaveBeenCalledTimes(checks);
  });
});

describe("download vs quit are distinct entry points", () => {
  afterEach(() => __setTestAutoUpdater(null));

  it("downloadAndInstall calls downloadUpdate, not quitAndInstall", () => {
    const downloadUpdate = vi.fn();
    const quitAndInstallFn = vi.fn();
    __setTestAutoUpdater({ downloadUpdate, quitAndInstall: quitAndInstallFn });
    downloadAndInstall("1.0.0");
    expect(downloadUpdate).toHaveBeenCalledOnce();
    expect(quitAndInstallFn).not.toHaveBeenCalled();
    quitAndInstall();
    expect(quitAndInstallFn).toHaveBeenCalledOnce();
  });
});

/** Lets the asynchronous updater load (and its wiring) finish. */
const settle = () => vi.advanceTimersByTimeAsync(0);

describe("updater initialisation outcome (fix-electron-updater-packaging)", () => {
  const callbacks = () => ({
    onUpdateAvailable: vi.fn(),
    onUpdateDownloaded: vi.fn(),
    onError: vi.fn(),
    onDownloadError: vi.fn(),
  });
  let logs: Array<[string, string]>;
  let savedResources: unknown;

  beforeEach(() => {
    vi.useFakeTimers();
    savedResources = (process as { resourcesPath?: unknown }).resourcesPath;
    (process as { resourcesPath?: unknown }).resourcesPath = "/tmp/pi-test-resources";
    vi.stubEnv("ELECTRON_DEV", "");
    logs = [];
    __setTestLogSink((severity, msg) => logs.push([severity, msg]));
  });
  afterEach(() => {
    __setTestAutoUpdater(null);
    __setTestAutoUpdaterLoadError(null);
    __setTestLogSink(null);
    electron.app.getPath.mockReset().mockReturnValue("/tmp/logs");
    (process as { resourcesPath?: unknown }).resourcesPath = savedResources;
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("X1: an unobtainable updater registers no timer and shows nothing", async () => {
    __setTestAutoUpdaterLoadError(new Error("boom"));
    const cbs = callbacks();
    const cleanup = initAutoUpdater(cbs);
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    for (const cb of Object.values(cbs)) expect(cb).not.toHaveBeenCalled();
    expect(cleanup).not.toThrow();
  });

  it("X2: the load failure is logged once per process, at error", async () => {
    __setTestAutoUpdaterLoadError(new Error("boom"));
    initAutoUpdater(callbacks());
    await checkForUpdatesNow();
    await checkForUpdatesNow();
    const errors = logs.filter(([severity]) => severity === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0][1]).toContain("boom");
  });

  it("X3: a manual check names the update log", async () => {
    __setTestAutoUpdaterLoadError(new Error("boom"));
    const result = await checkForUpdatesNow();
    expect(result).toMatchObject({ type: "error" });
    const { message } = result as { message: string };
    expect(message).toContain("unavailable in this build");
    expect(message).toContain("/tmp/logs/electron-main.log");
  });

  it("X4: a manual check says so when there is no update log", async () => {
    electron.app.getPath.mockImplementation(() => {
      throw new Error("no logs path");
    });
    __setTestAutoUpdaterLoadError(new Error("boom"));
    const { message } = (await checkForUpdatesNow()) as { message: string };
    expect(message).toContain("no update log available");
    expect(message).not.toContain("null");
  });

  it("X5: cleanup during a pending load cancels the wiring", async () => {
    const updater = Object.assign(new EventEmitter(), { checkForUpdates: vi.fn() });
    __setTestAutoUpdater(updater);
    initAutoUpdater(callbacks())();
    await settle();
    expect(vi.getTimerCount()).toBe(0);
    expect(updater.eventNames()).toEqual([]);
    expect(logs).toEqual([]);
  });

  it("a manual check before initialisation never downloads without consent, and its update is announced once wired", async () => {
    const autoDownloadAtCheck: unknown[] = [];
    const updater = Object.assign(new EventEmitter(), {
      autoDownload: true, // electron-updater's default
      currentVersion: { version: "1.0.0" },
      checkForUpdates: vi.fn(async () => {
        autoDownloadAtCheck.push(updater.autoDownload);
        updater.emit("update-available", { version: "1.2.3" });
        return { isUpdateAvailable: true, updateInfo: { version: "1.2.3" } };
      }),
    });
    __setTestAutoUpdater(updater);
    // Drop the attempt an earlier test left in flight (init + cleanup resets it).
    const reset = initAutoUpdater(callbacks());
    await settle();
    reset();
    updater.removeAllListeners();

    expect(await checkForUpdatesNow()).toEqual({ type: "update-available", version: "1.2.3" });
    expect(autoDownloadAtCheck).toEqual([false]);

    const cbs = callbacks();
    const cleanup = initAutoUpdater(cbs);
    await settle();
    expect(cbs.onUpdateAvailable.mock.calls).toEqual([["1.2.3"]]);

    // Once wired, the event listener announces it: exactly one more call.
    await checkForUpdatesNow();
    expect(cbs.onUpdateAvailable).toHaveBeenCalledTimes(2);
    cleanup();
  });

  it("F1: a successful initialisation is logged once with the app version", async () => {
    __setTestAutoUpdater(Object.assign(new EventEmitter(), { checkForUpdates: vi.fn() }));
    const cleanup = initAutoUpdater(callbacks());
    await settle();
    expect(logs).toEqual([["info", "auto-updater ready v9.9.9"]]);
    cleanup();
  });
});
