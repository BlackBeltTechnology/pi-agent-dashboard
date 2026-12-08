/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * 4.2 — a no-op tick makes no per-turn self-record above the 1000 ms floor and no `slow turn:` warn. Moved from
 * `directory-service-eventloop-turns.test.ts` (the floor/threshold logic is covered by the blocking 1.4/1.5 cases).
 * See change: migrate-budget-assertions.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDirectoryService, type DirectoryService } from "../directory-service.js";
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


describe("DirectoryService — per-turn event-loop attribution (latency)", () => {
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

  it("4.2 a no-op tick produces no per-turn self-record above the floor and no per-turn warn", async () => {
    // Pinned dir with no openspec changes/ → every turn is trivially fast.
    const spikes = createEventLoopSpikeMetrics(20);
    const warns: string[] = [];
    const warnSpy = vi.spyOn(console, "warn").mockImplementation((m?: unknown) => { warns.push(String(m)); });
    service = createDirectoryService(
      createMockPrefs([tmpCwd]),
      createMockSessions(),
      { pollIntervalSeconds: 0.05, jitterSeconds: 0, useWorker: false },
      // Thresholds sit far above any plausible work in this tick. `recordTurn`
      // measures wall-clock across the synchronous span, so a descheduled
      // worker thread on a saturated box inflates `ms` with pure scheduler
      // jitter rather than poll-path work. A 100ms floor flaked under
      // full-suite parallelism; 1000ms exceeds plausible preemption.
      { changeWatcher: createStubWatcher() as any, eventLoopSpikes: spikes, eventLoopSpikeFloorMs: 1000, perTurnWarnMs: 2500 },
    );
    service.startPolling(() => { /* no work */ });
    await new Promise((r) => setTimeout(r, 130)); // a couple of ticks
    service.stopPolling();

    expect(spikes.snapshot()).toHaveLength(0);
    expect(warns.some((w) => /slow turn:/.test(w))).toBe(false);
    warnSpy.mockRestore();
  });
});
