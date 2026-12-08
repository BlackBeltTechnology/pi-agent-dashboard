/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Per-turn budget of the `status --all` poll path (#P1, #P2): with 107 unchanged changes, no instrumented turn
 * (`dirPollPre/Gate/Cli/Post`) self-records above the floor over 3 ticks. Renamed from
 * `directory-service-status-all-budget.test.ts` (which the blocking lane collected); the per-change `statSync`
 * count of #P2 stays blocking in `directory-service-status-all-stat.test.ts`.
 * See change: use-openspec-status-all; migrate-budget-assertions.
 */
import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DirectoryService } from "../directory-service.js";
import { backdate, createFixtureCli, mkTmpCwd, seedChanges } from "./helpers/status-all-fixture.js";
import { runStatusAllTicks } from "./helpers/status-all-poll-rig.js";

const h = vi.hoisted(() => ({ cli: null as null | { run: (cwd: string) => Promise<unknown> } }));

vi.mock("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js")>();
  return {
    ...actual,
    runOpenSpecStatusAll: vi.fn((cwd: string) => h.cli!.run(cwd)),
    runOpenSpecList: vi.fn(async () => null),
    runOpenSpecStatus: vi.fn(async () => null),
  };
});
vi.mock("../pi/pi-resource-scanner.js", () => ({
  scanPiResources: vi.fn(async () => ({ local: { extensions: [], skills: [], prompts: [] }, global: { extensions: [], skills: [], prompts: [] }, packages: [] })),
}));
vi.mock("../session/session-discovery.js", () => ({ discoverSessionsForCwd: vi.fn(() => []) }));
// Records (and calls through) every synchronous stat so P2 can assert none is per-change.
vi.mock("node:fs", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs")>();
  return { ...actual, statSync: vi.fn((...args: Parameters<typeof actual.statSync>) => actual.statSync(...args)) };
});

describe("status --all per-turn budget", () => {
  let cwd: string;
  let service: DirectoryService;

  beforeEach(() => {
    vi.clearAllMocks();
    cwd = mkTmpCwd("ds-budget");
    seedChanges(cwd, 107);
    backdate(path.join(cwd, "openspec"));
    h.cli = createFixtureCli();
  });
  afterEach(() => {
    service?.stopPolling();
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  async function run(useWorker: boolean) {
    const r = await runStatusAllTicks(cwd, useWorker);
    service = r.service;
    return r.slowTurns;
  }

  it("#P1 worker mode: no instrumented poll turn above the floor over 3 no-op ticks", async () => {
    expect(await run(true)).toEqual([]);
  });

  it("#P2 in-process mode: no turn above the floor", async () => {
    expect(await run(false)).toEqual([]);
  });
});
