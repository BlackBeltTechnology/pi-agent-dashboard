/**
 * Electron app auto-updater using electron-updater + GitHub Releases.
 * Checks on launch and every 24 hours.
 *
 * A *consented update attempt* runs from the user's **Download** click until
 * it fails, is replaced by a new Download, or the process exits:
 *   idle → downloading → [staging, darwin only] → downloaded
 * On darwin, electron-updater emits `update-downloaded` BEFORE Squirrel.Mac has
 * fetched and validated the ZIP; Squirrel failures arrive later as `error`
 * events, so `staging` lasts until Electron's native `update-downloaded`.
 * No scheduled check runs while bytes are in flight (downloading/staging), so
 * every error in those states belongs to the attempt. The first one is
 * reported once via `onDownloadError`. See change: add-macos-update-zip (D5).
 */

// The main bundle is ES module output in an asar without `node_modules`: a bare
// `require` throws there, and an external module does not resolve. Import
// everything; `mainBundleGuard` (vite.main.config.ts) fails the build otherwise.
// See change: fix-electron-updater-packaging (D1).
import fs from "node:fs";
import path from "node:path";
import { app, autoUpdater as nativeAutoUpdater } from "electron";
import type { AppUpdater } from "electron-updater";

const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h
/** Bound on macOS Squirrel staging before the attempt is reported as failed. */
export const STAGING_TIMEOUT_MS = 30 * 60_000;

/** What a consented update attempt that failed reports to the UI. */
export interface UpdateFailureInfo {
  version: string;
  cause: string;
  logPath: string | null;
}

export interface AppUpdateCallbacks {
  onUpdateAvailable: (version: string) => void;
  onUpdateDownloaded: (version: string) => void;
  onError: (error: Error) => void;
  /** First failure of a consented attempt (Download click → restart). */
  onDownloadError?: (info: UpdateFailureInfo) => void;
}

export type UpdateAttemptState = "idle" | "downloading" | "staging" | "downloaded";

export type UpdateErrorSeverity = "debug" | "warn" | "error";
type UpdateLogLevel = UpdateErrorSeverity | "info";

/** Result of a manual "Check for updates…" trigger. */
export type ManualCheckResult =
  | { type: "up-to-date"; version: string }
  | { type: "update-available"; version: string }
  | { type: "pending"; version: string }
  | { type: "no-self-update" }
  | { type: "error"; message: string };

let intervalTimer: ReturnType<typeof setInterval> | null = null;
let stagingTimer: ReturnType<typeof setTimeout> | null = null;
let attemptState: UpdateAttemptState = "idle";
let attempt: { id: number; version: string; installRequested: boolean } | null = null;
let attemptSeq = 0;
let checksInFlight = 0;
let activeCallbacks: AppUpdateCallbacks | null = null;
/** Version a manual check found before the listeners existed (menu during startup). */
let unannouncedVersion: string | null = null;

/** Current consented-attempt state (diagnostics + tests). */
export function getUpdateAttemptState(): UpdateAttemptState {
  return attemptState;
}

const bytesInFlight = () => attemptState === "downloading" || attemptState === "staging";

/**
 * Classify an `autoUpdater` error by severity so callers can route it to the
 * right log level. Pure function — no electron dependency, unit-testable.
 *
 * - `update-not-available` style messages ⇒ `debug` (chatty, not a failure)
 * - signature / sha512 / YAML-parse failures ⇒ `error` (publish-pipeline
 *   regressions — the most valuable signal)
 * - everything else (network: ECONNREFUSED/ETIMEDOUT/getaddrinfo/5xx) ⇒ `warn`
 */
export function classifyUpdateError(err: Error): UpdateErrorSeverity {
  const msg = (err?.message || String(err) || "").toLowerCase();

  if (/no (update|published versions)|update-not-available|not available/.test(msg)) {
    return "debug";
  }
  if (/sha512|signature|code signature|checksum|sha256|yaml|parse|cannot parse/.test(msg)) {
    return "error";
  }
  return "warn";
}

const SIGNATURE_RE = /signature|codesign|code sign|not signed|designated requirement|squirrel|shipit/;

/**
 * User-facing cause for a failed consented attempt. Pure and platform-aware:
 * macOS-specific advice (the DMG, Squirrel's signature check) never shows on
 * Windows or Linux.
 */
export function describeUpdateError(err: unknown, platform: NodeJS.Platform): string {
  const code = (err as { code?: unknown })?.code;
  const msg = (err instanceof Error ? err.message : String(err ?? "")).toLowerCase();
  if (code === "ERR_UPDATER_ZIP_FILE_NOT_FOUND") {
    return "This release has no macOS update package — install the DMG from the Releases page.";
  }
  if (code === "ERR_UPDATER_INVALID_SIGNATURE" || SIGNATURE_RE.test(msg)) {
    return platform === "darwin"
      ? "macOS rejected the update's signature — install the DMG manually."
      : "The update's signature could not be verified. Download the installer from the Releases page.";
  }
  return "The update could not be downloaded or installed. Download it from the Releases page; details are in the log file.";
}

const STAGING_TIMEOUT_CAUSE = "macOS did not finish preparing the update — install the DMG manually.";

/**
 * Absolute path to the Electron main-process log file the updater writes to.
 * Resolved via `app.getPath('logs')`. Returns null when the path
 * cannot be resolved.
 */
export function getUpdateLogPath(): string | null {
  try {
    return path.join(app.getPath("logs"), "electron-main.log");
  } catch {
    return null;
  }
}

/** Append a severity-tagged line to the update log file. Best-effort. */
function logUpdate(severity: UpdateLogLevel, msg: string): void {
  if (_testLogSink) {
    _testLogSink(severity, msg);
    return;
  }
  const logPath = getUpdateLogPath();
  if (!logPath) return;
  try {
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(
      logPath,
      `[${new Date().toISOString()}] [updater] [${severity}] ${msg}\n`,
    );
  } catch {
    /* logging is best-effort */
  }
}

// Test-only injection seams: a working updater, or a failure to obtain one.
let _testAutoUpdater: any = null;
export function __setTestAutoUpdater(mock: any): void {
  _testAutoUpdater = mock;
  unannouncedVersion = null;
}
let _testLoadError: Error | null = null;
/** Makes the updater unobtainable; also forgets an earlier load outcome (`null` resets both). */
export function __setTestAutoUpdaterLoadError(err: Error | null): void {
  _testLoadError = err;
  updaterLoad = null;
  loadedAutoUpdater = null;
}
/** The slice of Electron's native `autoUpdater` (Squirrel.Mac) this module uses. */
interface NativeUpdaterLike {
  on(event: "update-downloaded", listener: () => void): unknown;
  removeListener(event: "update-downloaded", listener: () => void): unknown;
}
/** The slice of electron-updater's `autoUpdater` the check helpers use. */
interface CheckingUpdater {
  autoDownload?: boolean;
  checkForUpdates(): unknown;
}
let _testNativeUpdater: NativeUpdaterLike | null = null;
/** Test seam: stands in for Electron's native `autoUpdater` (Squirrel.Mac). */
export function __setTestNativeUpdater(mock: NativeUpdaterLike | null): void {
  _testNativeUpdater = mock;
}
let _testPlatform: NodeJS.Platform | null = null;
export function __setTestPlatform(platform: NodeJS.Platform | null): void {
  _testPlatform = platform;
}
let _testLogSink: ((severity: UpdateLogLevel, msg: string) => void) | null = null;
export function __setTestLogSink(sink: ((severity: UpdateLogLevel, msg: string) => void) | null): void {
  _testLogSink = sink;
}

const platform = (): NodeJS.Platform => _testPlatform ?? process.platform;

function getNativeUpdater(): NativeUpdaterLike | null {
  return _testNativeUpdater ?? nativeAutoUpdater ?? null;
}

function clearStagingTimer(): void {
  if (stagingTimer) clearTimeout(stagingTimer);
  stagingTimer = null;
}

/** Report the first failure of the current attempt, then end it (→ idle). */
function reportAttemptFailure(err: unknown, cause?: string): void {
  if (!attempt) return;
  const { version } = attempt;
  attempt = null;
  attemptState = "idle";
  clearStagingTimer();
  activeCallbacks?.onDownloadError?.({
    version,
    cause: cause ?? describeUpdateError(err, platform()),
    logPath: getUpdateLogPath(),
  });
}

/**
 * An `error` belongs to the attempt unless a check could have raised it. Once
 * the user chose Restart Now (`quitAndInstall`), install errors are the
 * attempt's even while a check is in flight.
 */
function isAttemptError(): boolean {
  if (!attempt) return false;
  if (bytesInFlight()) return true;
  return attemptState === "downloaded" && (checksInFlight === 0 || attempt.installRequested);
}

/** True while the current attempt can be applied (macOS staging or downloaded). */
export function canInstallUpdate(): boolean {
  return attempt !== null && (attemptState === "staging" || attemptState === "downloaded");
}

/**
 * Every check this module issues is tracked so its errors are not misattributed.
 * A menu check can run before `wireAutoUpdater`, so `autoDownload` (default true)
 * is turned off here: nothing downloads without consent.
 */
function trackedCheck(autoUpdater: CheckingUpdater): Promise<unknown> {
  autoUpdater.autoDownload = false;
  checksInFlight++;
  let p: Promise<unknown>;
  try {
    p = Promise.resolve(autoUpdater.checkForUpdates());
  } catch (err) {
    p = Promise.reject(err);
  }
  return p.finally(() => {
    checksInFlight--;
  });
}

function scheduledCheck(autoUpdater: CheckingUpdater): void {
  if (bytesInFlight()) {
    logUpdate("debug", `scheduled check skipped: update ${attempt?.version} is ${attemptState}`);
    return;
  }
  trackedCheck(autoUpdater).catch(() => {});
}

let updaterLoad: Promise<AppUpdater | null> | null = null;
let loadedAutoUpdater: AppUpdater | null = null;

/** The updater once `loadAutoUpdater()` has obtained it, else null. */
function getAutoUpdater(): AppUpdater | null {
  return _testAutoUpdater ?? loadedAutoUpdater;
}

/**
 * Obtain electron-updater's platform updater. Loaded lazily so a throw while
 * evaluating the package (or building the updater) degrades to "unavailable"
 * instead of killing the app at startup. The outcome is kept for the process,
 * so a failure is logged once.
 */
function loadAutoUpdater(): Promise<AppUpdater | null> {
  if (_testAutoUpdater) return Promise.resolve(_testAutoUpdater);
  updaterLoad ??= importAutoUpdater();
  return updaterLoad;
}

async function importAutoUpdater(): Promise<AppUpdater | null> {
  try {
    if (_testLoadError) throw _testLoadError;
    const { default: electronUpdater } = await import("electron-updater");
    if (!electronUpdater?.autoUpdater) throw new Error("electron-updater exported no autoUpdater");
    loadedAutoUpdater = electronUpdater.autoUpdater;
    return loadedAutoUpdater;
  } catch (err) {
    logUpdate("error", `updater unavailable: ${err instanceof Error ? err.stack || err.message : String(err)}`);
    return null;
  }
}

/**
 * Initialize the auto-updater. Only works in packaged Electron apps.
 * The updater loads asynchronously; listeners and timers are registered once it
 * is there. Returns a cleanup function, which also cancels a pending load.
 */
export function initAutoUpdater(callbacks: AppUpdateCallbacks): () => void {
  // Skip in dev mode
  if (process.env.ELECTRON_DEV || !(process as any).resourcesPath) {
    return () => {};
  }

  let cancelled = false;
  let unwire: (() => void) | null = null;
  loadAutoUpdater()
    .then((autoUpdater) => {
      if (autoUpdater && !cancelled) unwire = wireAutoUpdater(autoUpdater, callbacks);
    })
    .catch((err: unknown) => logUpdate("error", `updater initialisation failed: ${String(err)}`));
  return () => {
    cancelled = true;
    unwire?.();
  };
}

/** Register listeners and check timers on a loaded updater. Returns the undo. */
function wireAutoUpdater(autoUpdater: AppUpdater, callbacks: AppUpdateCallbacks): () => void {
  autoUpdater.autoInstallOnAppQuit = true;
  // A (re-)init starts with no attempt in flight.
  clearStagingTimer();
  attemptState = "idle";
  attempt = null;
  checksInFlight = 0;
  activeCallbacks = callbacks;

  autoUpdater.on("update-available", (info: any) => {
    callbacks.onUpdateAvailable(info.version);
  });

  autoUpdater.on("update-downloaded", (info: any) => {
    if (attemptState === "downloading") {
      if (platform() === "darwin") {
        // Squirrel.Mac still has to fetch + validate the ZIP.
        attemptState = "staging";
        clearStagingTimer();
        stagingTimer = setTimeout(() => {
          logUpdate("error", `macOS staging of ${attempt?.version} did not finish within ${STAGING_TIMEOUT_MS / 60_000} min`);
          reportAttemptFailure(null, STAGING_TIMEOUT_CAUSE);
        }, STAGING_TIMEOUT_MS);
      } else {
        attemptState = "downloaded";
      }
    }
    callbacks.onUpdateDownloaded(info.version);
  });

  // Squirrel.Mac has fetched and validated the ZIP: staging is over.
  const nativeUpdater = platform() === "darwin" ? getNativeUpdater() : null;
  const onNativeDownloaded = () => {
    if (attemptState === "staging") {
      clearStagingTimer();
      attemptState = "downloaded";
    }
  };
  nativeUpdater?.on("update-downloaded", onNativeDownloaded);

  autoUpdater.on("error", (err: Error) => {
    // Surface to the log file with a severity tier — never silently swallow.
    const severity = classifyUpdateError(err);
    logUpdate(severity, `${err?.message || err}\n${err?.stack || ""}`.trim());
    callbacks.onError(err);
    if (isAttemptError()) reportAttemptFailure(err);
  });

  if (unannouncedVersion) callbacks.onUpdateAvailable(unannouncedVersion);
  unannouncedVersion = null;

  // Initial check after 60s
  const initialTimer = setTimeout(() => scheduledCheck(autoUpdater), 60_000);

  // Periodic check
  intervalTimer = setInterval(() => scheduledCheck(autoUpdater), CHECK_INTERVAL_MS);

  // The launch smokes (qa/tests/08, 09) assert on this line.
  logUpdate("info", `auto-updater ready v${app.getVersion()}`);

  return () => {
    clearTimeout(initialTimer);
    if (intervalTimer) clearInterval(intervalTimer);
    intervalTimer = null;
    clearStagingTimer();
    nativeUpdater?.removeListener("update-downloaded", onNativeDownloaded);
    attemptState = "idle";
    attempt = null;
    checksInFlight = 0;
    activeCallbacks = null;
  };
}

/**
 * A packaged Linux app that was not started from an AppImage (a .deb install).
 * electron-updater stays inactive there: its checks resolve with nothing, which
 * must not read as "up to date". See change: add-linux-install-methods (D6).
 */
function lacksSelfUpdate(): boolean {
  return app.isPackaged && platform() === "linux" && !process.env.APPIMAGE;
}

/**
 * Trigger an immediate update check, bypassing the 24h timer. Resolves with
 * a typed result so the caller can show the right native dialog.
 * No-op-safe in dev/test: returns an `error` result when the updater is
 * unavailable rather than throwing.
 */
export async function checkForUpdatesNow(): Promise<ManualCheckResult> {
  if (lacksSelfUpdate()) return { type: "no-self-update" };
  const autoUpdater = await loadAutoUpdater();
  if (!autoUpdater) {
    const logPath = getUpdateLogPath();
    return {
      type: "error",
      message: `Updater unavailable in this build — ${logPath ? `see ${logPath}` : "no update log available"}`,
    };
  }
  // A consented download/staging holds electron-updater's shared download
  // promise; a check now could offer (and start) a second one.
  if (bytesInFlight() && attempt) {
    return { type: "pending", version: attempt.version };
  }

  try {
    const result = (await trackedCheck(autoUpdater)) as
      | { isUpdateAvailable?: boolean; updateInfo?: { version?: string } }
      | null
      | undefined;
    const info = result?.updateInfo;
    // electron-updater resolves `isUpdateAvailable` on v6; fall back to a
    // version comparison against the running app when absent.
    const currentVersion: string = autoUpdater.currentVersion?.version ?? app.getVersion();
    const available =
      result?.isUpdateAvailable ??
      (!!info?.version && info.version !== currentVersion);

    if (available && info?.version) {
      // The `update-available` listener shows the dialog; without one yet, keep it for the wiring.
      if (!activeCallbacks) unannouncedVersion = info.version;
      return { type: "update-available", version: info.version };
    }
    return { type: "up-to-date", version: info?.version || currentVersion };
  } catch (err: any) {
    const message = err?.message || String(err);
    logUpdate(classifyUpdateError(err instanceof Error ? err : new Error(message)), message);
    return { type: "error", message };
  }
}

/**
 * Start a consented update attempt for `version` (the version from the
 * `update-available` event the user clicked Download on). A new call replaces
 * the previous attempt. After download, autoInstallOnAppQuit handles restart.
 */
export function downloadAndInstall(version: string): void {
  const autoUpdater = getAutoUpdater();
  if (!autoUpdater) return;
  clearStagingTimer();
  const id = ++attemptSeq;
  attempt = { id, version, installRequested: false };
  attemptState = "downloading";
  // downloadUpdate() rejects on failure, usually alongside an `error` event;
  // reportAttemptFailure reports once per attempt, so the second is a no-op.
  // A rejection from a replaced attempt is ignored.
  let pending: Promise<unknown>;
  try {
    pending = Promise.resolve(autoUpdater.downloadUpdate());
  } catch (err) {
    pending = Promise.reject(err);
  }
  pending.catch((err) => {
    if (attempt?.id !== id) return;
    // A rejection without an `error` event was never logged by the listener.
    const e = err instanceof Error ? err : new Error(String(err));
    logUpdate(classifyUpdateError(e), `${e.message}\n${e.stack || ""}`.trim());
    reportAttemptFailure(err);
  });
}

/**
 * Quit and install the downloaded update immediately.
 */
export function quitAndInstall(): void {
  if (attempt) attempt.installRequested = true;
  const autoUpdater = getAutoUpdater();
  autoUpdater?.quitAndInstall();
}
