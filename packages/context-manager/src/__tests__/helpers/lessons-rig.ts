// Shared rig of the lessons-store suites (K6): a temp git repo as `<root>` under a temp HOME, the kernel
// flag on, a `console.warn` spy, a recording wrapper around the process query-worker host, and the
// blocking real-worker variant of kb's test seam. See change: context-manager-kernel (tasks 8.1–8.4e).
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { createQueryWorkerHost, type QueryOutcome, type QueryWorkerHost, setQueryWorkerHost } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, beforeEach, type MockInstance, vi } from "vitest";
import { claimPath, lessonsDb, type ScopeCall } from "../../scopes.js";

export const BLOCKING_WORKER = new URL("../../../../kb/src/__tests__/helpers/blocking-query-worker.mjs", import.meta.url);
export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const body = (s: string) => `${s} — a body long enough to stay its own chunk after the minimum-size merge pass of the markdown chunker.`;

export interface LessonsRig {
  home: string;
  /** Canonical git toplevel (`<root>`). */
  root: string;
  loadDir: string;
  db: string;
  warn: MockInstance<typeof console.warn>;
}

/** Registers the per-test environment; the returned object is refreshed before every test. */
export function useLessonsRig(): LessonsRig {
  const rig = {} as LessonsRig;
  const saved: Record<string, string | undefined> = {};
  const ENV = ["HOME", "PI_CONTEXT_MANAGER", "KB_FRESHNESS_BUDGET_MS", "KB_QUERY_TIMEOUT_MS", "KB_QUERY_WORKER"];
  beforeEach(() => {
    for (const k of ENV) saved[k] = process.env[k];
    rig.home = realpathSync(mkdtempSync(join(tmpdir(), "cm-lessons-home-")));
    rig.root = realpathSync(mkdtempSync(join(tmpdir(), "cm-lessons-root-")));
    rig.loadDir = mkdtempSync(join(tmpdir(), "cm-lessons-load-"));
    process.env.HOME = rig.home;
    process.env.PI_CONTEXT_MANAGER = "1";
    execFileSync("git", ["init", "-q", "-b", "main"], { cwd: rig.root, env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" } });
    rig.db = lessonsDb(rig.root);
    rig.warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });
  afterEach(() => {
    setQueryWorkerHost(null)?.shutdown();
    vi.restoreAllMocks();
    for (const k of ENV) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    for (const d of [rig.home, rig.root, rig.loadDir]) rmSync(d, { recursive: true, force: true });
  });
  return rig;
}

export const call = (rig: LessonsRig, owner: object, signal?: AbortSignal, cwd = rig.root): ScopeCall => ({ cwd, owner, signal });

/** Write a lesson file under the project (`<root>/.pi/lessons/`) or global (`~/.pi/agent/lessons/`) root. */
export function writeLesson(rig: LessonsRig, name: string, text: string, where: "project" | "global" = "project"): string {
  const dir = where === "project" ? join(rig.root, ".pi", "lessons") : join(rig.home, ".pi", "agent", "lessons");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, `# ${name.replace(/\.md$/, "")}\n${body(text)}\n`);
  return file;
}

export interface Recorded {
  run: { msg: Record<string, any>; opts: Record<string, any> }[];
  closeDb: { db: string; opts?: { hold?: boolean } }[];
  release: object[];
  unhold: string[];
  shutdown: number;
  /** Ordered event log (`close(hold)`, `acked`, `unhold`, …). */
  log: string[];
}
export interface RecordingHost {
  host: QueryWorkerHost;
  real: QueryWorkerHost;
  rec: Recorded;
  /** The next `run` is held in the real worker (blocking seam) until `file` exists. */
  blockNext(file: string): void;
  /** Called at `closeDb` / `unhold` entry (the test reads the filesystem there). */
  onCall?: (what: "closeDb" | "unhold", arg: string) => void;
}

/** A recording wrapper around a real host, installed as the process host. `workerData` selects a worker variant. */
export function installRecordingHost(real: QueryWorkerHost = createQueryWorkerHost({ workerUrl: BLOCKING_WORKER, useWorker: true })): RecordingHost {
  const rec: Recorded = { run: [], closeDb: [], release: [], unhold: [], shutdown: 0, log: [] };
  let blockFile: string | undefined;
  const out: RecordingHost = {
    real,
    rec,
    blockNext: (file) => {
      blockFile = file;
    },
    host: {
      run: (msg, opts) => {
        const sent = blockFile ? { ...msg, blockUntilFile: blockFile } : msg;
        blockFile = undefined;
        rec.run.push({ msg, opts: opts as Record<string, any> });
        return real.run(sent, opts) as Promise<QueryOutcome<never>>;
      },
      closeDb: async (db, opts) => {
        rec.closeDb.push({ db, opts });
        rec.log.push(opts?.hold ? "closeDb(hold)" : "closeDb");
        out.onCall?.("closeDb", db);
        await real.closeDb(db, opts);
        rec.log.push("acked");
      },
      close: (db) => real.close(db),
      unhold: (db) => {
        rec.unhold.push(db);
        rec.log.push("unhold");
        out.onCall?.("unhold", db);
        real.unhold(db);
      },
      release: (owner) => {
        rec.release.push(owner);
        real.release(owner);
      },
      shutdown: () => {
        rec.shutdown++;
        real.shutdown();
      },
    } as QueryWorkerHost,
  };
  setQueryWorkerHost(out.host);
  return out;
}

/** A live, unrelated child process (a recycled PID); `kill()` ends it. */
export function liveChild(): { pid: number; kill: () => void } {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { stdio: "ignore" });
  return { pid: child.pid as number, kill: () => void child.kill("SIGKILL") };
}
/** A PID that is certainly dead: a child that already exited. */
export async function deadPid(): Promise<number> {
  const child = spawn(process.execPath, ["-e", ""], { stdio: "ignore" });
  await new Promise((r) => child.once("exit", r));
  return child.pid as number;
}

/** Write `<lessons.db>.build-claim` naming `pid` on this host. */
export function writeClaim(db: string, pid: number): string {
  mkdirSync(join(db, ".."), { recursive: true });
  const path = claimPath(db);
  writeFileSync(path, JSON.stringify({ pid, hostname: hostname(), startedAt: Date.now() }));
  return path;
}
