/**
 * Per-turn event-loop attribution on the OpenSpec poll path.
 *
 * The tick's synchronous work is spread across many event-loop turns:
 *   - `tickOpen`     — the `setInterval` fire (tickFolderHeads + reconcile +
 *                      computeKnownDirectories), before the `await Promise.all`.
 *   - `dirPollPre`   — a dir's `setTimeout` fire prefix, INCLUDING `pollOne`'s
 *                      synchronous run before the worker `await`.
 *   - `dirPollPost`  — the continuation after the worker resolves (broadcast).
 *
 * Each turn self-records `{at, ms, turn}` when its OWN synchronous run reaches
 * the floor, and warns (independently of the wall `durationMs` alarm) at the
 * per-turn threshold. Attribution is per single synchronous turn — NEVER summed
 * across the worker await.
 *
 * See change: attribute-openspec-poll-eventloop-stalls.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDirectoryService, type DirectoryService, phaseOffsetMs } from "../directory-service.js";
import { createEventLoopSpikeMetrics } from "../metrics/eventloop-spike-metrics.js";
import { createMockPrefs, createMockSessions, createStubWatcher } from "./helpers/directory-service-eventloop-kit.js";

const runOpenSpecListMock = vi.fn();
const runOpenSpecStatusMock = vi.fn();
vi.mock("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js")>();
  return {
    ...actual,
    pollOpenSpecAsync: vi.fn(async () => ({ initialized: false, changes: [] })),
    // This suite exercises the fallback path (`list` + local derivation): the CLI
    // "rejects" `--all` so the poll continues on it. See change: use-openspec-status-all.
    runOpenSpecStatusAll: vi.fn(async () => ({ stdout: "", stderr: "error: unknown option '--all'", exitCode: 1 })),
    runOpenSpecList: (...args: any[]) => runOpenSpecListMock(...args),
    runOpenSpecStatus: (...args: any[]) => runOpenSpecStatusMock(...args),
  };
});
vi.mock("../pi/pi-resource-scanner.js", () => ({
  scanPiResources: vi.fn(async () => ({ local: { extensions: [], skills: [], prompts: [] }, global: { extensions: [], skills: [], prompts: [] }, packages: [] })),
}));
vi.mock("@blackbelt-technology/pi-dashboard-shared/state-replay.js", () => ({
  replayEntriesAsEvents: vi.fn(() => []),
}));
vi.mock("../session/session-discovery.js", () => ({
  discoverSessionsForCwd: vi.fn(() => []),
}));

/** Busy-wait to block the event loop synchronously for ~ms milliseconds. */
function blockFor(ms: number): void {
  const end = Date.now() + ms;
  while (Date.now() < end) { /* spin */ }
}

function mkChangesDir(cwd: string): void {
  fs.mkdirSync(path.join(cwd, "openspec", "changes", "demo"), { recursive: true });
  fs.writeFileSync(path.join(cwd, "openspec", "changes", "demo", "tasks.md"), "## Tasks\n- [ ] one\n");
}

describe("DirectoryService — per-turn event-loop attribution", () => {
  let service: DirectoryService;
  let tmpCwd: string;

  beforeEach(() => {
    runOpenSpecListMock.mockReset();
    runOpenSpecStatusMock.mockReset();
    tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), "ds-elturns-"));
  });
  afterEach(() => {
    service?.stopPolling();
    fs.rmSync(tmpCwd, { recursive: true, force: true });
  });

  it("1.4/1.5 self-records + warns a heavy tickOpen turn; the wall alarm stays silent", async () => {
    const spikes = createEventLoopSpikeMetrics(20);
    const warns: string[] = [];
    const warnSpy = vi.spyOn(console, "warn").mockImplementation((m?: unknown) => { warns.push(String(m)); });
    // Block once, inside `reconcileWatchers` (attach) — i.e. the tickOpen turn.
    let blocked = false;
    const watcher = { ...createStubWatcher(), attach: (cwd: string) => { if (!blocked) { blocked = true; blockFor(120); } return true; } };
    service = createDirectoryService(
      createMockPrefs([tmpCwd]),
      createMockSessions(),
      { pollIntervalSeconds: 0.05, jitterSeconds: 0, useWorker: false },
      { changeWatcher: watcher as any, eventLoopSpikes: spikes, eventLoopSpikeFloorMs: 50, perTurnWarnMs: 100 },
    );
    service.startPolling(() => { /* no broadcast work */ });
    await new Promise((r) => setTimeout(r, 90));
    service.stopPolling();

    const snap = spikes.snapshot();
    expect(snap.some((s) => s.turn === "tickOpen" && s.ms >= 50)).toBe(true);
    // Per-turn alarm fires and NAMES the turn.
    expect(warns.some((w) => /slow turn: tickOpen/.test(w))).toBe(true);
    // Wall alarm (5000ms) is orthogonal and stays silent for a 120ms turn.
    expect(warns.some((w) => /slow tick:/.test(w))).toBe(false);
    warnSpy.mockRestore();
  });

  it("1.4 self-records a heavy dirPollPost turn (the broadcast)", async () => {
    mkChangesDir(tmpCwd);
    runOpenSpecListMock.mockResolvedValue({ changes: [{ name: "demo", status: "active", completedTasks: 0, totalTasks: 1 }] });
    const spikes = createEventLoopSpikeMetrics(20);
    let blocked = false;
    service = createDirectoryService(
      createMockPrefs([tmpCwd]),
      createMockSessions(),
      { pollIntervalSeconds: 0.05, jitterSeconds: 0, useWorker: false },
      { changeWatcher: createStubWatcher() as any, eventLoopSpikes: spikes, eventLoopSpikeFloorMs: 50, perTurnWarnMs: 1000 },
    );
    // Block only on the authoritative (initialized) broadcast → dirPollPost.
    service.startPolling((_cwd, data) => { if (data.initialized && !blocked) { blocked = true; blockFor(120); } });
    await new Promise((r) => setTimeout(r, 150));
    service.stopPolling();

    const snap = spikes.snapshot();
    expect(snap.some((s) => s.turn === "dirPollPost" && s.ms >= 50)).toBe(true);
  });

  it("1.4 times pre/post as SEPARATE turns split by the worker await, never summed", async () => {
    mkChangesDir(tmpCwd);
    runOpenSpecListMock.mockResolvedValue({ changes: [{ name: "demo", status: "active", completedTasks: 0, totalTasks: 1 }] });
    const spikes = createEventLoopSpikeMetrics(20);
    let preBlocked = false;
    let postBlocked = false;
    service = createDirectoryService(
      createMockPrefs([tmpCwd]),
      createMockSessions(),
      { pollIntervalSeconds: 0.05, jitterSeconds: 0, useWorker: false },
      { changeWatcher: createStubWatcher() as any, eventLoopSpikes: spikes, eventLoopSpikeFloorMs: 50, perTurnWarnMs: 10000 },
    );
    service.startPolling((_cwd, data) => {
      // pending emit runs synchronously inside dirPollPre; the initialized
      // broadcast runs in dirPollPost — block each side once.
      if (data.pending && !preBlocked) { preBlocked = true; blockFor(80); }
      else if (data.initialized && !postBlocked) { postBlocked = true; blockFor(80); }
    });
    // The first poll of a cwd probes `status --all` (real async fs I/O) before
    // continuing on the fallback, so give both blocked turns time to occur.
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !(preBlocked && postBlocked)) await new Promise((r) => setTimeout(r, 20));
    service.stopPolling();

    const snap = spikes.snapshot();
    expect(snap.some((s) => s.turn === "dirPollPre")).toBe(true);
    expect(snap.some((s) => s.turn === "dirPollPost")).toBe(true);
    // Pre and post are recorded as SEPARATE entries (a summed span across the await would be one entry), and
    // every recorded turn carries one of the instrumented turn names. (No wall-time bound.)
    const blocked = snap.filter((s) => (s.turn === "dirPollPre" || s.turn === "dirPollPost") && s.ms >= 50);
    expect(new Set(blocked.map((s) => s.turn))).toEqual(new Set(["dirPollPre", "dirPollPost"]));
    expect(blocked.length).toBeGreaterThanOrEqual(2);
    const known = new Set(["tickOpen", "dirPollPre", "dirPollGate", "dirPollCli", "dirPollPost"]);
    expect(snap.every((s) => s.turn === null || known.has(s.turn))).toBe(true);
  });

  it("the slow-tick wall alarm excludes the deliberate jitter stagger (no false 'slow tick')", async () => {
    // A cwd whose phase offset under 60s jitter is > 30s: the tick's wall span
    // is dominated by the intentional setTimeout stagger, not by poll work.
    let cwd = "";
    for (let i = 0; i < 1000 && !cwd; i++) {
      const c = path.join(tmpCwd, `d${i}`);
      if (phaseOffsetMs(c, 60) > 30_000) cwd = c;
    }
    fs.mkdirSync(cwd, { recursive: true });
    const warns: string[] = [];
    const warnSpy = vi.spyOn(console, "warn").mockImplementation((m?: unknown) => { warns.push(String(m)); });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
    try {
      service = createDirectoryService(
        createMockPrefs([cwd]),
        createMockSessions(),
        { pollIntervalSeconds: 600, jitterSeconds: 60, useWorker: false },
        { changeWatcher: createStubWatcher() as any, perTurnWarnMs: 100_000 },
      );
      service.startPolling(() => { /* no work */ });
      await vi.advanceTimersByTimeAsync(600_000 + 60_000);
      for (let i = 0; i < 50; i++) await new Promise((r) => setImmediate(r));
      service.stopPolling();
    } finally {
      vi.useRealTimers();
      warnSpy.mockRestore();
    }
    expect(warns.some((w) => /slow tick:/.test(w))).toBe(false);
  });
});

// See change: reduce-server-main-thread-work (CPU vs wall in the slow-turn warning).
describe("DirectoryService — slow-turn warning separates computing from waiting", () => {
  let service: DirectoryService;
  let tmpCwd: string;

  beforeEach(() => {
    tmpCwd = fs.mkdtempSync(path.join(os.tmpdir(), "ds-cputurns-"));
  });
  afterEach(() => {
    service?.stopPolling();
    vi.restoreAllMocks();
    fs.rmSync(tmpCwd, { recursive: true, force: true });
  });

  async function tickOpenWarnings(attach: () => void, perTurnWarnMs: number): Promise<string[]> {
    const warns: string[] = [];
    vi.spyOn(console, "warn").mockImplementation((m?: unknown) => { warns.push(String(m)); });
    let done = false;
    const watcher = { ...createStubWatcher(), attach: () => { if (!done) { done = true; attach(); } return true; } };
    service = createDirectoryService(
      createMockPrefs([tmpCwd]),
      createMockSessions(),
      { pollIntervalSeconds: 0.05, jitterSeconds: 0, useWorker: false },
      { changeWatcher: watcher as any, perTurnWarnMs },
    );
    service.startPolling(() => {});
    await new Promise((r) => setTimeout(r, 90));
    service.stopPolling();
    expect(done).toBe(true);
    return warns.filter((w) => w.includes("slow turn: tickOpen"));
  }

  const parse = (warning: string) => {
    const m = /tickOpen (\d+)ms cpu=(\d+)ms .*reconcileWatchers=(\d+)ms/.exec(warning);
    expect(m, warning).not.toBeNull();
    return { wall: Number(m![1]), cpu: Number(m![2]), step: Number(m![3]) };
  };

  it("reports CPU close to wall time and the step for a computing turn", async () => {
    const [warning] = await tickOpenWarnings(() => blockFor(200), 100);
    const { wall, cpu, step } = parse(warning!);
    expect(cpu).toBeGreaterThan(wall / 2);
    expect(step).toBeGreaterThanOrEqual(190);
  });

  it("reports CPU far below wall time for a waiting turn", async () => {
    const sleepSync = () => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 200); };
    const [warning] = await tickOpenWarnings(sleepSync, 100);
    const { wall, cpu } = parse(warning!);
    expect(wall).toBeGreaterThanOrEqual(190);
    expect(cpu).toBeLessThan(wall / 4);
  });

  it("logs nothing for a fast turn", async () => {
    expect(await tickOpenWarnings(() => {}, 5000)).toEqual([]);
  });
});
