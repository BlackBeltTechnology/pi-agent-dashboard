/**
 * Size bound for `~/.pi/dashboard/server.log`: copy to `server.log.1`, then
 * truncate in place. Never renamed or unlinked — the log is the inherited
 * stdout of a detached server (and is appended to by other launchers), so a
 * rename would move the inode under every writer. `O_APPEND` writers continue
 * at the new end. Lines written between copy and truncate are lost, as with
 * logrotate `copytruncate`.
 * See change: harden-log-retention-and-meta-writes (D4).
 */
import { copyFile as fsCopyFile, open } from "node:fs/promises";
import { getDashboardServerLogPath } from "@blackbelt-technology/pi-dashboard-shared/dashboard-paths.js";
import { isUnsafeTestHomeScan } from "../auth/test-env-guard.js";

const CHECK_INTERVAL_MS = 60_000;

export interface ServerLogRotationOptions {
  /** Rotate at or above this size; 0 disables. */
  maxBytes: number;
  logPath?: string;
  intervalMs?: number;
  isUnsafeTestHomeScan?: () => boolean;
  /** Test seam: a failing copy. */
  copyFile?: (from: string, to: string) => Promise<void>;
  log?: Pick<Console, "warn" | "info">;
}

/** Last reported error per log file, so a persisting one is logged once. */
const reportedErrors = new Map<string, string>();

function reportOnce(logPath: string, what: string, err: unknown, log: Pick<Console, "warn">): void {
  const key = `${what}:${(err as NodeJS.ErrnoException)?.code ?? err}`;
  if (reportedErrors.get(logPath) === key) return;
  reportedErrors.set(logPath, key);
  log.warn(`[server-log] ${what} failed for ${logPath}:`, err);
}

/** One check. Resolves to whether the log was truncated; never rejects. */
export async function rotateServerLog(options: ServerLogRotationOptions): Promise<boolean> {
  const { maxBytes, logPath = getDashboardServerLogPath(), copyFile = fsCopyFile, log = console } = options;
  try {
    if (!(maxBytes > 0) || (options.isUnsafeTestHomeScan ?? isUnsafeTestHomeScan)()) return false;
    // Opened writable up front: a log we may not truncate is not copied either,
    // or every check would copy the same oversized file again.
    const handle = await open(logPath, "r+");
    try {
      const { size } = await handle.stat();
      if (size < maxBytes) {
        reportedErrors.delete(logPath); // healthy again: a later failure is news
        return false;
      }
      let copyError: unknown;
      try {
        await copyFile(logPath, `${logPath}.1`);
      } catch (err) {
        copyError = err; // full disk: reclaiming the space beats keeping history
      }
      await handle.truncate(0);
      if (copyError) {
        reportOnce(logPath, "copy to .1", copyError, log);
      } else {
        reportedErrors.delete(logPath);
        log.info(`[server-log] rotated ${size} bytes to ${logPath}.1`);
      }
      return true;
    } finally {
      await handle.close();
    }
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "ENOENT") reportOnce(logPath, "rotation", err, log);
    return false;
  }
}

/** Check now and then every minute on an unref'd timer, one check at a time. Returns the stop function. */
export function startServerLogRotation(options: ServerLogRotationOptions): () => void {
  let running = false;
  const check = () => {
    if (running) return;
    running = true;
    void rotateServerLog(options)
      .catch((err) => console.warn("[server-log] rotation check failed:", err))
      .finally(() => {
        running = false;
      });
  };
  check();
  const timer = setInterval(check, options.intervalMs ?? CHECK_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
