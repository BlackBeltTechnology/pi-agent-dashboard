/**
 * Stale writer-lock detection. CodeGraph writes `<cwd>/.codegraph/codegraph.lock`
 * holding the owner's pid (spike 6.1). A background `init` killed mid-run (session
 * shutdown, cwd eviction) can leave it behind. CodeGraph breaks dead-pid locks itself
 * on acquire, but the driver still checks liveness BEFORE ever calling `codegraph
 * unlock`: clearing a lock held by a RUNNING indexer risks corrupting the index.
 *
 * See change: add-codegraph-code-plane (task 2.11).
 */
import { readFileSync, statSync } from "node:fs";
import path from "node:path";

export type LockState =
  | { state: "none" }
  | { state: "live"; pid: number | undefined }
  | { state: "stale"; pid: number | undefined };

const EMPTY_LOCK_GRACE_MS = 10_000;

export function lockPath(cwd: string): string {
  return path.join(cwd, ".codegraph", "codegraph.lock");
}

/** Signal-0 liveness probe. EPERM means the process exists but is not ours — alive. */
export function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

export function inspectLock(cwd: string, isAlive: (pid: number) => boolean = pidAlive): LockState {
  let text: string;
  try {
    text = readFileSync(lockPath(cwd), "utf8");
  } catch {
    return { state: "none" };
  }
  const pid = Number.parseInt(text.trim(), 10);
  if (!Number.isInteger(pid) || pid <= 0) {
    // An empty/garbled file may be a holder mid-acquire; CodeGraph itself allows 10s of grace.
    try {
      if (Date.now() - statSync(lockPath(cwd)).mtimeMs < EMPTY_LOCK_GRACE_MS) return { state: "live", pid: undefined };
    } catch {
      return { state: "none" };
    }
    return { state: "stale", pid: undefined };
  }
  return isAlive(pid) ? { state: "live", pid } : { state: "stale", pid };
}
