// The pass lock of `lessons.db` (K6.1): one OS-held lock serialises every writer pass across processes.
//   - `lessons.lock` sits beside `lessons.db`; `tryPassLock(dir)` opens it with `node:sqlite` (`busy_timeout` 0) and runs
//     `BEGIN IMMEDIATE`: SQLite's reserved lock is an OS file lock, so a second taker gets `SQLITE_BUSY` at once and the OS
//     drops the lock when the holder's process ends, however it ends. Nothing is ever written to the file (0 bytes).
//   - `PassLock.release()` ends the transaction (`ROLLBACK`, then `close()` in a nested `finally`) and is idempotent.
//   - This module is the only code that opens `lessons.lock`: on POSIX, closing any other descriptor of a locked file drops
//     the process's lock on it (design K6.1, Accepted limits). The kernel never unlinks or renames the file.
//   - `setPassHooksForTest` / `passHooks` are the test-only seam the pass of `scopes.ts` calls (none by default: no `await`).
//   - `sleep(ms, signal)` is the abortable timer of the busy backoff; it removes its abort listener on both paths.
// See change: context-manager-kernel (task 13.8).
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const LOCK_FILE = "lessons.lock";

/** `SQLITE_BUSY` / `SQLITE_LOCKED` as `node:sqlite` reports them. */
export const isBusyError = (e: unknown): boolean => {
  const err = e as { errcode?: unknown; message?: unknown };
  return err?.errcode === 5 || err?.errcode === 6 || /SQLITE_BUSY|database is locked/i.test(String(err?.message ?? ""));
};

export interface PassLock {
  /** End the pass transaction and close the connection; a second call does nothing. */
  release(): void;
}

/**
 * Take the pass lock of the store directory `dir`: a lock object, or `"busy"` when another connection holds it (nothing is
 * thrown for that). Any other error (the directory cannot be created, the lock file cannot be opened) closes the
 * connection and is rethrown.
 */
export function tryPassLock(dir: string): PassLock | "busy" {
  mkdirSync(dir, { recursive: true });
  let db: DatabaseSync | undefined;
  try {
    db = new DatabaseSync(join(dir, LOCK_FILE));
    db.exec("PRAGMA busy_timeout=0");
    db.exec("BEGIN IMMEDIATE");
  } catch (e) {
    try {
      db?.close();
    } catch {}
    if (isBusyError(e)) return "busy";
    throw e;
  }
  const held = db;
  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      try {
        held.exec("ROLLBACK");
      } finally {
        held.close();
      }
    },
  };
}

/** Test seam of the pass (see `setPassHooksForTest`). */
export interface PassHooks {
  /** Awaited right after the pass took the lock and sampled `seq`, before it reads the roots. */
  onLocked?: () => void | Promise<void>;
  /** Awaited after the walk or build, before the coverage commit, while the lock is still held. */
  onWalked?: () => void | Promise<void>;
  /** Called on every busy attempt (a held lock or a busy `lessons.db`). */
  onBusy?: () => void;
}
let hooks: PassHooks | undefined;
/** Test only: install (or clear) the pass hooks of this module instance. */
export function setPassHooksForTest(next?: PassHooks): void {
  hooks = next;
}
export const passHooks = (): PassHooks | undefined => hooks;

/** An abortable timer: resolves after `ms` or when `signal` aborts; no abort listener outlives it. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    if (signal.aborted) return done();
    const onAbort = (): void => {
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      done();
    }, ms);
    timer.unref?.();
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
