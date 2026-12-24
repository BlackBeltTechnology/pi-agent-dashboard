/**
 * Synchronous read-modify-write of pi's `settings.json` for the startup
 * writers (`bridge-register`, `plugin-bridge-register`). NODE-ONLY.
 *
 * `pi-agent-settings-lock` is the async writer for request handlers. This one
 * also runs in Electron's bundled main process, where `proper-lockfile` cannot
 * be required, so it speaks that library's protocol directly: the lock is the
 * directory `<settings.json>.lock`, stale once its mtime is 10 s old.
 *
 * pi rewrites the file in place, so an unlocked reader can see half a file.
 * See change: preserve-settings-file-identity.
 */
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const STALE_MS = 10_000;
const POLL_MS = 20;
/** pi and the dashboard hold the lock for milliseconds; past this the holder is presumed dead. */
const WAIT_MS = 2_000;

const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code;

function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function removeIfStale(lock: string): boolean {
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs < STALE_MS) return false;
    fs.rmdirSync(lock);
    return true;
  } catch (err) {
    return codeOf(err) === "ENOENT";
  }
}

/** Paths whose lock was still held after a full wait: a start makes many writes and must wait only once. */
const gaveUp = new Set<string>();

interface HeldLock {
  /** False once another process took the lock over, e.g. after this one was suspended past the stale limit. */
  isOurs: () => boolean;
  release: () => void;
}

function holdLock(lock: string): HeldLock {
  const mtimeOf = () => fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs;
  const ours = mtimeOf();
  const isOurs = () => ours !== undefined && mtimeOf() === ours;
  return {
    isOurs,
    release: () => {
      try {
        if (isOurs()) fs.rmdirSync(lock);
      } catch (err) {
        console.warn(`[pi-settings] could not remove ${lock} (${codeOf(err)})`);
      }
    },
  };
}

/** `null` = go on without the lock. Never waits past `waitMs`: registration must not depend on the lock. */
function acquireLock(settingsPath: string, waitMs: number): HeldLock | null {
  const lock = `${settingsPath}.lock`;
  const deadline = Date.now() + (gaveUp.has(settingsPath) ? 0 : waitMs);
  let removedStale = false;
  for (;;) {
    try {
      fs.mkdirSync(lock);
      gaveUp.delete(settingsPath);
      return holdLock(lock);
    } catch (err) {
      // Read-only directory and the like: a write reports its own error.
      if (codeOf(err) !== "EEXIST") return null;
    }
    // Retry at once, but only the first time: a dangling link at the lock path looks gone forever.
    if (!removedStale && removeIfStale(lock)) {
      removedStale = true;
      continue;
    }
    if (Date.now() >= deadline) {
      if (!gaveUp.has(settingsPath)) console.warn(`[pi-settings] ${settingsPath} is still locked; continuing without the lock`);
      gaveUp.add(settingsPath);
      return null;
    }
    sleepSync(POLL_MS);
  }
}

/**
 * `null` = the file exists but cannot be read as a JSON object. Absent = `{}`.
 * Blank = `{}` only under the lock: pi truncates before it writes.
 */
function readObject(settingsPath: string, locked: boolean): Record<string, unknown> | null {
  try {
    const raw = fs.readFileSync(settingsPath, "utf-8").trim();
    if (!raw) return locked ? {} : null;
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch (err) {
    return codeOf(err) === "ENOENT" ? {} : null;
  }
}

/** The end of the symlink chain (which may not exist yet), else the path itself. */
function writeTarget(settingsPath: string): string {
  let target = settingsPath;
  for (let hop = 0; hop < 40; hop++) {
    let link: string;
    try {
      link = fs.readlinkSync(target);
    } catch {
      return target; // not a link, or absent
    }
    target = path.resolve(path.dirname(target), link);
  }
  throw new Error(`${settingsPath} is a symbolic link loop`);
}

function renameWithRetry(from: string, to: string): void {
  for (let attempt = 1; ; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      // Windows: antivirus or a reader holds the target for a moment.
      if (attempt >= 5 || !["EPERM", "EBUSY", "EACCES"].includes(codeOf(err) ?? "")) throw err;
      sleepSync(POLL_MS * attempt);
    }
  }
}

/** Private tmp file beside the target, fsync, the target's mode, rename. */
function replaceFile(settingsPath: string, text: string): void {
  const target = writeTarget(settingsPath);
  const mode = fs.statSync(target, { throwIfNoEntry: false })?.mode;
  const tmp = path.join(path.dirname(target), `.${randomBytes(6).toString("hex")}.settings.tmp`);
  try {
    const fd = fs.openSync(tmp, "wx", mode === undefined ? undefined : 0o600);
    try {
      fs.writeFileSync(fd, text); // loops over short writes, unlike writeSync
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (mode !== undefined) fs.chmodSync(tmp, mode & 0o7777);
    renameWithRetry(tmp, target);
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/**
 * Run `mutate` on the current settings under pi's lock; it edits the object in
 * place and returns whether to write. `"unreadable"`: the file cannot be read
 * as a JSON object, `mutate` was not called and nothing was written.
 */
export function updatePiSettingsSync(
  settingsPath: string,
  mutate: (settings: Record<string, unknown>) => boolean,
  opts: { waitMs?: number } = {},
): "written" | "unchanged" | "unreadable" {
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  const lock = acquireLock(settingsPath, opts.waitMs ?? WAIT_MS);
  try {
    const settings = readObject(settingsPath, lock !== null);
    if (!settings) return "unreadable";
    if (!mutate(settings)) return "unchanged";
    if (lock && !lock.isOurs()) throw new Error(`${settingsPath}: the settings lock was taken over; nothing written`);
    replaceFile(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
    return "written";
  } finally {
    lock?.release();
  }
}
