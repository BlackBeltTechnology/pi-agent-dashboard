/**
 * Rig for the `status --all` poll-path tests (`directory-service-status-all-stat.test.ts` + `directory-service-status-all.budget.test.ts`):
 * stub prefs / session stores and a runner that does one cold poll then three no-op ticks. The `vi.mock` blocks
 * (`openspec-poller`, `node:fs` `statSync` recorder, …) are per-file and stay in each test file.
 * See change: use-openspec-status-all; migrate-budget-assertions.
 */
import * as fs from "node:fs";
import { DEFAULT_OPENSPEC_POLL } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import { vi } from "vitest";
import { createDirectoryService } from "../../directory-service.js";
import { createEventLoopSpikeMetrics } from "../../metrics/eventloop-spike-metrics.js";
import type { PreferencesStore } from "../../persistence/preferences-store.js";
import type { SessionManager } from "../../session/memory-session-manager.js";

export const prefs = () =>
  ({ getPinnedDirectories: () => [], getOpenSpecUpdateSignature: vi.fn(() => undefined), getWorkspaces: vi.fn(() => []), flush: vi.fn(), dispose: vi.fn() }) as unknown as PreferencesStore;
export const sessions = () =>
  ({ register: vi.fn(), unregister: vi.fn(), update: vi.fn(), get: () => undefined, listActive: () => [], listAll: () => [] }) as unknown as SessionManager;

export const POLL_TURNS = ["dirPollPre", "dirPollGate", "dirPollCli", "dirPollPost"];
export const DEFAULT_FLOOR = 100;

/** Cold poll (builds the cache), reset the `statSync` recorder, then 3 no-op ticks. `fs` must be the mocked module. */
export async function runStatusAllTicks(cwd: string, useWorker: boolean) {
  const spikes = createEventLoopSpikeMetrics(50);
  const service = createDirectoryService(
    prefs(),
    sessions(),
    { ...DEFAULT_OPENSPEC_POLL, useWorker },
    { eventLoopSpikes: spikes, eventLoopSpikeFloorMs: DEFAULT_FLOOR, openspecVersionResolver: async () => "1.14.3" },
  );
  await service.pollDirectoryGated(cwd);
  vi.mocked(fs.statSync).mockClear();
  for (let i = 0; i < 3; i++) await service.pollDirectoryGated(cwd);
  return { service, slowTurns: spikes.snapshot().filter((s) => s.turn !== null && POLL_TURNS.includes(s.turn)) };
}
