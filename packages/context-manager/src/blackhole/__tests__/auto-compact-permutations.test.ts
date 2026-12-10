// Forked from pi-blackhole v0.5.20 tests/auto-compact-permutations.test.ts (MIT, © 2026 k0valik).
/**
 * Comprehensive permutation tests for auto-compaction trigger.
 *
 * Covers all 2^4 = 16 combinations of the four config knobs:
 *   - noAutoCompact (T/F)
 *   - passive (T/F)
 *   - memory (T/F)
 *   - overrideDefaultCompaction (T/F)
 *
 * Each combination is tested for:
 *   - Does the auto-compact trigger fire (return a boundary compaction draft)?
 *   - If it fires, which pipeline runs (blackhole vs Pi default)?
 *   - Are notifications shown correctly?
 *   - Is compactInFlight properly managed?
 *
 * Boundary rewrite (design B5, task 4.28): upstream fired from `agent_end` by polling `isIdle()` and calling
 * `ctx.compact()`; the fork returns a compaction draft from `agent_before_settle`, so "fires" means the settle
 * consumer returned a draft. The idle-wait / deferral / session-change-while-waiting cases have no counterpart
 * any more (the draft is built synchronously at the boundary) and were removed with the wait loop; the retryable-error
 * guard, the latch safety and both permutation matrices are kept.
 */
import { describe, expect, it, vi } from "vitest";
import { registerBeforeCompactHook } from "../hooks/before-compact.js";
import { BranchBuilder, draftOf, triggerRig } from "./helpers/trigger-rig.js";

// ── Test infrastructure ─────────────────────────────────────────────────────

interface PermutationConfig {
  noAutoCompact: boolean;
  passive: boolean;
  memory: boolean;
  overrideDefaultCompaction: boolean;
  // New config keys (optional — when absent, legacy path runs)
  compaction?: "auto" | "manual" | "off";
  compactionEngine?: "blackhole" | "pi-default";
  tailBehavior?: "pi-default" | "minimal";
}

function captureFullSystem(config: PermutationConfig) {
  const rig = triggerRig({
    config: {
      noAutoCompact: config.noAutoCompact,
      passive: config.passive,
      memory: config.memory,
      overrideDefaultCompaction: config.overrideDefaultCompaction,
      // New config keys (undefined → legacy path)
      compaction: config.compaction,
      compactionEngine: config.compactionEngine,
      tailBehavior: config.tailBehavior,
    },
  });
  registerBeforeCompactHook(rig.pi as any, rig.runtime as any);

  return {
    ...rig,
    /** The run's settle boundary; resolves to the draft, if any. */
    fireSettle: async (branch: any[], errorMessage?: string) => {
      rig.setBranch(branch);
      rig.agentStart();
      const lastAssistant = errorMessage
        ? { role: "assistant", content: [], stopReason: "error", errorMessage }
        : { role: "assistant", content: "done", stopReason: "end_turn" };
      return rig.settle({ context: { contextMessages: [...branch.filter((e) => e.type === "message").map((e) => e.message), lastAssistant], canContinue: true } });
    },
    /** What pi's `session_before_compact` would get from the same branch (the pi-announced path). */
    fireBeforeCompact: (branch: any[], customInstructions?: string) =>
      rig.handlers.get("session_before_compact")!(
        {
          type: "session_before_compact",
          branchEntries: branch,
          customInstructions,
          reason: "threshold",
          preparation: { previousSummary: undefined, fileOps: { read: new Set(), written: new Set(), edited: new Set() }, tokensBefore: 1000, settings: { reserveTokens: 16384, keepRecentTokens: 1 } },
          signal: new AbortController().signal,
        },
        rig.ctx,
      ) as any,
    notifyMessages: () => rig.notices.map((n) => n.message),
  };
}

// ── Helpers ─────────────────────────────────────────────────────────────────

// Four exchanges: far above the threshold (20 tokens) and compactable.
const dueBranch = () => new BranchBuilder().exchanges(4).entries;
// A single short message: 1 token, below the threshold.
const shortBranch = () => {
  const b = new BranchBuilder();
  b.user("aa");
  return b.entries;
};

// ── Tests ───────────────────────────────────────────────────────────────────

describe("Auto-compact trigger: guard permutations (3 knobs)", () => {
  interface GuardCase {
    name: string;
    noAutoCompact: boolean;
    passive: boolean;
    memory: boolean;
    expectFire: boolean; // does auto-compact fire?
  }

  const guardCases: GuardCase[] = [
    // With overrideDefaultCompaction=false (the default in legacy mode):
    { name: "all false", noAutoCompact: false, passive: false, memory: true, expectFire: false },
    // Each guard in isolation
    { name: "noAutoCompact=true", noAutoCompact: true, passive: false, memory: true, expectFire: false },
    { name: "passive=true", noAutoCompact: false, passive: true, memory: true, expectFire: false },
    { name: "memory=false", noAutoCompact: false, passive: false, memory: false, expectFire: false },
    // Paired guards
    { name: "noAutoCompact+passive", noAutoCompact: true, passive: true, memory: true, expectFire: false },
    { name: "noAutoCompact+memory=false", noAutoCompact: true, passive: false, memory: false, expectFire: false },
    { name: "passive+memory=false", noAutoCompact: false, passive: true, memory: false, expectFire: false },
    // All three
    { name: "all blocking", noAutoCompact: true, passive: true, memory: false, expectFire: false },
  ];

  for (const tc of guardCases) {
    it(`${tc.name}: ${tc.expectFire ? "fires" : "blocks"} auto-compaction`, async () => {
      const system = captureFullSystem({
        ...tc,
        overrideDefaultCompaction: false, // not relevant for trigger guards
      });

      const draft = draftOf(await system.fireSettle(dueBranch()));

      if (tc.expectFire) {
        expect(draft).toBeDefined();
        expect(system.runtime.compactInFlight).toBe(false); // a draft is synchronous: nothing in flight
        expect(system.notifyMessages().some((m) => m.includes("compaction threshold reached"))).toBe(true);
      } else {
        expect(draft).toBeUndefined();
        expect(system.runtime.compactInFlight).toBe(false);
        // Should NOT show threshold notification
        expect(system.notifyMessages().some((m) => m.includes("compaction threshold reached"))).toBe(false);
      }
      expect(system.ctx.compact).not.toHaveBeenCalled(); // the boundary path never calls ctx.compact()
    });
  }
});

describe("Auto-compact trigger: before-compact hook integration", () => {
  interface IntegrationCase {
    name: string;
    noAutoCompact: boolean;
    overrideDefaultCompaction: boolean;
    expectAutoFire: boolean; // does the trigger fire?
    expectBlackholePipeline: boolean; // does the before-compact hook run blackhole pipeline?
  }

  const integrationCases: IntegrationCase[] = [
    // overrideDefaultCompaction=false (default): hook returns undefined → Pi default runs
    { name: "override=false, noAutoCompact=false", noAutoCompact: false, overrideDefaultCompaction: false, expectAutoFire: false, expectBlackholePipeline: false },
    { name: "override=false, noAutoCompact=true", noAutoCompact: true, overrideDefaultCompaction: false, expectAutoFire: false, expectBlackholePipeline: false },
    // overrideDefaultCompaction=true: hook runs blackhole pipeline
    { name: "override=true, noAutoCompact=false", noAutoCompact: false, overrideDefaultCompaction: true, expectAutoFire: true, expectBlackholePipeline: true },
    { name: "override=true, noAutoCompact=true", noAutoCompact: true, overrideDefaultCompaction: true, expectAutoFire: false, expectBlackholePipeline: false },
  ];

  for (const tc of integrationCases) {
    it(`${tc.name}`, async () => {
      const system = captureFullSystem({
        noAutoCompact: tc.noAutoCompact,
        passive: false,
        memory: true,
        overrideDefaultCompaction: tc.overrideDefaultCompaction,
      });

      const branch = dueBranch();
      const draft = draftOf(await system.fireSettle(branch));

      if (tc.expectAutoFire) {
        expect(draft).toBeDefined();
        expect(draft!.details.compactor).toBe("blackhole"); // the same pipeline as the pi-announced path below
        expect(system.runtime.compactInFlight).toBe(false);
        // pi's own compaction of the same branch (the pi-announced path) runs the same builder
        const announced = system.fireBeforeCompact(branch);
        if (tc.expectBlackholePipeline) expect(announced).toBeDefined();
      } else {
        expect(draft).toBeUndefined();
      }
      expect(system.ctx.compact).not.toHaveBeenCalled();
    });
  }
});

describe("Auto-compact trigger: retryable error guard", () => {
  it("suppresses compaction on retryable errors", async () => {
    const system = captureFullSystem({ noAutoCompact: false, passive: false, memory: true, overrideDefaultCompaction: true });

    const draft = draftOf(await system.fireSettle(dueBranch(), "fetch failed: connection lost"));

    expect(draft).toBeUndefined();
    expect(system.runtime.compactInFlight).toBe(false);
  });

  it("does not suppress compaction on non-retryable errors", async () => {
    const system = captureFullSystem({ noAutoCompact: false, passive: false, memory: true, overrideDefaultCompaction: true });

    // Non-retryable error message — should still fire
    const draft = draftOf(await system.fireSettle(dueBranch(), "content_filter: inappropriate content"));

    expect(draft).toBeDefined();
  });
});

describe("Auto-compact trigger: compactInFlight latch safety", () => {
  it("a throwing builder clears nothing it should keep and leaves compactInFlight false", async () => {
    const system = captureFullSystem({ noAutoCompact: false, passive: false, memory: true, overrideDefaultCompaction: true });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    // getBranch throws at the boundary: the consumer rejects (pi's runner reports it); no latch is left behind
    system.ctx.sessionManager.getBranch = () => {
      throw new Error("branch corrupted");
    };
    await expect(system.settle()).rejects.toThrow("branch corrupted");
    expect(system.runtime.compactInFlight).toBe(false);
    vi.restoreAllMocks();
  });

  it("allows a subsequent settle after a successful compaction", async () => {
    const system = captureFullSystem({ noAutoCompact: false, passive: false, memory: true, overrideDefaultCompaction: true });

    expect(draftOf(await system.fireSettle(dueBranch()))).toBeDefined();
    expect(system.runtime.compactInFlight).toBe(false);

    // The next run settles above the threshold again: fires again (nothing was persisted, nothing stuck)
    expect(draftOf(await system.fireSettle(dueBranch()))).toBeDefined();
  });

  it("does not compact while compactInFlight is stuck at true, and says nothing", async () => {
    const system = captureFullSystem({ noAutoCompact: false, passive: false, memory: true, overrideDefaultCompaction: true });

    // Simulate: compactInFlight somehow stuck at true (e.g., a pause compaction whose onComplete never fires)
    system.runtime.compactInFlight = true;

    expect(draftOf(await system.fireSettle(dueBranch()))).toBeUndefined();
    expect(system.runtime.compactInFlight).toBe(true);
    // No threshold notification (the handler bailed before reaching it)
    expect(system.notifyMessages().some((m) => m.includes("compaction threshold"))).toBe(false);
  });
});

describe("Full 16-permutation matrix", () => {
  // All 2^4 = 16 combinations
  const bools = [true, false];
  let caseIndex = 0;

  for (const noAutoCompact of bools) {
    for (const passive of bools) {
      for (const memory of bools) {
        for (const overrideDefaultCompaction of bools) {
          // Build a human-readable name
          const parts: string[] = [];
          if (noAutoCompact) parts.push("noAutoCompact");
          if (passive) parts.push("passive");
          if (!memory) parts.push("memory=false");
          if (overrideDefaultCompaction) parts.push("override");
          const label = parts.length > 0 ? parts.join("+") : "all-default";

          // Determine expected behavior
          // memory no longer gates compaction in the trigger
          const guardsBlock = noAutoCompact === true || passive === true || overrideDefaultCompaction === false;
          const shouldFire = !guardsBlock;

          it(`[${++caseIndex}/16] ${label}`, async () => {
            const system = captureFullSystem({ noAutoCompact, passive, memory, overrideDefaultCompaction });

            const branch = dueBranch();
            const draft = draftOf(await system.fireSettle(branch));

            if (shouldFire) {
              expect(draft).toBeDefined();
              expect(system.runtime.compactInFlight).toBe(false);

              // The pi-announced path on the same branch runs the same pipeline
              const announced = system.fireBeforeCompact(branch);
              if (overrideDefaultCompaction) expect(announced).toBeDefined();
            } else {
              expect(draft).toBeUndefined();
              expect(system.runtime.compactInFlight).toBe(false);
            }
            expect(system.ctx.compact).not.toHaveBeenCalled();

            // Verify no dangling compactInFlight
            expect(system.runtime.compactInFlight).toBe(false);
          });
        }
      }
    }
  }
});

describe("New config key trigger permutations", () => {
  const compactionValues = ["auto", "manual", "off"] as const;
  const bools = [true, false];
  let caseIndex = 0;

  for (const compaction of compactionValues) {
    for (const memory of bools) {
      for (const threshold of bools) {
        const label = `compaction=${compaction}, memory=${memory}, ${threshold ? "threshold-reached" : "below-threshold"}`;

        // auto fires only when threshold is reached; manual/off always block
        const expectFire = compaction === "auto" && threshold;

        it(`[${++caseIndex}/12] ${label}: ${expectFire ? "fires" : "blocks"}`, async () => {
          const branch = threshold ? dueBranch() : shortBranch();
          const system = captureFullSystem({
            noAutoCompact: false,
            passive: false,
            memory,
            overrideDefaultCompaction: false,
            compaction,
          });

          const draft = draftOf(await system.fireSettle(branch));

          if (expectFire) {
            expect(draft).toBeDefined();
            expect(system.runtime.compactInFlight).toBe(false);
            expect(system.notifyMessages().some((m) => m.includes("compaction threshold reached"))).toBe(true);
          } else {
            expect(draft).toBeUndefined();
            expect(system.runtime.compactInFlight).toBe(false);
            expect(system.notifyMessages().some((m) => m.includes("compaction threshold reached"))).toBe(false);
          }
        });
      }
    }
  }
});
