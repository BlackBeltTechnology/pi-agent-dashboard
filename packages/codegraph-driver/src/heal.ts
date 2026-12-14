/**
 * Self-heal for a corrupt CodeGraph index. NARROW trigger — ALL must hold:
 *   - no live lock of any kind (a live writer owns the files),
 *   - the folder's OWN `<dir>/codegraph.db` exists (the CLI walks up to ancestors, so an ancestor's index must
 *     never trigger a heal of this folder),
 *   - `status` failed with a corruption signature (malformed / not a database), OR reports the folder not
 *     initialized although its own non-empty database file exists (not a SQLite file / schema missing — which
 *     would otherwise make `init` fail at CodeGraph's foreign-database check),
 *   - no automatic heal was already attempted since the last success (counted from the shared failure record).
 * A timeout, spawn error, missing binary or an interrupted-but-valid index never heals (that keeps `index`).
 *
 * Steps: record the failure (it lands BEFORE the heal so a second process counts it) and a `heal-attempt`,
 * move `db`/`-wal`/`-shm` aside, `init --yes`, verify with `status`, delete the backup ONLY after the verify;
 * on failure remove the failed build's files and restore the backup.
 *
 * See change: codegraph-project-config-wizard (tasks 6.2, 6.6–6.10; test-plan X6–X10).
 */
import { existsSync, renameSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";
import { codegraphDir } from "./codegraph-dir.js";
import { appendRecord, healAttemptsSinceSuccess, readRecord } from "./failure-record.js";
import { inspectLock, removeStaleLocks } from "./lock.js";
import type { DriverError, DriverResult, IndexStatus } from "./types.js";

/** Appended to the moved-aside database files; deleted only after a verified rebuild. */
export const HEAL_BACKUP_SUFFIX = ".heal-bak";
const DB_FILES = ["codegraph.db", "codegraph.db-wal", "codegraph.db-shm"] as const;

/** SQLite corruption messages as the CodeGraph CLI relays them. */
export const CORRUPTION_RE = /database disk image is malformed|file is not a database|SQLITE_(?:CORRUPT|NOTADB)|malformed database schema|no such table/i;

/** True for a CLI failure whose output carries a corruption signature (never a timeout / spawn error). */
export function isCorruptionError(r: DriverResult<unknown>): boolean {
  return r.kind === "error" && r.code === "exit-nonzero" && CORRUPTION_RE.test(`${r.reason}\n${r.stderr ?? ""}`);
}

/** Size in bytes of the folder's OWN `codegraph.db` (0 when absent or not a regular file). */
export function ownDatabaseSize(cwd: string, env: NodeJS.ProcessEnv = process.env): number {
  try {
    const st = statSync(path.join(codegraphDir(cwd, env), "codegraph.db"));
    return st.isFile() ? st.size : 0;
  } catch {
    return 0;
  }
}

export type HealSkip = "live-lock" | "no-own-db" | "not-corrupt" | "already-attempted";
export type HealOutcome = { healed: true } | { healed: false; skipped: HealSkip };

/** Why a status result does NOT justify a heal; `undefined` = heal is warranted (the cause is the second field). */
export function assessHeal(
  cwd: string,
  status: DriverResult<IndexStatus>,
  env: NodeJS.ProcessEnv = process.env,
): { skip: HealSkip } | { cause: DriverError } {
  if (inspectLock(cwd, undefined, env).state === "live") return { skip: "live-lock" };
  if (!existsOwnDb(cwd, env)) return { skip: "no-own-db" };
  let cause: DriverError | undefined;
  if (status.kind === "error" && isCorruptionError(status)) cause = status;
  else if (status.kind === "ok" && !status.value.initialized && ownDatabaseSize(cwd, env) > 0) {
    cause = { kind: "error", code: "exit-nonzero", reason: "codegraph status reports not initialized although the folder's own codegraph.db exists (not a SQLite file or schema missing)" };
  }
  if (!cause) return { skip: "not-corrupt" };
  if (healAttemptsSinceSuccess(readRecord(cwd, env)) > 0) return { skip: "already-attempted" };
  return { cause };
}

function existsOwnDb(cwd: string, env: NodeJS.ProcessEnv): boolean {
  return existsSync(path.join(codegraphDir(cwd, env), "codegraph.db"));
}

export interface HealDeps {
  /** `init --yes` for the folder (raw spawn; the caller already holds the writer lane). */
  initFresh(cwd: string): Promise<DriverResult<void>>;
  status(cwd: string): Promise<DriverResult<IndexStatus>>;
  env?: NodeJS.ProcessEnv;
}

function removeQuiet(file: string): void {
  try {
    unlinkSync(file);
  } catch {
    /* already gone */
  }
}

/**
 * Run the heal. The caller has already established the preconditions with `assessHeal` and passes its `cause`.
 * Returns ok after a verified rebuild, else the failing step's error with the original files restored.
 */
export async function runHeal(cwd: string, cause: DriverError, deps: HealDeps): Promise<DriverResult<void>> {
  const env = deps.env ?? process.env;
  const dir = codegraphDir(cwd, env);
  // The failure lands in the shared record BEFORE the heal, so another process counts it.
  appendRecord(cwd, { type: "failure", op: "status", code: cause.code, exitCode: cause.exitCode ?? null, stderr: cause.stderr, reason: cause.reason }, { env });
  appendRecord(cwd, { type: "heal-attempt", op: "heal" }, { env });

  const moved: string[] = [];
  let aside = false; // every original file is moved: anything at the original names is the failed build's
  const restore = (): void => {
    if (aside) for (const f of DB_FILES) removeQuiet(path.join(dir, f)); // the failed build's files (incl. new -wal/-shm)
    for (const f of moved) {
      try {
        renameSync(path.join(dir, `${f}${HEAL_BACKUP_SUFFIX}`), path.join(dir, f));
      } catch {
        /* nothing to restore */
      }
    }
  };
  try {
    removeStaleLocks(cwd, inspectLock(cwd, undefined, env), env);
    for (const f of DB_FILES) {
      const from = path.join(dir, f);
      if (!existsSync(from)) continue;
      renameSync(from, path.join(dir, `${f}${HEAL_BACKUP_SUFFIX}`));
      moved.push(f);
    }
    aside = true;
    const built = await deps.initFresh(cwd);
    if (built.kind !== "ok") {
      restore();
      return built;
    }
    const verified = await deps.status(cwd);
    if (verified.kind !== "ok" || !verified.value.initialized) {
      restore();
      return verified.kind === "error"
        ? verified
        : { kind: "error", code: "exit-nonzero", reason: "codegraph status did not verify the rebuilt index; the previous files were restored" };
    }
    for (const f of moved) removeQuiet(path.join(dir, `${f}${HEAL_BACKUP_SUFFIX}`)); // only after the verify
    return { kind: "ok", value: undefined };
  } catch (e) {
    restore();
    return { kind: "error", code: "exit-nonzero", reason: `heal failed: ${e instanceof Error ? e.message : String(e)}` };
  }
}
