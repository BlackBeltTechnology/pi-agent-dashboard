/**
 * Per-worktree dispatch lock (file under `<git-common-dir>/implement-it/`).
 * Publication is atomic (temp file + `link`, so the lock never exists empty);
 * stale reclamation runs under a `.reclaim` guard and re-checks the observed
 * holder; release and the pending marker touch only a lock this caller owns.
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
    // Stale: reclaim under a guard, removing the lock only if it still holds what we saw.
    const guard = `${file}.reclaim`;
    if (!publish(guard, mine)) {
      // A reclaimer killed mid-reclaim leaves its guard: clear it once its holder is dead.
      const g = read(guard);
      if (g !== null && lockDecision(g, deps.isAlive, deps.now()) === "busy") return busy("reclaim in progress");
      if (g !== null && read(guard) === g) unlinkQuiet(guard);
      continue;
    }
    try {
      if (read(file) === holder) unlinkQuiet(file);
    } finally {
      unlinkQuiet(guard);
    }
  }
  return { ok: false, code: "lock_failed", message: `could not take ${file}` };
}
