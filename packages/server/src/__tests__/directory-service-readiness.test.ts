/**
 * Tests for server-derived OpenSpec readiness (add-openspec-init-affordances).
 *
 * Covers:
 *   - `deriveOpenSpecReadiness` precedence decision table (E1–E13, E16, E19)
 *   - config-root resolution for `hasOpenSpecSkills` incl. worktree
 *     inheritance + unresolvable fallback (E14, E15, X11)
 *   - per-tick signature provider memoization + invalidation (P1, P2, X10)
 *   - memoized per-cwd stat-pass cost (P4)
 *   - `reconfigurePolling` readiness diffing (E24, E25, E26)
 *
 * See change: add-openspec-init-affordances.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_OPENSPEC_POLL } from "@blackbelt-technology/pi-dashboard-shared/config.js";
import type { DashboardSession, OpenSpecData } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createDirectoryService, type DirectoryService } from "../directory-service.js";
import { deriveOpenSpecReadiness, type ReadinessInputs } from "../openspec/readiness.js";
import { type CliCall, CURRENT_PATCH } from "../openspec/workflow-schema.js";
import { getWelcomeDir } from "../welcome/welcome-seed.js";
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

// ── statMtimeOr probe hook: the poll helpers import `fs` as a namespace, which
// `vi.spyOn(fs, …)` cannot intercept. Tests arm `statProbe` to record every
// stat and to simulate EACCES (statMtimeOr swallows it → `undefined`).
let statProbe: { calls: string[]; failOn: (p: string) => boolean } | null = null;
vi.mock("../openspec/openspec-poll-fs-helpers.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../openspec/openspec-poll-fs-helpers.js")>();
  return {
    ...actual,
    statMtimeOr: (p: string) => {
      if (statProbe) {
        statProbe.calls.push(p);
        if (statProbe.failOn(p)) return undefined;
      }
      return actual.statMtimeOr(p);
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

/** Minimal OpenSpecData builder for the pure derivation tests. */
function data(over: Partial<OpenSpecData>): OpenSpecData {
  return { initialized: false, changes: [], ...over };
}

function inputs(over: Partial<ReadinessInputs>): ReadinessInputs {
  return {
    enabled: true,
    optedOut: false,
    pending: false,
    hasOpenspecDir: true,
    initialized: true,
    ...over,
  };
}

// ══════════════════════════════════════════════════════════════════
// Pure derivation — the precedence decision table
// ══════════════════════════════════════════════════════════════════

describe("deriveOpenSpecReadiness — precedence (add-openspec-init-affordances)", () => {
  it("E1: enabled:false dominates initialized:true → GLOBAL_OFF", () => {
    const r = deriveOpenSpecReadiness(inputs({ enabled: false }), data({ initialized: true }));
    expect(r).toEqual({ state: "GLOBAL_OFF" });
  });

  it("E2: opted-out + initialized:true → OPTED_OUT", () => {
    const r = deriveOpenSpecReadiness(inputs({ optedOut: true }), data({ initialized: true }));
    expect(r).toEqual({ state: "OPTED_OUT" });
  });

  it("E3: opted-out with no openspec/ → OPTED_OUT, not ABSENT", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ optedOut: true, hasOpenspecDir: false, initialized: false }),
      data({ hasOpenspecDir: false, initialized: false }),
    );
    expect(r).toEqual({ state: "OPTED_OUT" });
  });

  it("E4: opted-out + broken → OPTED_OUT (no repair affordance derives from state)", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ optedOut: true, initialized: false }),
      data({ initialized: false }),
      { breakReason: "missing-changes-dir" },
    );
    expect(r).toEqual({ state: "OPTED_OUT" });
  });

  it("E5: pending:true → PENDING", () => {
    const r = deriveOpenSpecReadiness(inputs({ pending: true }), data({ pending: true, hasOpenspecDir: true }));
    expect(r).toEqual({ state: "PENDING" });
  });

  it("E6: no openspec/, enabled, not opted out → ABSENT", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenspecDir: false, initialized: false }),
      data({ hasOpenspecDir: false, initialized: false }),
    );
    expect(r).toEqual({ state: "ABSENT" });
  });

  it("E7: hasOpenspecDir + !initialized + !pending → BROKEN", () => {
    const r = deriveOpenSpecReadiness(inputs({ initialized: false }), data({ initialized: false }));
    expect(r.state).toBe("BROKEN");
  });

  it("E8: openspec/ without changes/ → BROKEN reason missing-changes-dir", () => {
    const r = deriveOpenSpecReadiness(inputs({ initialized: false }), data({ initialized: false }), {
      breakReason: "missing-changes-dir",
    });
    expect(r).toEqual({ state: "BROKEN", reason: "missing-changes-dir" });
  });

  it("E9: openspec list non-array → BROKEN reason cli-failed", () => {
    const r = deriveOpenSpecReadiness(inputs({ initialized: false }), data({ initialized: false }), {
      breakReason: "cli-failed",
    });
    expect(r).toEqual({ state: "BROKEN", reason: "cli-failed" });
  });

  it("E10: skills absent + signature differs → STALE reason missing-skills wins", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenSpecSkills: false, recordedSignature: "old", currentSignature: "new" }),
      data({ initialized: true }),
    );
    expect(r).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  it("E11: no recorded signature → READY, not STALE", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenSpecSkills: true, recordedSignature: undefined, currentSignature: "new" }),
      data({ initialized: true }),
    );
    expect(r).toEqual({ state: "READY" });
  });

  it("E12: recorded ≠ current → STALE reason profile-stale", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenSpecSkills: true, recordedSignature: "old", currentSignature: "new" }),
      data({ initialized: true }),
    );
    expect(r).toEqual({ state: "STALE", reason: "profile-stale" });
  });

  it("E13: zero-proposal project, skills present, sig matches → READY", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenSpecSkills: true, recordedSignature: "sig", currentSignature: "sig" }),
      data({ initialized: true, changes: [] }),
    );
    expect(r).toEqual({ state: "READY" });
  });

  it("E16: non-worktree missing skills → STALE reason missing-skills", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenSpecSkills: false }),
      data({ initialized: true }),
    );
    expect(r).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  it("X10: current signature unavailable (provider failed) → no signature-based STALE", () => {
    const r = deriveOpenSpecReadiness(
      inputs({ hasOpenSpecSkills: true, recordedSignature: "old", currentSignature: undefined }),
      data({ initialized: true }),
    );
    expect(r).toEqual({ state: "READY" });
  });

  it("E19: offerInitialization does not alter BROKEN derivation (suppresses only ABSENT)", () => {
    // offerInitialization lives in cfg, not in the derivation inputs: a broken
    // project stays BROKEN under a fleet-off config by construction. The
    // render half (folder section still offers Repair) is covered client-side.
    const r = deriveOpenSpecReadiness(inputs({ initialized: false }), data({ initialized: false }), {
      breakReason: "missing-changes-dir",
    });
    expect(r.state).toBe("BROKEN");
  });

  it("hasOpenSpecSkills unknown (undefined) never marks STALE", () => {
    const r = deriveOpenSpecReadiness(inputs({ hasOpenSpecSkills: undefined }), data({ initialized: true }));
    expect(r).toEqual({ state: "READY" });
  });
});

// ══════════════════════════════════════════════════════════════════
// Through-the-service wiring
// ══════════════════════════════════════════════════════════════════

describe("DirectoryService — readiness fold wiring (add-openspec-init-affordances)", () => {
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

  it("attaches readiness GLOBAL_OFF on the disabled cleared payload", async () => {
    service = createDirectoryService(makePrefs(), makeSessionMgr(), { ...DEFAULT_OPENSPEC_POLL, enabled: false });
    const cleared = await service.refreshOpenSpec("/repo");
    expect(cleared.readiness).toEqual({ state: "GLOBAL_OFF" });
  });

  it("attaches readiness + hasOpenSpecSkills to a polled payload (STALE path)", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo); // no skills dir → STALE missing-skills
    service = createDirectoryService(
      makePrefs({ recordedSignature: "sig" }),
      makeSessionMgr(),
      {},
      { currentGlobalSignature: vi.fn(async () => "sig") },
    );
    const out = await service.refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(false);
    expect(out.readiness?.state).toBe("STALE");
    expect(out.readiness?.reason).toBe("missing-skills");
  });

  it("READY parity: initialized + skills + matching signature through the service", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    service = createDirectoryService(
      makePrefs({ recordedSignature: "sig" }),
      makeSessionMgr(),
      {},
      { currentGlobalSignature: vi.fn(async () => "sig") },
    );
    const out = await service.refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(true);
    expect(out.readiness).toEqual({ state: "READY" });
  });

  it("E14: worktree cwd inherits the main checkout's skills answer via config root", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const mainRoot = path.join(tmpRoot, "main");
    const worktree = path.join(tmpRoot, "wt");
    mkProject(worktree); // polled cwd: openspec project, no own skills
    fs.mkdirSync(path.join(mainRoot, ".pi", "skills", "openspec-explore"), { recursive: true });
    fakeConfigRoot = (cwd) => (cwd === worktree ? mainRoot : cwd);

    service = createDirectoryService(
      makePrefs({ recordedSignature: "sig" }),
      makeSessionMgr(),
      {},
      { currentGlobalSignature: vi.fn(async () => "sig") },
    );
    const out = await service.refreshOpenSpec(worktree);
    expect(out.hasOpenSpecSkills).toBe(true);
    expect(out.readiness).toEqual({ state: "READY" });
  });

  it("apply-checkout-root E20: a null config root is NOT coerced to cwd — the probe is skipped", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    fakeConfigRoot = () => null;
    service = createDirectoryService(
      makePrefs(),
      makeSessionMgr(),
      {},
      { currentGlobalSignature: vi.fn(async () => "sig") },
    );
    const out = await service.refreshOpenSpec(repo);
    // Skills sit AT cwd, but a null config root must never probe under cwd
    // (D5): the coercion would adopt whatever `.pi/` tree lives there.
    expect(out.hasOpenSpecSkills).toBe(false);
  });

  it("a null config root is re-probed after its TTL — a cwd that later gains a root recovers without restart", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    let now = 1_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      fakeConfigRoot = () => null; // e.g. probed before `.pi/settings.json` / `git init` existed
      service = createDirectoryService(makePrefs(), makeSessionMgr(), {}, { currentGlobalSignature: async () => "sig" });
      expect((await service.pollDirectoryGated(repo)).hasOpenSpecSkills).toBe(false);

      fakeConfigRoot = (cwd) => cwd; // root now resolvable
      // Within the TTL the null answer is still served (no per-tick git spawn).
      const callsBefore = configRootCalls;
      expect((await service.pollDirectoryGated(repo)).hasOpenSpecSkills).toBe(false);
      expect(configRootCalls).toBe(callsBefore);

      now += 61_000; // past the TTL → re-probe
      const out = await service.pollDirectoryGated(repo);
      expect(out.hasOpenSpecSkills).toBe(true);
      expect(out.readiness).toEqual({ state: "READY" });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("P1: 20 cwds polled in one tick → signature provider called exactly once", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const provider = vi.fn(async () => "sig");
    const sessions = Array.from({ length: 20 }, (_, i) => {
      const cwd = path.join(tmpRoot, `repo-${i}`);
      mkProject(cwd, { skills: true }); // skills present → cwd reaches the signature check
      return { id: `s${i}`, cwd, status: "idle" } as unknown as DashboardSession;
    });
    service = createDirectoryService(
      makePrefs({ recordedSignature: "sig" }), // recorded sigs → each poll needs the signature
      makeSessionMgr(sessions),
      {},
      { currentGlobalSignature: provider },
    );

    // Drive one tick's worth of polls (no generation bump between them).
    await Promise.all(sessions.map((s) => service.pollDirectoryGated(s.cwd)));
    expect(provider).toHaveBeenCalledTimes(1);
  });

  it("P2: after invalidation the next tick recomputes the signature once (not stale-served)", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    let current = "sig-a";
    const provider = vi.fn(async () => current);
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    service = createDirectoryService(
      makePrefs({ recordedSignature: "sig-a" }),
      makeSessionMgr(),
      {},
      { currentGlobalSignature: provider },
    );
    const a = await service.pollDirectoryGated(repo);
    expect(a.readiness).toEqual({ state: "READY" });

    // Profile save flips the global signature + invalidates the cache.
    current = "sig-b";
    service.invalidateOpenSpecSignatureCache();
    const b = await service.pollDirectoryGated(repo);
    expect(b.readiness).toEqual({ state: "STALE", reason: "profile-stale" });
    expect(provider).toHaveBeenCalledTimes(2);
  });

  it("P4: 50-cwd stat pass is memoized per cwd — resolver called once per cwd across two ticks", async () => {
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
    await Promise.all(sessions.map((s) => service.pollDirectoryGated(s.cwd)));
    expect(firstPassCalls).toBe(50); // memoized: once per cwd, not once per tick
    expect(configRootCalls).toBe(50); // second tick adds zero resolver calls
    // The P4 wall-time bound (second tick adds < 50 ms) lives in `directory-service-readiness.budget.test.ts`.
  });

  it("X10: signature provider failure → readiness still emitted, no cwd falsely STALE", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const provider = vi.fn(async () => {
      throw new Error("cli spawn failed");
    });
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    service = createDirectoryService(
      makePrefs({ recordedSignature: "old" }),
      makeSessionMgr(),
      {},
      { currentGlobalSignature: provider },
    );
    const out = await service.refreshOpenSpec(repo);
    expect(out.readiness?.state).not.toBe("STALE");
    expect(out.readiness).toBeDefined();
  });
});

// ══════════════════════════════════════════════════════════════════
// reconfigurePolling — readiness diffing
// ══════════════════════════════════════════════════════════════════

describe("DirectoryService — getOrPollOpenSpec (fix-connect-snapshot-frame-loss)", () => {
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

  /** One E21 combo: build the service, drive `getOrPollOpenSpec`, assert the gate branch + spawn count. */
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: exhaustive 16-combo gate matrix; each branch is one gate outcome.
  async function checkCombo(
    runOpenSpecList: { mockClear: () => void } & ReturnType<typeof vi.fn>,
    combo: { enabled: boolean; optedOut: boolean; tracked: boolean; hasRoot: boolean },
  ): Promise<void> {
    const { enabled, optedOut, tracked, hasRoot } = combo;
    const label = `enabled=${enabled} optedOut=${optedOut} tracked=${tracked} hasRoot=${hasRoot}`;
    const cwd = path.join(tmpRoot, `repo-${enabled}-${optedOut}-${tracked}-${hasRoot}`);
    // `changes/` too, so the polled branch actually reaches the CLI.
    if (hasRoot) mkProject(cwd);
    const svc = createDirectoryService(
      makePrefs(tracked ? { pinnedDirs: [cwd] } : {}),
      makeSessionMgr(),
      { ...DEFAULT_OPENSPEC_POLL, enabled, optOutDirectories: optedOut ? [cwd] : [] },
    );
    try {
      runOpenSpecList.mockClear();

      const out = svc.getOrPollOpenSpec(cwd);
      const expectPolled = enabled && !optedOut && tracked && hasRoot;
      if (!expectPolled) {
        expect(out.poll, label).toBeUndefined();
        const expected = !enabled
          ? { state: "GLOBAL_OFF" }
          : optedOut
            ? { state: "OPTED_OUT" }
            : { state: "ABSENT" };
        expect(out.hit?.readiness, label).toEqual(expected);
        // The untracked gate runs BEFORE any fs probe: an untracked cwd
        // reports hasOpenspecDir:false even when openspec/ exists (X8).
        // (The opted-out branch, like `pollDirectoryGated`, may stat.)
        if (!tracked && hasRoot && enabled && !optedOut) {
          expect(out.hit?.hasOpenspecDir, label).toBe(false);
        }
      } else {
        expect(out.hit?.readiness, label).toEqual({ state: "PENDING" });
        expect(out.poll, label).toBeDefined();
        await out.poll!;
      }
      expect(runOpenSpecList, label).toHaveBeenCalledTimes(expectPolled ? 1 : 0);
    } finally {
      // Every combination owns a worker pool; stop it before the next one,
      // else all but the last leak their polling service.
      svc.stopPolling();
    }
  }

  it("E21: enabled × optedOut × tracked × hasRoot — readiness per branch; spawn only for tracked+root+enabled+not-opted-out", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    for (const enabled of [true, false]) {
      for (const optedOut of [true, false]) {
        for (const tracked of [true, false]) {
          for (const hasRoot of [true, false]) {
            await checkCombo(runOpenSpecList as any, { enabled, optedOut, tracked, hasRoot });
          }
        }
      }
    }
  });

  it("the welcome tutorial dir is OPTED_OUT without any optOutDirectories entry and is never polled (add-welcome-tutorial)", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockClear();
    const welcome = getWelcomeDir();
    mkProject(welcome);
    try {
      service = createDirectoryService(makePrefs({ pinnedDirs: [welcome] }), makeSessionMgr(), {
        ...DEFAULT_OPENSPEC_POLL,
        optOutDirectories: [],
      });
      const out = service.getOrPollOpenSpec(welcome);
      expect(out.poll).toBeUndefined();
      expect(out.hit?.readiness).toEqual({ state: "OPTED_OUT" });
      expect(runOpenSpecList).not.toHaveBeenCalled();
    } finally {
      fs.rmSync(welcome, { recursive: true, force: true });
    }
  });

  it("E22: tracked cwd with openspec/ but no changes/ → PENDING placeholder (hasOpenspecDir:true), then BROKEN · missing-changes-dir", async () => {
    const repo = path.join(tmpRoot, "repo");
    fs.mkdirSync(path.join(repo, "openspec"), { recursive: true });
    service = createDirectoryService(makePrefs({ pinnedDirs: [repo] }), makeSessionMgr(), {});

    const out = service.getOrPollOpenSpec(repo);
    expect(out.hit).toMatchObject({ pending: true, hasOpenspecDir: true });
    expect(out.hit?.readiness).toEqual({ state: "PENDING" });
    expect(out.poll).toBeDefined();

    const final = await out.poll!;
    expect(final.readiness).toEqual({ state: "BROKEN", reason: "missing-changes-dir" });
    // The finalized payload is cached: a follow-up get is a cache hit.
    const again = service.getOrPollOpenSpec(repo);
    expect(again.poll).toBeUndefined();
    expect(again.hit?.readiness).toEqual({ state: "BROKEN", reason: "missing-changes-dir" });
  });

  it("X1 (service half): a rejected poll deletes the in-flight entry; a later get starts a fresh poll", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockRejectedValue(new Error("boom"));
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo);
    service = createDirectoryService(makePrefs({ pinnedDirs: [repo] }), makeSessionMgr(), {});

    const a = service.getOrPollOpenSpec(repo);
    await expect(a.poll).rejects.toThrow("boom");

    // In-flight entry removed on REJECTION: the next get starts a fresh poll
    // (never the poisoned one), and the cache stayed cold.
    const b = service.getOrPollOpenSpec(repo);
    expect(b.hit?.readiness).toEqual({ state: "PENDING" });
    expect(b.poll).toBeDefined();
    expect(b.poll).not.toBe(a.poll);
    await b.poll!.catch(() => { /* owns the second rejection */ });
  });

  it("X8 (service half): hostile cwds are ABSENT before any fs probe or spawn", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockClear();
    service = createDirectoryService(makePrefs(), makeSessionMgr(), {});

    for (const hostile of ["/etc", "../../", ""]) {
      const out = service.getOrPollOpenSpec(hostile);
      expect(out.poll).toBeUndefined();
      expect(out.hit?.readiness).toEqual({ state: "ABSENT" });
      expect(out.hit?.hasOpenspecDir).toBe(false);
    }
    expect(runOpenSpecList).not.toHaveBeenCalled();
  });
});

describe("DirectoryService — reconfigurePolling readiness diffing (add-openspec-init-affordances)", () => {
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

  async function seedTwoCwds() {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
    const a = path.join(tmpRoot, "a");
    const b = path.join(tmpRoot, "b");
    mkProject(a);
    mkProject(b);
    service = createDirectoryService(makePrefs(), makeSessionMgr());
    await service.refreshOpenSpec(a);
    await service.refreshOpenSpec(b);
    const broadcasts: Array<{ cwd: string; d: OpenSpecData }> = [];
    service.startPolling((cwd, d) => broadcasts.push({ cwd, d }));
    return { broadcasts, a, b };
  }

  it("E24: reconfigure changing only pollIntervalSeconds → no readiness re-broadcast", async () => {
    const { broadcasts } = await seedTwoCwds();
    service.reconfigurePolling({ ...DEFAULT_OPENSPEC_POLL, pollIntervalSeconds: 120 });
    expect(broadcasts).toEqual([]);
  });

  it("E25: adding one cwd to optOutDirectories → only that cwd re-broadcast", async () => {
    const { broadcasts, a } = await seedTwoCwds();
    service.reconfigurePolling({ ...DEFAULT_OPENSPEC_POLL, optOutDirectories: [a] });
    expect(broadcasts.map((x) => x.cwd)).toEqual([a]);
    expect(broadcasts[0]!.d.readiness).toEqual({ state: "OPTED_OUT" });
  });

  it("E25b: removing a cwd from optOutDirectories re-broadcasts only that cwd (no longer OPTED_OUT)", async () => {
    const { broadcasts, a } = await seedTwoCwds();
    // First make `a` opted out so the removal edge is observable.
    service.reconfigurePolling({ ...DEFAULT_OPENSPEC_POLL, optOutDirectories: [a] });
    broadcasts.length = 0;
    service.reconfigurePolling({ ...DEFAULT_OPENSPEC_POLL, optOutDirectories: [] });
    expect(broadcasts.map((x) => x.cwd)).toEqual([a]);
    expect(broadcasts[0]!.d.readiness?.state).not.toBe("OPTED_OUT");
  });

  it("E26: enabled flips true→false → every cleared payload carries readiness GLOBAL_OFF", async () => {
    const { broadcasts } = await seedTwoCwds();
    service.reconfigurePolling({ ...DEFAULT_OPENSPEC_POLL, enabled: false });
    expect(broadcasts.length).toBe(2);
    for (const b of broadcasts) {
      expect(b.d.readiness).toEqual({ state: "GLOBAL_OFF" });
      expect(b.d.initialized).toBe(false);
    }
  });

  it("offerInitialization flip re-broadcasts every cached cwd (global switch)", async () => {
    const { broadcasts, a, b } = await seedTwoCwds();
    service.reconfigurePolling({ ...DEFAULT_OPENSPEC_POLL, offerInitialization: false });
    expect(new Set(broadcasts.map((x) => x.cwd))).toEqual(new Set([a, b]));
  });

  it("opted-out cwd is not polled (poll gate)", async () => {
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockClear();
    const opted = path.join(tmpRoot, "opted");
    mkProject(opted);
    service = createDirectoryService(makePrefs(), makeSessionMgr(), {
      ...DEFAULT_OPENSPEC_POLL,
      optOutDirectories: [opted],
    });
    const out = await service.pollDirectoryGated(opted);
    expect(out.readiness).toEqual({ state: "OPTED_OUT" });
    expect(runOpenSpecList).not.toHaveBeenCalled();
  });
});

// ══════════════════════════════════════════════════════════════════
// Workflow schema status — separate from readiness (add-pi-spec-driven-schema)
// ══════════════════════════════════════════════════════════════════

describe("DirectoryService — OpenSpecData.workflowSchema (add-pi-spec-driven-schema)", () => {
  let service: DirectoryService;
  let tmpRoot: string;
  let pkgSchemas: string;

  const put = (cwd: string, rel: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(cwd, rel)), { recursive: true });
    fs.writeFileSync(path.join(cwd, rel), text);
  };
  const stampedSchema = (cwd: string, base: string, patch: number): void =>
    put(
      cwd,
      "openspec/schemas/pi-spec-driven/schema.yaml",
      `name: pi-spec-driven\nx-pi-dashboard:\n  derivedFrom: spec-driven@${base}\n  patch: ${patch}\n  previousDefault: spec-driven\n`,
    );
  const make = (extra: Record<string, unknown> = {}): DirectoryService =>
    (service = createDirectoryService(
      makePrefs(),
      makeSessionMgr(),
      { ...DEFAULT_OPENSPEC_POLL, useWorker: false },
      {
        openspecVersionResolver: async () => "1.11.0",
        workflowSchema: { packageSchemasDir: async () => pkgSchemas, userSchemasDirPath: path.join(tmpRoot, "no-user") },
        ...extra,
      },
    ));
  /** `status --all` envelope for `cwd`: names in `broken` get an "Unknown schema" per-change error, exit 1. */
  const statusAll = async (cwd: string, broken: string[]) => {
    const { renderStatusAll } = await import("./helpers/status-all-fixture.js");
    const raw = renderStatusAll(cwd);
    const env = JSON.parse(raw.stdout) as { changes: Array<{ changeName: string }> };
    env.changes = env.changes.map((c) =>
      broken.includes(c.changeName)
        ? ({ changeName: c.changeName, status: [{ severity: "error", code: "change_error", message: "Unknown schema 'pi-spec-driven'" }] } as never)
        : c,
    );
    return { stdout: JSON.stringify(env), stderr: "", exitCode: broken.length > 0 ? 1 : 0 };
  };
  const useStatusAll = async (cwd: string, broken: string[]): Promise<void> => {
    const { runOpenSpecStatusAll } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    const raw = await statusAll(cwd, broken);
    (runOpenSpecStatusAll as any).mockImplementationOnce(async () => raw);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    fakeConfigRoot = (cwd) => cwd;
    tmpRoot = fs.realpathSync(mkTmpRoot());
    pkgSchemas = path.join(tmpRoot, "pkg-schemas");
    fs.mkdirSync(path.join(pkgSchemas, "spec-driven"), { recursive: true });
    fs.writeFileSync(path.join(pkgSchemas, "spec-driven", "schema.yaml"), "name: spec-driven\n");
  });
  afterEach(() => {
    service?.stopPolling();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it("#F1 outdated generated schema is reported beside READY readiness", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    stampedSchema(repo, "1.10.0", CURRENT_PATCH);
    const out = await make().refreshOpenSpec(repo);
    expect(out.readiness?.state).toBe("READY");
    expect(out.workflowSchema?.generated).toBe("outdated");
    expect(out.workflowSchema?.configured).toBe("pi-spec-driven");
    expect(service.getOpenSpecData(repo)?.workflowSchema?.generated).toBe("outdated"); // served on demand
  });

  it("#F1 status is recomputed on a gated tick after config.yaml changes (no change mtime moved)", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: spec-driven\n");
    make();
    await service.refreshOpenSpec(repo);
    expect(service.getOpenSpecData(repo)?.workflowSchema).toMatchObject({ configured: "spec-driven", generated: "none" });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    stampedSchema(repo, "1.11.0", CURRENT_PATCH);
    const out = await service.pollDirectoryGated(repo);
    expect(out.workflowSchema).toMatchObject({ configured: "pi-spec-driven", generated: "current" });
  });

  it("#F1 newer stamp: local `schema validate` runs once through the spawn semaphore and is memoized", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    stampedSchema(repo, "1.12.0", CURRENT_PATCH);
    const cli = vi.fn(async (_call: CliCall) => ({ ok: true as const, stdout: JSON.stringify({ valid: false }) }));
    make({ workflowSchema: { packageSchemasDir: async () => pkgSchemas, deps: { cli, validateMemo: new Map() } } });
    expect((await service.refreshOpenSpec(repo)).workflowSchema?.generated).toBe("incompatible");
    await service.refreshOpenSpec(repo);
    await service.pollDirectoryGated(repo);
    expect(cli).toHaveBeenCalledTimes(1);
    expect(cli.mock.calls[0]![0]).toEqual({ op: "validate", name: "pi-spec-driven" });
  });

  it("#F2 missing schema dir with 2 per-change 'Unknown schema' errors keeps readiness READY", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    for (const n of ["a", "b", "c"]) put(repo, `openspec/changes/${n}/proposal.md`, "# p\n");
    for (const n of ["a", "b"]) put(repo, `openspec/changes/${n}/.openspec.yaml`, "schema: pi-spec-driven\n");
    await useStatusAll(repo, ["a", "b"]);
    const out = await make().refreshOpenSpec(repo);
    expect(out.initialized).toBe(true);
    expect(out.readiness?.state).toBe("READY");
    expect(out.workflowSchema?.missing).toBe(true);
    const byName = Object.fromEntries(out.changes.map((c) => [c.name, c]));
    expect(byName.a?.error).toBeTruthy();
    expect(byName.b?.error).toBeTruthy();
    expect(byName.c?.error).toBeUndefined();
  });

  it("#F3 unpinned merged change is listed; pinning it empties the list", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    stampedSchema(repo, "1.11.0", CURRENT_PATCH);
    put(repo, "openspec/changes/foo/.openspec.yaml", "schema: spec-driven\n");
    put(repo, "openspec/changes/bar/proposal.md", "# p\n");
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({
      changes: ["bar", "foo"].map((name) => ({ name, status: "in-progress", completedTasks: 0, totalTasks: 0 })),
    });
    make();
    expect((await service.refreshOpenSpec(repo)).workflowSchema?.unpinnedChanges).toEqual(["bar"]);

    const { pinWorkflowSchema } = await import("../openspec/workflow-schema.js");
    const { makeFakeCli, stubDeps } = await import("./helpers/workflow-schema-fixtures.js");
    const res = await pinWorkflowSchema({ cwd: repo, pinTo: "spec-driven", changes: ["bar"] }, stubDeps(makeFakeCli()));
    expect(res.ok).toBe(true);
    expect(fs.readFileSync(path.join(repo, "openspec/changes/bar/.openspec.yaml"), "utf8")).toBe("schema: spec-driven\n");
    expect((await service.refreshOpenSpec(repo)).workflowSchema?.unpinnedChanges).toEqual([]);
  });

  it("#F3 unpinnedChanges stays empty when the configured schema is not pi-spec-driven", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: spec-driven\n");
    put(repo, "openspec/changes/bar/proposal.md", "# p\n");
    const out = await make().refreshOpenSpec(repo);
    expect(out.workflowSchema?.unpinnedChanges).toEqual([]);
  });

  it("#F4 whole-call failure payload carries no workflowSchema key", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    stampedSchema(repo, "1.10.0", CURRENT_PATCH);
    const { runOpenSpecStatusAll } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecStatusAll as any).mockImplementationOnce(async () => ({ stdout: "not json", stderr: "boom", exitCode: 1 }));
    const out = await make().refreshOpenSpec(repo);
    expect(out.readiness).toEqual({ state: "BROKEN", reason: "cli-failed" });
    expect("workflowSchema" in out).toBe(false);
  });

  it("#F4 disabled and opted-out payloads carry no workflowSchema key", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    const off = createDirectoryService(makePrefs(), makeSessionMgr(), { ...DEFAULT_OPENSPEC_POLL, enabled: false });
    expect("workflowSchema" in (await off.refreshOpenSpec(repo))).toBe(false);
    service = createDirectoryService(makePrefs(), makeSessionMgr(), { ...DEFAULT_OPENSPEC_POLL, optOutDirectories: [repo] });
    expect("workflowSchema" in (await service.pollDirectoryGated(repo))).toBe(false);
  });

  it.each([
    ["schema dir present", false],
    ["schema dir missing", true],
  ] as const)("#F11 affectedChanges == [a, b] (%s)", async (_label, missingDir) => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: pi-spec-driven\n");
    if (!missingDir) stampedSchema(repo, "1.11.0", CURRENT_PATCH);
    put(repo, "openspec/changes/a/proposal.md", "# p\n"); // unpinned
    put(repo, "openspec/changes/b/.openspec.yaml", "schema: pi-spec-driven\n");
    put(repo, "openspec/changes/c/.openspec.yaml", "schema: spec-driven\n");
    await useStatusAll(repo, missingDir ? ["a", "b"] : []);
    const out = await make().refreshOpenSpec(repo);
    expect(out.workflowSchema?.affectedChanges).toEqual(["a", "b"]);
    expect(out.workflowSchema?.missing).toBe(missingDir);
    expect(out.readiness?.state).toBe("READY");
  });
  it("#U15 projectSchemas lists only real project-authored schema dirs (no managed, staging, backup, or symlink)", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: spec-driven\n");
    for (const d of ["team-flow", "pi-spec-driven", ".fork-staging-x", "pi-spec-driven.fork-backup-1-2"]) {
      put(repo, `openspec/schemas/${d}/schema.yaml`, "name: x\n");
    }
    const target = fs.mkdtempSync(path.join(tmpRoot, "ext-target-"));
    fs.symlinkSync(target, path.join(repo, "openspec/schemas/ext"), "dir");
    const out = await make().refreshOpenSpec(repo);
    expect(out.workflowSchema?.projectSchemas).toEqual(["team-flow"]);
  });

  it("#U15 projectSchemas is [] when openspec/schemas is absent", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true });
    put(repo, "openspec/config.yaml", "schema: spec-driven\n");
    const out = await make().refreshOpenSpec(repo);
    expect(out.workflowSchema?.projectSchemas).toEqual([]);
  });
});

// ══════════════════════════════════════════════════════════════════
// Shared skills layout — `.agents/skills/` counts like `.pi/skills/`
// ══════════════════════════════════════════════════════════════════

describe("DirectoryService — shared skills layout (fix-openspec-readiness-shared-skills)", () => {
  let service: DirectoryService;
  let tmpRoot: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    configRootCalls = 0;
    fakeConfigRoot = (cwd) => cwd;
    tmpRoot = mkTmpRoot();
    const { runOpenSpecList } = await import("@blackbelt-technology/pi-dashboard-shared/openspec-poller.js");
    (runOpenSpecList as any).mockResolvedValue({ changes: [] });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    statProbe = null;
    service?.stopPolling();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  function make(opts: { signature?: string; useWorker?: boolean } = {}): DirectoryService {
    service = createDirectoryService(
      makePrefs({ recordedSignature: opts.signature ?? "sig" }),
      makeSessionMgr(),
      opts.useWorker === false ? { ...DEFAULT_OPENSPEC_POLL, useWorker: false } : {},
      { currentGlobalSignature: async () => "sig" },
    );
    return service;
  }

  /** Arm the stat probe; `failOn` paths behave as EACCES, the rest hit the real fs. */
  function spyStat(failOn: (p: string) => boolean = () => false) {
    const probe = { calls: [] as string[], failOn };
    statProbe = probe;
    const skillCalls = () => probe.calls.filter((c) => /[\\/]skills[\\/]openspec-explore$/.test(c));
    return { skillCalls, reset: () => { probe.calls.length = 0; } };
  }

  it("S1: shared-only project is READY, not STALE·missing-skills", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { sharedSkills: true });
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(true);
    expect(out.readiness).toEqual({ state: "READY" });
  });

  it("S3: both layouts present → READY", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true, sharedSkills: true });
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(true);
    expect(out.readiness).toEqual({ state: "READY" });
  });

  it("S4: neither layout present → STALE·missing-skills", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo);
    const out = await make().refreshOpenSpec(repo);
    expect(out.initialized).toBe(true);
    expect(out.hasOpenSpecSkills).toBe(false);
    expect(out.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  it("S5: wrong sibling skills only (no openspec-explore) → STALE·missing-skills", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo);
    for (const d of ["other-skill", "openspec-propose"]) {
      fs.mkdirSync(path.join(repo, ".agents", "skills", d), { recursive: true });
    }
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(false);
    expect(out.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  it("S6: empty .agents/skills/ → hasOpenSpecSkills false", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo);
    fs.mkdirSync(path.join(repo, ".agents", "skills"), { recursive: true });
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(false);
  });

  it("S7: worktree inherits a shared-layout answer from the main checkout", async () => {
    const mainRoot = path.join(tmpRoot, "main");
    const worktree = path.join(tmpRoot, "wt");
    mkProject(worktree);
    fs.mkdirSync(path.join(mainRoot, ".agents", "skills", "openspec-explore"), { recursive: true });
    fakeConfigRoot = (cwd) => (cwd === worktree ? mainRoot : cwd);
    const out = await make().refreshOpenSpec(worktree);
    expect(out.hasOpenSpecSkills).toBe(true);
    expect(out.readiness).toEqual({ state: "READY" });
  });

  it("S9: worktree's own shared skills do not count when main has neither layout", async () => {
    const mainRoot = path.join(tmpRoot, "main");
    const worktree = path.join(tmpRoot, "wt");
    mkProject(worktree, { sharedSkills: true });
    fs.mkdirSync(mainRoot, { recursive: true });
    fakeConfigRoot = (cwd) => (cwd === worktree ? mainRoot : cwd);
    const out = await make().refreshOpenSpec(worktree);
    expect(out.hasOpenSpecSkills).toBe(false);
    expect(out.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  it("S10: mixed layouts — main's legacy answer wins for a worktree", async () => {
    const mainRoot = path.join(tmpRoot, "main");
    const worktree = path.join(tmpRoot, "wt");
    mkProject(worktree, { sharedSkills: true });
    fs.mkdirSync(path.join(mainRoot, ".pi", "skills", "openspec-explore"), { recursive: true });
    fakeConfigRoot = (cwd) => (cwd === worktree ? mainRoot : cwd);
    const out = await make().refreshOpenSpec(worktree);
    expect(out.hasOpenSpecSkills).toBe(true);
  });

  it("S11: null config root refuses shared skills at cwd", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { sharedSkills: true });
    fakeConfigRoot = () => null;
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(false);
  });

  it("S12: null config root with both layouts never stats a skills path under cwd", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true, sharedSkills: true });
    fakeConfigRoot = () => null;
    const { skillCalls } = spyStat();
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(false);
    expect(skillCalls().filter((c) => c.startsWith(repo))).toEqual([]);
  });

  it("S13: null-root TTL recovery works for the shared layout", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { sharedSkills: true });
    let now = 1_000_000;
    const nowSpy = vi.spyOn(Date, "now").mockImplementation(() => now);
    try {
      fakeConfigRoot = () => null;
      make({ useWorker: false });
      expect((await service.pollDirectoryGated(repo)).hasOpenSpecSkills).toBe(false);
      fakeConfigRoot = (cwd) => cwd;
      const callsBefore = configRootCalls;
      expect((await service.pollDirectoryGated(repo)).hasOpenSpecSkills).toBe(false);
      expect(configRootCalls).toBe(callsBefore);
      now += 61_000;
      const out = await service.pollDirectoryGated(repo);
      expect(out.hasOpenSpecSkills).toBe(true);
      expect(out.readiness).toEqual({ state: "READY" });
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("S14: non-goal pin — no ancestor walk for .agents/skills", async () => {
    const parent = tmpRoot;
    const pkg = path.join(parent, "pkg");
    mkProject(pkg);
    fs.mkdirSync(path.join(parent, ".agents", "skills", "openspec-explore"), { recursive: true });
    const out = await make().refreshOpenSpec(pkg);
    expect(out.hasOpenSpecSkills).toBe(false);
  });

  it.skipIf(process.platform === "win32")("S15: symlinked shared skill — live target true, dangling false", async () => {
    const live = path.join(tmpRoot, "live");
    const dangling = path.join(tmpRoot, "dangling");
    mkProject(live);
    mkProject(dangling);
    const target = path.join(tmpRoot, "target-skill");
    fs.mkdirSync(target, { recursive: true });
    fs.mkdirSync(path.join(live, ".agents", "skills"), { recursive: true });
    fs.mkdirSync(path.join(dangling, ".agents", "skills"), { recursive: true });
    fs.symlinkSync(target, path.join(live, ".agents", "skills", "openspec-explore"), "dir");
    fs.symlinkSync(path.join(tmpRoot, "nope"), path.join(dangling, ".agents", "skills", "openspec-explore"), "dir");
    const svc = make();
    expect((await svc.refreshOpenSpec(live)).hasOpenSpecSkills).toBe(true);
    expect((await svc.refreshOpenSpec(dangling)).hasOpenSpecSkills).toBe(false);
  });

  it("P1: probe count — legacy hit short-circuits (1); shared hit costs 2; none costs 2", async () => {
    const a = path.join(tmpRoot, "a");
    const b = path.join(tmpRoot, "b");
    const c = path.join(tmpRoot, "c");
    mkProject(a, { skills: true });
    mkProject(b, { sharedSkills: true });
    mkProject(c);
    const svc = make(); // one service: afterEach stops its worker pool
    for (const [cwd, expected] of [[a, 1], [b, 2], [c, 2]] as const) {
      const { skillCalls } = spyStat();
      await svc.refreshOpenSpec(cwd);
      expect(skillCalls().filter((p) => p.startsWith(cwd)).length).toBe(expected);
    }
  });

  it("X1: EACCES on the legacy probe only → shared probe still runs, true", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { sharedSkills: true });
    spyStat((p) => p === path.join(repo, ".pi", "skills", "openspec-explore"));
    const out = await make().refreshOpenSpec(repo);
    expect(out.hasOpenSpecSkills).toBe(true);
  });

  it("X2: EACCES on both probes → no throw, STALE·missing-skills, initialized intact", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo, { skills: true, sharedSkills: true });
    spyStat((p) => /[\\/]skills[\\/]openspec-explore$/.test(p));
    const out = await make().refreshOpenSpec(repo);
    expect(out.initialized).toBe(true);
    expect(out.hasOpenSpecSkills).toBe(false);
    expect(out.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  it("X3: skills presence is recomputed every poll, not carried from the unchanged-openspec/ gate", async () => {
    const repo = path.join(tmpRoot, "repo");
    mkProject(repo);
    make({ useWorker: false });
    expect((await service.pollDirectoryGated(repo)).hasOpenSpecSkills).toBe(false);
    fs.mkdirSync(path.join(repo, ".agents", "skills", "openspec-explore"), { recursive: true });
    const second = await service.pollDirectoryGated(repo);
    expect(second.hasOpenSpecSkills).toBe(true);
    expect(second.readiness).toEqual({ state: "READY" });
    fs.rmSync(path.join(repo, ".agents"), { recursive: true, force: true });
    const third = await service.pollDirectoryGated(repo);
    expect(third.hasOpenSpecSkills).toBe(false);
    expect(third.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
  });

  // Global scope of OpenSpec 2.x. See change: upgrade-openspec-cli-2 (test-plan #E2).
  describe("E2: global skills in ~/.agents/skills/", () => {
    // The file shares one private HOME: remove the folder after every case.
    const globalSkills = () => path.join(os.homedir(), ".agents", "skills");
    afterEach(() => fs.rmSync(path.join(os.homedir(), ".agents"), { recursive: true, force: true }));

    it("a global openspec-explore makes the project READY, until it is deleted", async () => {
      const repo = path.join(tmpRoot, "repo");
      mkProject(repo);
      fs.mkdirSync(path.join(globalSkills(), "openspec-explore"), { recursive: true });
      const svc = make();
      const present = await svc.refreshOpenSpec(repo);
      expect(present.hasOpenSpecSkills).toBe(true);
      expect(present.readiness).toEqual({ state: "READY" });
      fs.rmSync(path.join(globalSkills(), "openspec-explore"), { recursive: true });
      const deleted = await svc.refreshOpenSpec(repo);
      expect(deleted.hasOpenSpecSkills).toBe(false);
      expect(deleted.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
    });

    it.each(["absent", "empty"])("%s global folder → STALE·missing-skills", async (state) => {
      const repo = path.join(tmpRoot, "repo");
      mkProject(repo);
      if (state === "empty") fs.mkdirSync(globalSkills(), { recursive: true });
      const out = await make().refreshOpenSpec(repo);
      expect(out.hasOpenSpecSkills).toBe(false);
      expect(out.readiness).toEqual({ state: "STALE", reason: "missing-skills" });
    });

    it("a null config root refuses the global skill too", async () => {
      const repo = path.join(tmpRoot, "repo");
      mkProject(repo);
      fs.mkdirSync(path.join(globalSkills(), "openspec-explore"), { recursive: true });
      fakeConfigRoot = () => null;
      expect((await make().refreshOpenSpec(repo)).hasOpenSpecSkills).toBe(false);
    });
  });
});
