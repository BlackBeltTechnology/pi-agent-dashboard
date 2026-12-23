/** Stand-ins for the outside world of `src/api/seams.ts`. */
import { hostname } from "node:os";
import { createExec, type Exec, type ExecOptions } from "../src/api/exec.js";
import { type Clock, type FileSystem, isProcessAlive, nodeFs, type Seams, systemClock } from "../src/api/seams.js";
import { random } from "../src/format/__tests__/helpers/fixture.js";

export const NOW = Date.parse("2026-12-03T10:00:00.000Z");

/** Time moves only when somebody sleeps or a test advances it. */
export class FakeClock implements Clock {
  time: number;
  /** Lengths of every sleep. */
  readonly sleeps: number[] = [];
  private readonly timers = new Set<{ at: number; ms: number; run: () => void }>();

  constructor(time = NOW) {
    this.time = time;
  }

  now(): number {
    return this.time;
  }

  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.time = Math.max(this.time, due.at);
      due.at += due.ms;
      due.run();
    }
    this.time = end;
  }

  async sleep(ms: number, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return;
    this.sleeps.push(ms);
    this.advance(ms);
    // A turn of the event loop, so that a real process or another caller gets on.
    await new Promise((resolve) => setImmediate(resolve));
  }

  every(ms: number, run: () => void): () => void {
    const timer = { at: this.time + ms, ms, run };
    this.timers.add(timer);
    return () => void this.timers.delete(timer);
  }
}

export interface ExecCall {
  args: readonly string[];
  options: ExecOptions;
}

export interface FakeSeams extends Seams {
  clock: FakeClock;
  /** Every `git` call, without its leading `-C <root>`. */
  calls: ExecCall[];
  /** Paths handed to `fs.read`, `fs.readAsync` and `fs.chunks`. */
  reads: string[];
}

const lines = (calls: readonly ExecCall[]): string[] => calls.map((c) => c.args.join(" "));
/** `git` command lines of a run. */
export const commandLines = (seams: FakeSeams): string[] => lines(seams.calls);

export interface SeamOverrides extends Partial<Omit<Seams, "fs" | "exec" | "clock">> {
  fs?: Partial<FileSystem>;
  exec?: (args: readonly string[], options: ExecOptions, real: Exec) => ReturnType<Exec> | undefined;
  clock?: Clock;
  env?: () => NodeJS.ProcessEnv;
}

let instances = 0;

/** Replacements see paths with `/` on every platform; Node takes them on Windows too. */
function withPlainPaths(fs: Partial<FileSystem>, platform: NodeJS.Platform): Partial<FileSystem> {
  if (platform !== "win32") return fs;
  const plain = (value: unknown) => (typeof value === "string" && /^[A-Za-z]:\\/.test(value) ? value.replaceAll("\\", "/") : value);
  const wrap = (run: (...args: unknown[]) => unknown) => (...args: unknown[]) => run(...args.map(plain));
  return Object.fromEntries(Object.entries(fs).map(([name, run]) => [name, wrap(run as (...args: unknown[]) => unknown)]));
}

/** Real files and a real `git`, a fake clock, seeded ids, and single functions replaced. */
export function fakeSeams({ fs, exec, env, clock = new FakeClock(), ...rest }: SeamOverrides = {}): FakeSeams {
  const calls: ExecCall[] = [];
  const reads: string[] = [];
  // Another seed each time, or two clones would hand out the same ids.
  const next = random(++instances);
  const real = createExec(env ? { env } : {});
  const files: FileSystem = { ...nodeFs, ...withPlainPaths(fs ?? {}, process.platform) };
  // A test that replaces `read` means every read.
  if (fs?.read && !fs.readAsync) files.readAsync = async (path) => files.read(path);
  return {
    fs: {
      ...files,
      read: (path) => {
        reads.push(path.replaceAll("\\", "/"));
        return files.read(path);
      },
      readAsync: (path) => {
        reads.push(path.replaceAll("\\", "/"));
        return files.readAsync(path);
      },
      chunks: (path) => {
        reads.push(path.replaceAll("\\", "/"));
        return files.chunks(path);
      },
    },
    exec: (args, options = {}) => {
      const own = args[0] === "-C" ? args.slice(2) : args;
      calls.push({ args: own, options });
      return exec?.(own, options, () => real(args, options)) ?? real(args, options);
    },
    clock: clock as FakeClock,
    random: (max) => Math.floor(next() * max),
    platform: process.platform,
    host: hostname(),
    pid: process.pid,
    worker: false,
    isAlive: isProcessAlive,
    calls,
    reads,
    ...rest,
  };
}

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
/** A `random` seam that yields exactly these ids, then seeded ones. */
export function fixedIds(...ids: string[]): (max: number) => number {
  const queue = ids.join("").split("").map((c) => ALPHABET.indexOf(c));
  const next = random(11);
  return (max) => queue.shift() ?? Math.floor(next() * max);
}

/** The test's date, and waiting that takes real time, for callers that wait for each other. */
export function realClock(): Clock {
  const start = Date.now();
  return { ...systemClock, now: () => NOW + (Date.now() - start) };
}
