/** What the worktrees of one clone share in `<git-common-dir>/tix/`: reserved keys and claims (design D4). */
import { join } from "node:path";
import { asIo, TicketError } from "./errors.js";
import { Lock } from "./lock.js";
import type { Operation } from "./operation.js";

export interface Reservation {
  key: string;
  /** Only of `resolve`, so that a re-run of the same merge takes the same key. */
  mergeHead?: string;
  createId?: string;
}

export interface Claim {
  key: string;
  worktree: string;
  person: string;
  ts: string;
}

const CLAIM_AGE = 24 * 3_600_000;

/** `<git-common-dir>/tix`, created when missing. Git mode only. */
export function sharedDirectory(op: Operation): string {
  const directory = join(op.tree.commonDir as string, "tix");
  try {
    op.seams.fs.makeDirectory(directory);
  } catch (error) {
    throw asIo(error, `creating ${directory}`);
  }
  return directory;
}

export class Registry {
  private readonly op: Operation;
  private readonly directory: string;

  private readonly lock: Lock;

  private constructor(op: Operation, directory: string, lock: Lock) {
    this.op = op;
    this.lock = lock;
    this.directory = directory;
  }

  /** Run with the registry locked. In tree mode there is none: a scratch tree has a single writer. */
  static async use<T>(op: Operation, run: (registry: Registry | undefined) => Promise<T>): Promise<T> {
    if (!op.isGit) return run(undefined);
    const directory = sharedDirectory(op);
    const lock = await Lock.acquire(op, join(directory, "keys.lock"), directory);
    try {
      return await run(new Registry(op, directory, lock));
    } finally {
      await lock.release();
    }
  }

  private lines<T extends { key: string }>(name: string): T[] {
    const path = join(this.directory, name);
    const { fs } = this.op.seams;
    if (!fs.stat(path)) return [];
    return fs
      .read(path)
      .toString("utf8")
      .split("\n")
      .flatMap((line) => {
        try {
          const value = JSON.parse(line) as T;
          return typeof value?.key === "string" ? [value] : [];
        } catch {
          return [];
        }
      });
  }

  private write(name: string, list: readonly object[]): void {
    const { fs } = this.op.seams;
    const path = join(this.directory, name);
    if (!this.lock.isHeld()) throw new TicketError("lock-busy", "the lock on the shared registry was taken over by another process");
    const text = list.map((entry) => `${JSON.stringify(entry)}\n`).join("");
    try {
      fs.write(`${path}.tix-tmp`, text);
      fs.rename(`${path}.tix-tmp`, path);
    } catch (error) {
      throw asIo(error, `writing ${path}`);
    }
  }

  reservations(): Reservation[] {
    return this.lines<Reservation>("keys");
  }

  reserve(list: readonly Reservation[]): void {
    if (list.length > 0) this.write("keys", [...this.reservations(), ...list]);
  }

  /** Claims that count: younger than a day, by a worktree that still exists. */
  claims(): Claim[] {
    const { fs, clock } = this.op.seams;
    return this.lines<Claim>("claims").filter(
      (c) => typeof c.worktree === "string" && clock.now() - Date.parse(c.ts) < CLAIM_AGE && fs.stat(c.worktree) !== undefined,
    );
  }

  /** Who else works on the ticket. */
  otherClaim(key: string): Claim | undefined {
    return this.claims().find((c) => c.key === key && c.worktree !== this.op.tree.root);
  }

  /** Replace the claims of a ticket, and drop those that count no more. Returns how to undo it. */
  setClaim(key: string, person: string | undefined): () => void {
    const before = this.lines<Claim>("claims");
    const ts = new Date(this.op.seams.clock.now()).toISOString();
    const own = person === undefined ? [] : [{ key, worktree: this.op.tree.root, person, ts }];
    const after = [...this.claims().filter((c) => c.key !== key), ...own];
    if (JSON.stringify(after) === JSON.stringify(before)) return () => {};
    this.write("claims", after);
    return () => this.write("claims", before);
  }
}
