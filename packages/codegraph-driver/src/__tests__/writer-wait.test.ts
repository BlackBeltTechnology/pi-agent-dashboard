/**
 * Background writer wait: backoff, bound, long-lived holders, foreground single attempts, no failure on busy.
 * Fake clock + scripted attempt/inspect for the loop; a real driver over the fake binary for the end-to-end rows.
 * See change: codegraph-project-config-wizard (tasks 5.3, 5.7, 5.10, 5.11; test-plan E17, X1, X2).
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  type BusyTimeoutInfo,
  createDriver,
  type DriverResult,
  type LockState,
  lockWaitBoundMs,
  type WaitClock,
  waitForWriter,
} from "../index.js";
import { type FakeConfig, makeFake, statusJson, tmp } from "./fake-codegraph.js";

const posix = process.platform !== "win32";
const OK: DriverResult<void> = { kind: "ok", value: undefined };
const LOCKED: DriverResult<void> = { kind: "error", code: "lock-held", reason: "CodeGraph database is locked by another process (PID 7)." };
const NONE: LockState = { state: "none" };
const SHORT = (pid = 7): LockState => ({ state: "live", pid, holder: "short-lived", file: "writer.pid", mode: "rebuild" });
const LONG = (pid = 8): LockState => ({ state: "live", pid, holder: "long-lived", file: "writer.pid", mode: "daemon" });

function fakeClock(): WaitClock & { t: number; sleeps: number[] } {
  const c = {
    t: 0,
    sleeps: [] as number[],
    now: () => c.t,
    sleep: async (ms: number) => {
      c.sleeps.push(ms);
      c.t += ms;
    },
  };
  return c;
}

describe("waitForWriter loop (fake clock)", () => {
  it("E17: a live short-lived lock → checks back off 250, 500, 1000, 2000, 4000, 4000 … and stop at 30,000 ms", async () => {
    const clock = fakeClock();
    let attempts = 0;
    const r = await waitForWriter({
      cwd: "/x",
      clock,
      inspect: () => SHORT(),
      attempt: async () => {
        attempts++;
        return OK;
      },
    });
    expect(clock.sleeps.slice(0, 6)).toEqual([250, 500, 1000, 2000, 4000, 4000]);
    expect(Math.max(...clock.sleeps)).toBe(4000);
    expect(clock.t).toBe(30_000);
    expect(clock.sleeps.reduce((a, b) => a + b, 0)).toBe(30_000);
    expect(attempts).toBe(0); // a live short-lived lock is never spawned against
    expect(r).toMatchObject({ kind: "error", code: "busy", pid: 7, holder: "short-lived" });
  });

  it("a lock released mid-wait lets the attempt run and its result is returned", async () => {
    const clock = fakeClock();
    let checks = 0;
    const r = await waitForWriter({
      cwd: "/x",
      clock,
      inspect: () => (++checks <= 3 ? SHORT() : NONE),
      attempt: async () => OK,
    });
    expect(r).toEqual(OK);
    expect(clock.sleeps).toEqual([250, 500, 1000]);
  });

  it("X1: lock taken between check and spawn → attempt returns lock-held, the loop continues inside the bound, no failure", async () => {
    const clock = fakeClock();
    const timeouts: BusyTimeoutInfo[] = [];
    let attempts = 0;
    const r = await waitForWriter({
      cwd: "/x",
      clock,
      inspect: () => NONE, // clear at check time every time
      attempt: async () => (++attempts < 4 ? LOCKED : OK),
      onBusyTimeout: (i) => timeouts.push(i),
    });
    expect(r).toEqual(OK);
    expect(attempts).toBe(4);
    expect(clock.sleeps).toEqual([250, 500, 1000]);
    expect(timeouts).toEqual([]);
  });

  it("X1: live at check, then lock-held from the spawn, still continues", async () => {
    const clock = fakeClock();
    const checks = [SHORT(), NONE, SHORT(), NONE, NONE];
    let attempts = 0;
    const r = await waitForWriter({
      cwd: "/x",
      clock,
      inspect: () => checks.shift() ?? NONE,
      attempt: async () => (++attempts === 1 ? LOCKED : OK),
    });
    expect(r).toEqual(OK);
    expect(attempts).toBe(2);
  });

  it("X2: lock live for 31 s → busy with the holder pid, exactly one busy-timeout record, no failure code", async () => {
    const clock = fakeClock();
    const timeouts: BusyTimeoutInfo[] = [];
    const r = await waitForWriter({
      cwd: "/proj",
      clock,
      inspect: () => (clock.t < 31_000 ? SHORT(4321) : NONE),
      attempt: async () => OK,
      onBusyTimeout: (i) => timeouts.push(i),
    });
    expect(r).toMatchObject({ kind: "error", code: "busy", pid: 4321, holder: "short-lived" });
    expect(r.kind === "error" && r.code).not.toBe("exit-nonzero");
    expect(timeouts).toEqual([{ cwd: "/proj", pid: 4321, holder: "short-lived", mode: "rebuild", waitedMs: 30_000 }]);
  });

  it("a lock that ends exactly at the bound is still caught by the final check", async () => {
    const clock = fakeClock();
    const r = await waitForWriter({ cwd: "/x", clock, inspect: () => (clock.t < 30_000 ? SHORT() : NONE), attempt: async () => OK });
    expect(r).toEqual(OK);
  });

  it("long-lived holder: never waited on — busy at once, no sleep, no attempt, no timeout record", async () => {
    const clock = fakeClock();
    const timeouts: BusyTimeoutInfo[] = [];
    let attempts = 0;
    const r = await waitForWriter({
      cwd: "/x",
      clock,
      inspect: () => LONG(55),
      attempt: async () => {
        attempts++;
        return OK;
      },
      onBusyTimeout: (i) => timeouts.push(i),
    });
    expect(r).toMatchObject({ kind: "error", code: "busy", pid: 55, holder: "long-lived" });
    expect(clock.sleeps).toEqual([]);
    expect(attempts).toBe(0);
    expect(timeouts).toEqual([]);
  });

  it("long-lived holder appearing mid-wait stops the wait", async () => {
    const clock = fakeClock();
    const checks = [SHORT(), LONG()];
    const r = await waitForWriter({ cwd: "/x", clock, inspect: () => checks.shift() ?? LONG(), attempt: async () => OK });
    expect(r).toMatchObject({ code: "busy", holder: "long-lived" });
    expect(clock.sleeps).toEqual([250]);
  });

  it("a non-lock error is returned immediately, never retried", async () => {
    const clock = fakeClock();
    const boom: DriverResult<void> = { kind: "error", code: "exit-nonzero", reason: "boom" };
    let attempts = 0;
    const r = await waitForWriter({
      cwd: "/x",
      clock,
      inspect: () => NONE,
      attempt: async () => {
        attempts++;
        return boom;
      },
    });
    expect(r).toBe(boom);
    expect(attempts).toBe(1);
    expect(clock.sleeps).toEqual([]);
  });

  it("an explicit bound governs, and a zero bound never sleeps", async () => {
    const clock = fakeClock();
    await waitForWriter({ cwd: "/x", clock, boundMs: 1_000, inspect: () => SHORT(), attempt: async () => OK });
    expect(clock.sleeps).toEqual([250, 500, 250]);
    const zero = fakeClock();
    const r = await waitForWriter({ cwd: "/x", clock: zero, boundMs: 0, inspect: () => SHORT(), attempt: async () => OK });
    expect(zero.sleeps).toEqual([]);
    expect(r).toMatchObject({ code: "busy" });
  });
});

describe("lockWaitBoundMs", () => {
  it("defaults to 30 s; CODEGRAPH_LOCK_WAIT_MS overrides with a non-negative integer", () => {
    expect(lockWaitBoundMs({})).toBe(30_000);
    expect(lockWaitBoundMs({ CODEGRAPH_LOCK_WAIT_MS: "5000" })).toBe(5_000);
    expect(lockWaitBoundMs({ CODEGRAPH_LOCK_WAIT_MS: "0" })).toBe(0);
    expect(lockWaitBoundMs({ CODEGRAPH_LOCK_WAIT_MS: "-1" })).toBe(30_000);
    expect(lockWaitBoundMs({ CODEGRAPH_LOCK_WAIT_MS: "soon" })).toBe(30_000);
  });
});

describe.skipIf(!posix)("driver background vs foreground writers", () => {
  function setup(config: FakeConfig = {}) {
    const root = tmp();
    const log = path.join(root, "log.jsonl");
    const bin = makeFake(path.join(root, "b"), { logFile: log, status: statusJson(), failWhileLockFile: true, ...config });
    const cwd = tmp("cg-cwd-");
    const clock = fakeClock();
    const timeouts: BusyTimeoutInfo[] = [];
    const driver = createDriver({
      resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined },
      lockWait: { clock },
      onBusyTimeout: (i) => timeouts.push(i),
    });
    const verbs = (): string[] => {
      try {
        return readFileSync(log, "utf8").trim().split("\n").filter(Boolean).map((l) => (JSON.parse(l) as { args: string[] }).args[0]!).filter((v) => v !== "version");
      } catch {
        return [];
      }
    };
    const lock = (file: string, body: unknown) => {
      mkdirSync(path.join(cwd, ".codegraph"), { recursive: true });
      writeFileSync(path.join(cwd, ".codegraph", file), typeof body === "string" ? body : `${JSON.stringify(body)}\n`);
    };
    return { cwd, driver, clock, timeouts, verbs, lock };
  }

  it("X2: index against a live short-lived writer.pid → waits the full bound, returns busy(pid), one busy-timeout, zero spawns", async () => {
    const { cwd, driver, clock, timeouts, verbs, lock } = setup();
    lock("writer.pid", { pid: process.pid, mode: "rebuild", startedAt: 1 });
    const r = await driver.index(cwd);
    expect(r).toMatchObject({ kind: "error", code: "busy", pid: process.pid, holder: "short-lived" });
    expect(clock.t).toBe(30_000);
    expect(timeouts).toHaveLength(1);
    expect(timeouts[0]).toMatchObject({ cwd, pid: process.pid, waitedMs: 30_000 });
    expect(verbs()).toEqual([]);
  });

  it("init against a live long-lived (daemon) writer → busy at once, no wait, no spawn", async () => {
    const { cwd, driver, clock, timeouts, verbs, lock } = setup();
    lock("writer.pid", { pid: process.pid, mode: "daemon", startedAt: 1 });
    const r = await driver.init(cwd);
    expect(r).toMatchObject({ kind: "error", code: "busy", pid: process.pid, holder: "long-lived" });
    expect(clock.sleeps).toEqual([]);
    expect(timeouts).toEqual([]);
    expect(verbs()).toEqual([]);
  });

  it("the CODEGRAPH_LOCK_WAIT_MS bound is honoured through DriverOptions.lockWait.boundMs", async () => {
    const root = tmp();
    const bin = makeFake(path.join(root, "b"), { status: statusJson(), failWhileLockFile: true });
    const cwd = tmp("cg-cwd-");
    mkdirSync(path.join(cwd, ".codegraph"));
    writeFileSync(path.join(cwd, ".codegraph", "codegraph.lock"), String(process.pid));
    const clock = fakeClock();
    const driver = createDriver({ resolve: { env: { PATH: "" }, override: bin, npmPrefix: async () => undefined }, lockWait: { clock, boundMs: 2_000 } });
    expect(await driver.index(cwd)).toMatchObject({ code: "busy" });
    expect(clock.t).toBe(2_000);
  });

  it("foreground sync makes ONE attempt on a live lock and never waits (lock-held, no sleep)", async () => {
    const { cwd, driver, clock, timeouts, verbs, lock } = setup();
    lock("codegraph.lock", String(process.pid));
    const r = await driver.sync(cwd);
    expect(r).toMatchObject({ kind: "error", code: "lock-held" });
    expect(clock.sleeps).toEqual([]);
    expect(timeouts).toEqual([]);
    expect(verbs()).toEqual(["sync"]);
  });

  it("waiting happens outside the per-cwd lane: a foreground sync is not queued behind a background wait", async () => {
    const { cwd, driver, clock, lock } = setup();
    lock("writer.pid", { pid: process.pid, mode: "rebuild", startedAt: 1 });
    // A sleep that only returns when released: the wait is parked while we probe the lane.
    let release!: () => void;
    const gate = new Promise<void>((r) => {
      release = r;
    });
    clock.sleep = async (ms: number) => {
      clock.sleeps.push(ms);
      clock.t += ms;
      await gate;
    };
    const waiting = driver.index(cwd);
    await new Promise((r) => setTimeout(r, 50));
    expect(driver.writerBusy(cwd)).toBe(false); // the wait holds no lane slot
    release();
    await waiting;
  });
});
