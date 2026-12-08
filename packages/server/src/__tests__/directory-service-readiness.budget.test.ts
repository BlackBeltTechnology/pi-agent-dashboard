/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P4 — the memoized 50-cwd stat pass: a second tick adds < 50 ms. Moved from the P4 case of
 * `directory-service-readiness.test.ts`; the memoization outcomes (resolver called once per cwd) stay blocking.
 * `vi.mock` blocks are per-file (hoisted), so they are copied; fixtures live in
 * `helpers/directory-service-readiness-kit.ts`.
 * See change: migrate-budget-assertions.
 */
import fs from "node:fs";
import path from "node:path";
import { DEFAULT_OPENSPEC_POLL } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { DashboardSession } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDirectoryService, type DirectoryService } from "../directory-service.js";
import { makePrefs, makeSessionMgr, mkProject, mkTmpRoot } from "./helpers/directory-service-readiness-kit.js";

// ── git-operations mock: resolveConfigRoot is faked (configurable per test);
// everything else stays real (folder-head-poll needs readHeadDisplayAsync).
let fakeConfigRoot: (cwd: string) => string | null = (cwd) => cwd;
let configRootCalls = 0;
vi.mock("../git-worktree/git-operations.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../git-worktree/git-operations.js")>();
  return {
    ...actual,
    resolveConfigRoot: (cwd: string) => {
      configRootCalls += 1;
      return fakeConfigRoot(cwd);
    },
  };
});

// Mock CLI entry points so polls are deterministic and spawn-free.
vi.mock("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js", async (importOriginal) => {
  const actual = await importOriginal<
    typeof import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js")
  >();
  return {
    ...actual,
    pollOpenSpecAsync: vi.fn(async () => ({ initialized: true, changes: [] })),
    // This suite exercises the fallback path (`list` + local derivation): the CLI
    // "rejects" `--all` so the poll continues on it. See change: use-openspec-status-all.
    runOpenSpecStatusAll: vi.fn(async () => ({ stdout: "", stderr: "error: unknown option '--all'", exitCode: 1 })),
    runOpenSpecList: vi.fn(async () => ({ changes: [] })),
    runOpenSpecStatus: vi.fn(async () => null),
  };
});

vi.mock("../pi/pi-resource-scanner.js", () => ({
  scanPiResources: vi.fn(async () => ({
    local: { extensions: [], skills: [], prompts: [] },
    global: { extensions: [], skills: [], prompts: [] },
    packages: [],
  })),
}));
vi.mock("@blackbelt-technology/pi-dashboard-shared/state-replay.js", () => ({
  replayEntriesAsEvents: vi.fn(() => []),
}));
vi.mock("../session/session-discovery.js", () => ({
  discoverSessionsForCwd: vi.fn(() => []),
}));
vi.mock("../session/session-file-reader.js", () => ({
  loadSessionEntries: vi.fn(() => []),
}));
vi.mock("@earendil-works/pi-coding-agent", () => ({
  SessionManager: {
    list: vi.fn(async () => []),
    open: vi.fn(() => ({ getBranch: vi.fn(() => []) })),
  },
}));

describe("DirectoryService — readiness fold wiring — P4 latency", () => {
  let service: DirectoryService;
  let tmpRoot: string;

  beforeEach(() => {
    vi.clearAllMocks();
    configRootCalls = 0;
    fakeConfigRoot = (cwd) => cwd;
    tmpRoot = mkTmpRoot();
  });
  afterEach(() => {
    service?.stopPolling();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("P4: 50-cwd stat pass is memoized per cwd — resolver called once per cwd across two ticks, fast", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const sessions = Array.from({ length: 50 }, (_, i) => {
      const cwd = path.join(tmpRoot, `repo-${i}`);
      mkProject(cwd);
      return { id: `s${i}`, cwd, status: "idle" } as unknown as DashboardSession;
    });
    service = createDirectoryService(
      makePrefs(),
      makeSessionMgr(sessions),
      // In-process derivation: isolates the stat-pass marginal cost from
      // worker-pool round-trips, which are not part of the P4 budget.
      { ...DEFAULT_OPENSPEC_POLL, useWorker: false },
      { currentGlobalSignature: async () => "sig" },
    );
    await Promise.all(sessions.map((s) => service.pollDirectoryGated(s.cwd)));
    const firstPassCalls = configRootCalls;
    const t0 = performance.now();
    await Promise.all(sessions.map((s) => service.pollDirectoryGated(s.cwd)));
    const elapsed = performance.now() - t0;
    expect(firstPassCalls).toBe(50); // memoized: once per cwd, not once per tick
    expect(configRootCalls).toBe(50); // second tick adds zero resolver calls
    expect(elapsed).toBeLessThan(50); // P4 threshold: added wall time < 50ms
  });
});
