import { EventEmitter } from "node:events";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import {
  initAutoUpdater,
  classifyUpdateError,
  checkForUpdatesNow,
  downloadAndInstall,
  quitAndInstall,
  describeUpdateError,
  getUpdateAttemptState,
  STAGING_TIMEOUT_MS,
  __setTestAutoUpdater,
  __setTestNativeUpdater,
  __setTestPlatform,
  __setTestLogSink,
  type AppUpdateCallbacks,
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

  it("returns noop when electron-updater is not available", () => {
    const origDev = process.env.ELECTRON_DEV;
    delete process.env.ELECTRON_DEV;
    try {
      const callbacks: AppUpdateCallbacks = {
        onUpdateAvailable: vi.fn(),
        onUpdateDownloaded: vi.fn(),
        onError: vi.fn(),
      };
      // electron-updater won't be available in test environment
      const cleanup = initAutoUpdater(callbacks);
      expect(typeof cleanup).toBe("function");
      cleanup();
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

  it("returns error when electron-updater is unavailable", async () => {
    __setTestAutoUpdater(null);
    const result = await checkForUpdatesNow();
    expect(result.type).toBe("error");
  });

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

// ── Consented update attempt (change: add-macos-update-zip, design D5) ──────
// The updater, Electron's native autoUpdater (Squirrel.Mac) and the platform
// are injected through the module's test seams; timers are faked.

const DAY = 24 * 60 * 60 * 1000;
const errorWith = (message: string, code?: string) => Object.assign(new Error(message), code ? { code } : {});

type Harness = {
  au: EventEmitter & { checkForUpdates: ReturnType<typeof vi.fn>; downloadUpdate: ReturnType<typeof vi.fn>; quitAndInstall: ReturnType<typeof vi.fn> };
  native: EventEmitter;
  cb: { onUpdateAvailable: ReturnType<typeof vi.fn>; onUpdateDownloaded: ReturnType<typeof vi.fn>; onError: ReturnType<typeof vi.fn>; onDownloadError: ReturnType<typeof vi.fn> };
  logs: Array<[string, string]>;
  cleanup: () => void;
};

let h: Harness | null = null;
let savedResources: unknown;
let savedDev: string | undefined;

function setup(platform: NodeJS.Platform = "linux", checkImpl?: () => unknown): Harness {
  const au = Object.assign(new EventEmitter(), {
    checkForUpdates: vi.fn(() => (checkImpl ? checkImpl() : Promise.resolve({ isUpdateAvailable: false, updateInfo: { version: "0.12.0" } }))),
    downloadUpdate: vi.fn(() => new Promise(() => {})),
    quitAndInstall: vi.fn(),
    currentVersion: { version: "0.12.0" },
  });
  const native = new EventEmitter();
  const logs: Array<[string, string]> = [];
  __setTestAutoUpdater(au);
  __setTestNativeUpdater(native);
  __setTestPlatform(platform);
  __setTestLogSink((sev, msg) => logs.push([sev, msg]));
  const cb = { onUpdateAvailable: vi.fn(), onUpdateDownloaded: vi.fn(), onError: vi.fn(), onDownloadError: vi.fn() };
  const cleanup = initAutoUpdater(cb);
  h = { au, native, cb, logs, cleanup };
  return h;
}

describe("consented update attempt", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    savedResources = (process as { resourcesPath?: unknown }).resourcesPath;
    savedDev = process.env.ELECTRON_DEV;
    (process as { resourcesPath?: unknown }).resourcesPath = "/tmp/pi-test-resources";
    delete process.env.ELECTRON_DEV;
  });
  afterEach(() => {
    h?.cleanup();
    h = null;
    __setTestAutoUpdater(null);
    __setTestNativeUpdater(null);
    __setTestPlatform(null);
    __setTestLogSink(null);
    (process as { resourcesPath?: unknown }).resourcesPath = savedResources;
    if (savedDev !== undefined) process.env.ELECTRON_DEV = savedDev;
    else delete process.env.ELECTRON_DEV;
    vi.useRealTimers();
  });

  it("X1: a background check error stays silent and is logged at warn", async () => {
    const t = setup("linux", () => {
      const err = errorWith("connect ETIMEDOUT 1.2.3.4:443", "ETIMEDOUT");
      t.au.emit("error", err);
      return Promise.reject(err);
    });
    await vi.advanceTimersByTimeAsync(DAY);
    expect(t.au.checkForUpdates).toHaveBeenCalled();
    expect(t.cb.onDownloadError).not.toHaveBeenCalled();
    expect(t.logs.some(([sev, msg]) => sev === "warn" && msg.includes("ETIMEDOUT"))).toBe(true);
    expect(getUpdateAttemptState()).toBe("idle");
  });

  it("X2: a rejected download that also emits error reports once, with its version", async () => {
    const t = setup();
    t.au.downloadUpdate.mockImplementation(() => {
      const err = errorWith("net::ERR_CONNECTION_RESET");
      t.au.emit("error", err);
      return Promise.reject(err);
    });
    downloadAndInstall("0.13.0");
    await vi.advanceTimersByTimeAsync(0);
    expect(t.cb.onDownloadError).toHaveBeenCalledOnce();
    expect(t.cb.onDownloadError.mock.calls[0][0]).toMatchObject({ version: "0.13.0" });
    expect(typeof t.cb.onDownloadError.mock.calls[0][0].cause).toBe("string");
    expect(getUpdateAttemptState()).toBe("idle");
  });

  it("X5: a Squirrel failure during macOS staging reports once and returns to idle", async () => {
    const t = setup("darwin");
    downloadAndInstall("0.13.0");
    t.au.emit("update-downloaded", { version: "0.13.0" });
    expect(getUpdateAttemptState()).toBe("staging");
    t.au.emit("error", errorWith("Code signature at URL file:///… did not pass validation"));
    expect(t.cb.onDownloadError).toHaveBeenCalledOnce();
    expect(t.cb.onDownloadError.mock.calls[0][0].cause).toMatch(/macOS rejected the update's signature/);
    expect(getUpdateAttemptState()).toBe("idle");
  });

  it("X6: staging times out at exactly 30 minutes, then scheduled checks resume", async () => {
    const t = setup("darwin");
    downloadAndInstall("0.13.0");
    t.au.emit("update-downloaded", { version: "0.13.0" });
    expect(STAGING_TIMEOUT_MS).toBe(30 * 60_000);
    await vi.advanceTimersByTimeAsync(STAGING_TIMEOUT_MS - 1000);
    expect(t.cb.onDownloadError).not.toHaveBeenCalled();
    expect(getUpdateAttemptState()).toBe("staging");
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.cb.onDownloadError).toHaveBeenCalledOnce();
    expect(t.cb.onDownloadError.mock.calls[0][0].cause).toMatch(/did not finish preparing the update/);
    expect(getUpdateAttemptState()).toBe("idle");
    expect(t.au.checkForUpdates).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(DAY - STAGING_TIMEOUT_MS);
    expect(t.au.checkForUpdates).toHaveBeenCalledOnce();
  });

  it("X7: after staging, an error from an in-flight check is not attributed to the attempt", async () => {
    const t = setup("linux", () => new Promise(() => {}));
    downloadAndInstall("0.13.0");
    t.au.emit("update-downloaded", { version: "0.13.0" });
    expect(getUpdateAttemptState()).toBe("downloaded");
    await vi.advanceTimersByTimeAsync(DAY);
    expect(t.au.checkForUpdates).toHaveBeenCalled();
    t.au.emit("error", errorWith("connect ECONNREFUSED 1.2.3.4:443", "ECONNREFUSED"));
    expect(t.cb.onDownloadError).not.toHaveBeenCalled();
    expect(t.logs.some(([, msg]) => msg.includes("ECONNREFUSED"))).toBe(true);
  });

  it("X8: an error in downloaded with no check in flight reports (quitAndInstall failure)", () => {
    const t = setup();
    downloadAndInstall("0.13.0");
    t.au.emit("update-downloaded", { version: "0.13.0" });
    t.au.emit("error", errorWith("Could not install the update"));
    expect(t.cb.onDownloadError).toHaveBeenCalledOnce();
  });

  it("X9: three errors in one attempt report once", () => {
    const t = setup();
    downloadAndInstall("0.13.0");
    for (let i = 0; i < 3; i++) t.au.emit("error", errorWith(`failure ${i}`));
    expect(t.cb.onDownloadError).toHaveBeenCalledOnce();
  });

  it("F1: scheduled checks are skipped while downloading and resume after update-downloaded", async () => {
    const t = setup("linux");
    downloadAndInstall("0.13.0");
    await vi.advanceTimersByTimeAsync(60_000);
    await vi.advanceTimersByTimeAsync(DAY);
    expect(t.au.checkForUpdates).not.toHaveBeenCalled();
    t.au.emit("update-downloaded", { version: "0.13.0" });
    expect(getUpdateAttemptState()).toBe("downloaded");
    await vi.advanceTimersByTimeAsync(DAY);
    expect(t.au.checkForUpdates).toHaveBeenCalledOnce();
  });

  it("F2: scheduled checks are skipped during staging and resume after the native update-downloaded", async () => {
    const t = setup("darwin");
    downloadAndInstall("0.13.0");
    t.au.emit("update-downloaded", { version: "0.13.0" });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.au.checkForUpdates).not.toHaveBeenCalled();
    t.native.emit("update-downloaded");
    expect(getUpdateAttemptState()).toBe("downloaded");
    await vi.advanceTimersByTimeAsync(DAY);
    expect(t.au.checkForUpdates).toHaveBeenCalledOnce();
  });

  it("F3: the manual check returns pending while downloading, without checking", async () => {
    const t = setup();
    downloadAndInstall("0.13.0");
    await expect(checkForUpdatesNow()).resolves.toEqual({ type: "pending", version: "0.13.0" });
    expect(t.au.checkForUpdates).not.toHaveBeenCalled();
  });

  it("F5: a new Download replaces the attempt; the report carries the new version", () => {
    const t = setup();
    downloadAndInstall("0.13.0");
    t.au.emit("update-downloaded", { version: "0.13.0" });
    downloadAndInstall("0.13.1");
    t.au.emit("error", errorWith("boom"));
    expect(t.cb.onDownloadError).toHaveBeenCalledOnce();
    expect(t.cb.onDownloadError.mock.calls[0][0].version).toBe("0.13.1");
  });

  it("F6: a retry after a failure gets its own report", () => {
    const t = setup();
    downloadAndInstall("0.13.0");
    t.au.emit("error", errorWith("first"));
    expect(getUpdateAttemptState()).toBe("idle");
    downloadAndInstall("0.13.0");
    t.au.emit("error", errorWith("second"));
    expect(t.cb.onDownloadError).toHaveBeenCalledTimes(2);
  });

  it("F7: dev mode registers no timers and never checks", async () => {
    process.env.ELECTRON_DEV = "1";
    const t = setup();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(2 * DAY);
    expect(t.au.checkForUpdates).not.toHaveBeenCalled();
  });
});

describe("describeUpdateError", () => {
  it("X3: a missing ZIP names the missing macOS package and the DMG", () => {
    const cause = describeUpdateError(errorWith("ZIP file not provided", "ERR_UPDATER_ZIP_FILE_NOT_FOUND"), "darwin");
    expect(cause.toLowerCase()).toContain("no macos update package");
    expect(cause).toContain("DMG");
  });

  it("X4: signature failures are platform-aware; unknown errors get a generic cause", () => {
    const sig = errorWith("Code signature at URL file:///x did not pass validation");
    expect(describeUpdateError(sig, "darwin")).toMatch(/^macOS rejected the update's signature/);
    for (const p of ["win32", "linux"] as const) {
      const c = describeUpdateError(sig, p);
      expect(c).toMatch(/signature/i);
      expect(c).not.toMatch(/macOS|DMG/);
    }
    const unknown = describeUpdateError(errorWith("something odd"), "darwin");
    expect(unknown).not.toMatch(/signature|macOS update package/);
    expect(unknown.length).toBeGreaterThan(0);
  });
});
