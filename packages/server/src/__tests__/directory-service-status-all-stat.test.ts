/**
 * #P2 (blocking half) of the `status --all` poll path: with 107 unchanged changes the in-process mode issues no
 * per-change synchronous `statSync` over 3 no-op ticks. The per-turn wall-time budget (no instrumented poll turn
 * above the floor, #P1/#P2) lives in `directory-service-status-all.budget.test.ts`.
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

describe("status --all in-process poll: no per-change synchronous stat", () => {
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

  it("#P2 in-process mode: no per-change synchronous stat", async () => {
    service = (await runStatusAllTicks(cwd, false)).service;
    const perChange = vi
      .mocked(fs.statSync)
      .mock.calls.map((c) => String(c[0]))
      .filter((p) => p.includes(`${path.sep}changes${path.sep}c`));
    expect(perChange).toEqual([]);
  });
});
