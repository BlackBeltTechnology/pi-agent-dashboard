/** Lock files: `tickets/.lock` and the lock on the shared registry, with one record and one set of rules (design D4, A7). */
import { randomBytes } from "node:crypto";
import { basename, dirname, join } from "node:path";
import { asIo, TicketError } from "./errors.js";
import type { Operation } from "./operation.js";
import type { Seams } from "./seams.js";

const POLL = 100;
const HEARTBEAT = 30_000;
/** Without a sign of life for this long, a lock is stale when its holder cannot be checked, or was a worker thread. */
const IDLE = 2 * 60_000;
/** … and when its process lives: the process id may belong to another program by now. */
const IDLE_ALIVE = 10 * 60_000;
const DEFAULT_TIMEOUT = 10_000;
const WINDOWS_RETRY = 1_000;
/** Stale locks broken without waiting in between; more in a row mean that breaking does not work here. */
const MOST_BROKEN = 5;

interface LockRecord {
  pid: number;
  host: string;
  started: string;
  token: string;
  worker?: true;
}

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | undefined)?.code;

/**
 * On Windows a rename or unlink fails while a reader has the file open. Retry for up to a second.
 */
export async function retryBusy<T>({ platform, clock }: Seams, run: () => T): Promise<T> {
  const start = clock.now();
  for (let wait = 10; ; wait *= 2) {
    try {
      return run();
    } catch (error) {
      const left = WINDOWS_RETRY - (clock.now() - start);
      if (platform !== "win32" || !["EPERM", "EBUSY", "EACCES"].includes(codeOf(error) ?? "") || left <= 0) throw error;
      await clock.sleep(Math.min(wait, left));
    }
  }
}

function readRecord(seams: Seams, path: string): LockRecord | undefined {
  try {
    const record = JSON.parse(seams.fs.read(path).toString("utf8")) as LockRecord;
    return typeof record?.token === "string" && Number.isInteger(record.pid) && typeof record.host === "string" ? record : undefined;
  } catch {
    return undefined;
  }
}

function isStale(seams: Seams, record: LockRecord | undefined, mtimeMs: number): boolean {
  const idle = seams.clock.now() - mtimeMs;
  if (!record || record.host !== seams.host) return idle >= IDLE;
  if (!seams.isAlive(record.pid)) return true;
  return idle >= (record.worker ? IDLE : IDLE_ALIVE);
}

export class Lock {
  readonly token: string;
  private readonly path: string;
  private readonly seams: Seams;
  private readonly stopHeartbeat: () => void;

  private constructor(seams: Seams, path: string, token: string) {
    this.seams = seams;
    this.path = path;
    this.token = token;
    this.stopHeartbeat = seams.clock.every(HEARTBEAT, () => {
      try {
        if (this.isHeld()) seams.fs.touch(path, seams.clock.now());
      } catch {
        // The next write notices a lost lock by its token.
      }
    });
  }

  /** Does the file still carry this holder's token? */
  isHeld(): boolean {
    return readRecord(this.seams, this.path)?.token === this.token;
  }

  async release(): Promise<void> {
    this.stopHeartbeat();
    if (!this.isHeld()) return;
    try {
      await retryBusy(this.seams, () => this.seams.fs.unlink(this.path));
    } catch {
      // Left behind it names a process that is alive but idle; the staleness rules free it.
    }
  }

  /** One attempt. Returns why it was refused when somebody has the lock. Any other failure throws, and leaves no file. */
  private static create(seams: Seams, path: string): Lock | { refused: unknown } {
    const { fs, clock } = seams;
    const token = randomBytes(12).toString("hex");
    const record: LockRecord = {
      pid: seams.pid,
      host: seams.host,
      started: new Date(clock.now()).toISOString(),
      token,
      ...(seams.worker ? { worker: true } : {}),
    };
    let created = false;
    try {
      fs.create(path, `${JSON.stringify(record)}\n`);
      created = true;
      fs.touch(path, clock.now());
      return new Lock(seams, path, token);
    } catch (error) {
      // On Windows a lock that is being deleted answers `EPERM`, and so does a directory that may not be written.
      if (!created && (codeOf(error) === "EEXIST" || (seams.platform === "win32" && codeOf(error) === "EPERM"))) return { refused: error };
      try {
        // Ours, or cut short by the same failure.
        if (created || !readRecord(seams, path)) fs.unlink(path);
      } catch {
        // There is none, or it goes stale.
      }
      throw asIo(error, `creating ${path}`);
    }
  }

  /**
   * Take the lock, waiting up to the operation's time limit. A stale lock is moved to `brokenDirectory`, or deleted
   * when there is none.
   */
  static async acquire(op: Operation, path: string, brokenDirectory: string | undefined): Promise<Lock> {
    const { seams } = op;
    const { fs, clock } = seams;
    const timeout = op.tree.options.lockTimeoutMs ?? DEFAULT_TIMEOUT;
    const start = clock.now();
    for (let broken = 0; ; ) {
      op.checkpoint();
      const own = Lock.create(seams, path);
      if (own instanceof Lock) return own;
      const stat = fs.stat(path);
      if (stat && stat.type !== "file") throw new TicketError("io", `${path} is no regular file`);
      const holder = stat && readRecord(seams, path);
      // Replaced between the two looks: the age belongs to the old lock.
      if (stat && fs.stat(path)?.signature !== stat.signature && clock.now() - start < timeout) {
        await clock.sleep(1, op.abortSignal);
        continue;
      }
      if (stat && broken < MOST_BROKEN && isStale(seams, holder, stat.mtimeMs)) {
        broken++;
        await breakLock(seams, path, holder?.token, brokenDirectory);
        continue;
      }
      const waited = clock.now() - start;
      if (waited >= timeout) {
        // Nobody holds it, so this is no matter of waiting.
        if (!stat && codeOf(own.refused) !== "EEXIST") throw asIo(own.refused, `creating ${path}`);
        const who = holder ? `process ${holder.pid} on ${holder.host} since ${holder.started}` : "an unknown process";
        throw new TicketError("lock-busy", `${basename(path)} is held by ${who}`, { path, ...(holder ? { pid: holder.pid, host: holder.host, started: holder.started } : {}) });
      }
      await clock.sleep(Math.min(POLL, timeout - waited), op.abortSignal);
    }
  }
}

/** Move a stale lock away. Two writers may judge the same lock; the one that moved a newer lock puts it back. */
async function breakLock(seams: Seams, path: string, token: string | undefined, brokenDirectory: string | undefined): Promise<void> {
  const { fs } = seams;
  const suffix = randomBytes(6).toString("hex");
  const aside = join(dirname(path), `.${basename(path).replace(/^\./, "")}-${suffix}.tix-tmp`);
  const target = brokenDirectory === undefined ? aside : join(brokenDirectory, `broken-${suffix}`);
  // As late as possible, so that a new lock is moved only when it appears within this one call.
  if (readRecord(seams, path)?.token !== token) return;
  try {
    await retryBusy(seams, () => {
      try {
        fs.rename(path, target);
      } catch (error) {
        if (codeOf(error) !== "EXDEV") throw error;
        fs.unlink(path);
      }
    });
  } catch (error) {
    if (codeOf(error) === "ENOENT") return;
    throw asIo(error, `breaking the stale lock ${path}`);
  }
  if (!fs.stat(target)) return;
  const moved = readRecord(seams, target)?.token;
  if (moved === token) {
    if (target === aside) fs.unlink(target);
    return;
  }
  try {
    fs.link(target, path);
  } catch {
    // Another writer has the lock already; the one whose lock was moved stops at its next fencing check.
  }
  fs.unlink(target);
}
