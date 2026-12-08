/**
 * Per-worktree dispatch lock (file under `<git-common-dir>/implement-it/`).
 * Publication is atomic (temp file + `link`, so the lock never exists empty);
 * stale reclamation runs under a per-generation guard (`reclaimStale`); release
 * and the pending marker touch only a lock this caller owns; a pending record
 * is removed only by an explicit reconcile (`clearPending`).
 * Decision rules live in `decide.ts#lockDecision`. See change: implement-it.
 */
import { createHash, randomBytes } from "node:crypto";
import { linkSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { lockDecision } from "./decide.ts";

export interface LockDeps {
  pid: number;
  now: () => number;
  isAlive: (pid: number) => boolean;
}

export type Acquired = { ok: true; release: () => void; markPending: () => void };
export type Refused = { ok: false; code: "dispatch_in_progress" | "lock_failed"; message: string };

/** Keyed by the canonical cwd — the server queues initial prompts by canonical cwd. */
export function lockFileFor(dir: string, canonicalCwd: string): string {
  return join(dir, `${createHash("sha256").update(canonicalCwd).digest("hex").slice(0, 16)}.lock`);
}

const read = (f: string): string | null => {
  try {
    return readFileSync(f, "utf8");
  } catch {
    return null;
  }
};
const unlinkQuiet = (f: string): void => {
  try {
    unlinkSync(f);
  } catch {
    /* already gone */
  }
};

/** Create `file` holding `content` only if it does not exist — atomically, never empty. */
function publish(file: string, content: string): boolean {
  const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
  writeFileSync(tmp, content);
  try {
    linkSync(tmp, file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw e;
  } finally {
    unlinkQuiet(tmp);
  }
}

/** Reclaim guard for one lock generation (`holder`); never deleted by anyone but its own holder. */
export function guardFor(file: string, holder: string): string {
  return `${file}.reclaim-${createHash("sha256").update(holder).digest("hex").slice(0, 12)}`;
}

/**
 * Remove the stale lock generation `holder`. Only the holder of that generation's
 * guard may unlink it, and the lock can only leave generation `holder` through
 * that unlink, so "still `holder`? → unlink" cannot hit a newer owner. A guard
 * whose holder died is never deleted; the takeover descends to the next-level
 * guard instead.
 */
export function reclaimStale(file: string, holder: string, deps: LockDeps): "done" | "busy" {
  let guard = guardFor(file, holder);
  for (let depth = 0; depth < 4; depth++) {
    if (publish(guard, String(deps.pid))) {
      try {
        if (read(file) === holder) unlinkQuiet(file);
      } finally {
        unlinkQuiet(guard); // own guard; a late taker re-checks the generation before unlinking
      }
      return "done";
    }
    const g = read(guard);
    if (g === null) continue; // its holder just finished — retry this level
    if (lockDecision(g, deps.isAlive, deps.now()) === "busy") return "busy";
    guard = guardFor(guard, g);
  }
  return "busy";
}

/** Explicit reconcile: remove a `pending` record (never a live dispatcher's pid record). */
export function clearPending(file: string): boolean {
  const cur = read(file);
  if (cur === null || !/^pending \d+$/.test(cur.trim())) return false;
  if (read(file) !== cur) return false;
  unlinkQuiet(file);
  return true;
}

export function acquireLock(file: string, deps: LockDeps): Acquired | Refused {
  const mine = String(deps.pid);
  const busy = (detail: string): Refused => ({ ok: false, code: "dispatch_in_progress", message: `another dispatch holds ${file} (${detail})` });
  for (let attempt = 0; attempt < 3; attempt++) {
    if (publish(file, mine)) {
      let owned = mine;
      return {
        ok: true,
        release: () => {
          if (read(file) === owned) unlinkQuiet(file);
        },
        markPending: () => {
          if (read(file) !== owned) return;
          const next = `pending ${deps.now()}`;
          const tmp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
          writeFileSync(tmp, next);
          renameSync(tmp, file);
          owned = next;
        },
      };
    }
    const holder = read(file);
    if (holder === null) continue; // released between our publish and read
    if (lockDecision(holder, deps.isAlive, deps.now()) === "busy") return busy(holder.trim());
    if (reclaimStale(file, holder, deps) === "busy") return busy("reclaim in progress");
  }
  return { ok: false, code: "lock_failed", message: `could not take ${file}` };
}
