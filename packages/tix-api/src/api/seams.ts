/** What the operations take from the outside world. Tests replace single functions; callers cannot. */
import { createHash, randomInt } from "node:crypto";
import * as fs from "node:fs";
import { open, readFile, rm } from "node:fs/promises";
import { hostname } from "node:os";
import { setTimeout as delay } from "node:timers/promises";
import { isMainThread } from "node:worker_threads";
import { createExec, type Exec } from "./exec.js";

export interface EntryStat {
  type: "file" | "directory" | "symlink" | "other";
  size: number;
  mtimeMs: number;
  /** Changes whenever the entry does: modification and change time in nanoseconds, size and inode. */
  signature: string;
}

/** File access, synchronous but for `readAsync` and `copy`. Every path is absolute. */
export interface FileSystem {
  /** The entry itself, a symlink not followed; `undefined` when it does not exist. */
  stat(path: string): EntryStat | undefined;
  list(path: string): string[];
  /** Fails with `ELOOP` on a symlink where the platform can. */
  read(path: string): Buffer;
  /** As `read`, off the main thread, so that several files are read at once. */
  readAsync(path: string): Promise<Buffer>;
  /** The bytes of a file that may be large. */
  chunks(path: string): Iterable<Uint8Array>;
  /** Create a file that must not exist. */
  create(path: string, data: string | Uint8Array): void;
  write(path: string, data: string | Uint8Array): void;
  append(path: string, data: string): void;
  truncate(path: string, size: number): void;
  rename(from: string, to: string): void;
  unlink(path: string): void;
  link(from: string, to: string): void;
  makeDirectory(path: string): void;
  removeDirectory(path: string): void;
  touch(path: string, timeMs: number): void;
  /** Copy a file that may be large, hashing it on the way. */
  copy(from: string, to: string, signal?: AbortSignal): Promise<{ sha256: string; size: number }>;
}

export interface Clock {
  now(): number;
  /** Resolves early, without an error, when the signal is aborted. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
  /** Call `run` every `ms` until the returned function is called. */
  every(ms: number, run: () => void): () => void;
}

export interface Seams {
  fs: FileSystem;
  exec: Exec;
  clock: Clock;
  /** Integer in `[0, max)`. */
  random(max: number): number;
  platform: NodeJS.Platform;
  host: string;
  pid: number;
  worker: boolean;
  isAlive(pid: number): boolean;
}

const NO_FOLLOW = fs.constants.O_NOFOLLOW ?? 0;

const isMissing = (error: unknown): boolean => ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");

function writeThrough(path: string, data: string | Uint8Array, how: number): void {
  const fd = fs.openSync(path, fs.constants.O_WRONLY | fs.constants.O_CREAT | how | NO_FOLLOW);
  try {
    fs.writeFileSync(fd, data);
  } finally {
    fs.closeSync(fd);
  }
}

export const nodeFs: FileSystem = {
  stat(path) {
    try {
      const s = fs.lstatSync(path, { bigint: true });
      const type = s.isSymbolicLink() ? "symlink" : s.isFile() ? "file" : s.isDirectory() ? "directory" : "other";
      return { type, size: Number(s.size), mtimeMs: Number(s.mtimeNs / 1_000_000n), signature: `${s.mtimeNs}:${s.ctimeNs}:${s.size}:${s.ino}` };
    } catch (error) {
      if (isMissing(error)) return undefined;
      throw error;
    }
  },
  list: (path) => fs.readdirSync(path),
  read(path) {
    const fd = fs.openSync(path, fs.constants.O_RDONLY | NO_FOLLOW);
    try {
      return fs.readFileSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  },
  readAsync: (path) => readFile(path, { flag: fs.constants.O_RDONLY | NO_FOLLOW }),
  *chunks(path) {
    const fd = fs.openSync(path, fs.constants.O_RDONLY | NO_FOLLOW);
    try {
      for (;;) {
        const chunk = Buffer.allocUnsafe(1024 * 1024);
        const size = fs.readSync(fd, chunk);
        if (size === 0) return;
        yield chunk.subarray(0, size);
      }
    } finally {
      fs.closeSync(fd);
    }
  },
  create: (path, data) => fs.writeFileSync(path, data, { flag: "wx" }),
  write: (path, data) => writeThrough(path, data, fs.constants.O_TRUNC),
  append: (path, data) => writeThrough(path, data, fs.constants.O_APPEND),
  truncate: (path, size) => fs.truncateSync(path, size),
  rename: (from, to) => fs.renameSync(from, to),
  unlink: (path) => fs.unlinkSync(path),
  link: (from, to) => fs.linkSync(from, to),
  makeDirectory: (path) => void fs.mkdirSync(path, { recursive: true }),
  removeDirectory: (path) => fs.rmdirSync(path),
  touch: (path, timeMs) => fs.utimesSync(path, timeMs / 1000, timeMs / 1000),
  async copy(from, to, signal) {
    const hash = createHash("sha256");
    let size = 0;
    const source = await open(from, "r");
    try {
      const target = await open(to, "wx");
      try {
        const buffer = Buffer.allocUnsafe(1024 * 1024);
        for (;;) {
          signal?.throwIfAborted();
          const { bytesRead } = await source.read(buffer, 0, buffer.length);
          if (bytesRead === 0) break;
          const chunk = buffer.subarray(0, bytesRead);
          hash.update(chunk);
          await target.writeFile(chunk);
          size += bytesRead;
        }
      } catch (error) {
        await target.close();
        await rm(to, { force: true });
        throw error;
      }
      await target.close();
    } finally {
      await source.close();
    }
    return { sha256: hash.digest("hex"), size };
  },
};

export const systemClock: Clock = {
  now: Date.now,
  sleep: (ms, signal) => delay(ms, undefined, signal ? { signal } : {}).then(undefined, () => {}),
  every(ms, run) {
    const timer = setInterval(run, ms);
    timer.unref();
    return () => clearInterval(timer);
  },
};

export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0); // ban:process-kill-ok (signal 0 only asks whether the process lives; tix-api is self-contained, no pi-dashboard-shared dependency)
    return true;
  } catch (error) {
    // `EPERM`: it runs, under another user.
    return (error as NodeJS.ErrnoException).code !== "ESRCH";
  }
}

export const systemSeams = (): Seams => ({
  fs: nodeFs,
  exec: createExec(),
  clock: systemClock,
  random: randomInt,
  platform: process.platform,
  host: hostname(),
  pid: process.pid,
  worker: !isMainThread,
  isAlive: isProcessAlive,
});
