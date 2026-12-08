// Part of the pi-blackhole fork; not upstream code.
/**
 * Subagent cases of the boundary path (design B5, B12): a producer-style child whose settlement
 * handlers are stripped (E55), and `subagentMemory: "off"` on a non-persisted session that keeps
 * its handlers (E56).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type Harness, startHarness } from "../../__tests__/helpers/agent-session.js";
import { useKernelEnv } from "../../__tests__/helpers/chassis-fixtures.js";
import { REGISTRY_KEY } from "../../registry.js";
import { getSessionState } from "../../state.js";
import { runWorkerAttempt } from "../om/worker-attempt.js";
import { BIG_OUTPUT, baselinePlus, compactionsOf, forkConfig, forkRig, textTurn, toolTurn } from "./helpers/load-fork.js";

// Observer/reflector/dropper workers go through `runWorkerAttempt`: a spy that passes through.
vi.mock("../om/worker-attempt.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../om/worker-attempt.js")>();
  return { ...actual, runWorkerAttempt: vi.fn(actual.runWorkerAttempt) };
});

vi.setConfig({ testTimeout: 60_000 });
const env = useKernelEnv();
const open: Harness[] = [];

beforeEach(() => {
  vi.mocked(runWorkerAttempt).mockClear();
});
afterEach(() => {
  for (const h of open.splice(0)) h.cleanup();
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  delete process.env.PI_BLACKHOLE_ROOT_SESSIONS;
});

/** Threshold crossed by the first BIG tool turn (~baseline + 1,000), whatever this environment's empty-session baseline is. */
const D_ONE_BIG = 760;

/** The producer's child loader (`pi-dashboard-subagents` `stripChildSettlementHandlers`): drops the settlement hooks. */
const stripChildSettlementHandlers = (base: { extensions: { handlers: Map<string, unknown[]> }[] }): typeof base => {
  for (const ext of base.extensions) for (const ev of ["turn_end", "agent_end", "agent_before_settle", "agent_settled"]) ext.handlers.delete(ev);
  return base;
};

describe("E55: a producer-style child with stripped settlement handlers", () => {
  it("is active but gets no boundary compaction, no ctx.compact(), no warning and no extension error", async () => {
    const rig = forkRig({ loadCwd: env.loadDir });
    const errors: unknown[] = [];
    const h = await startHarness({
      extensionFactories: rig.factories,
      script: [toolTurn("a", BIG_OUTPUT), toolTurn("b"), textTurn("fin")],
      persist: false,
      settings: { compaction: { keepRecentTokens: 1 } },
      projectFiles: forkConfig({ memory: false, compaction: "auto", compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "resume" }),
      extensionsOverride: stripChildSettlementHandlers as never,
      onError: (e) => errors.push(e),
    });
    open.push(h);
    const compact = vi.spyOn(h.session as unknown as { compact: () => Promise<unknown> }, "compact");

    await h.run("start the task");
    expect(getSessionState(rig.probe.sessionManager)).toBe("active");
    expect(rig.probe.boundary).toHaveLength(0); // the stripped hooks never reached the fork
    expect(compactionsOf(rig.probe).filter((c) => c.details?.["context-manager.boundary"])).toHaveLength(0);
    expect(compact).not.toHaveBeenCalled();
    expect(env.warn.mock.calls.filter((c) => String(c[0]).startsWith("[context-manager]"))).toHaveLength(0);
    expect(errors).toEqual([]);
    expect(h.requests).toHaveLength(3); // the run itself completed
  });
});

describe("E56: subagentMemory off on the boundary path", () => {
  /** A non-persisted session whose ancestry env names another root: the subagent detector classifies it as a child. */
  async function childRun(config: Record<string, unknown>) {
    process.env.PI_BLACKHOLE_ROOT_SESSIONS = "some-other-root-session";
    const rig = forkRig({ loadCwd: env.loadDir, consolidation: true });
    // Recorded observations on the branch: one `om.observations.recorded` entry, anchored at the first user message.
    const recorder = (pi: { on: (e: string, fn: (ev: unknown, ctx: any) => unknown) => void; appendEntry: (type: string, data: unknown) => void }): void => {
      let done = false;
      pi.on("turn_start", (_ev, ctx) => {
        const first = ctx.sessionManager.getBranch().find((e: { type: string; message?: { role: string } }) => e.type === "message" && e.message?.role === "user");
        if (done || !first) return; // the first turn starts before the prompt is on the branch
        done = true;
        pi.appendEntry("om.observations.recorded", {
          coversUpToId: first.id,
          observations: [{ id: "0123456789ab", content: "The user prefers terse answers", timestamp: "2026-01-01T00:00:00.000Z", relevance: "high", sourceEntryIds: [first.id], tokenCount: 8 }],
        });
      });
    };
    const h = await startHarness({
      extensionFactories: [...rig.factories, recorder as never],
      script: [toolTurn("a"), toolTurn("b", BIG_OUTPUT), textTurn("fin")],
      persist: false,
      settings: { compaction: { keepRecentTokens: 1 } },
      projectFiles: forkConfig({ compaction: "auto", compactAfterTokens: await baselinePlus(env.loadDir, D_ONE_BIG), midRunCompaction: "off", ...config }),
    });
    open.push(h);
    await h.run("start the task: remember that I prefer terse answers");
    return { rig, h };
  }

  it("a detected child still gets one boundary compaction, with nothing folded and no worker launched", async () => {
    const { rig } = await childRun({});
    expect(rig.runtime.getSubagentDecision(rig.probe.sessionManager ? { sessionManager: rig.probe.sessionManager } as never : undefined).isSubagent).toBe(true);
    const compactions = compactionsOf(rig.probe);
    expect(compactions).toHaveLength(1);
    expect(compactions[0].details["context-manager.boundary"]).toBe(true);
    expect(compactions[0].details["om.folded"]).toBeUndefined();
    expect(runWorkerAttempt).not.toHaveBeenCalled();
  });

  it("control: with subagentMemory inherit the same run folds the recorded observation", async () => {
    const { rig } = await childRun({ subagentMemory: "inherit" });
    const compactions = compactionsOf(rig.probe);
    expect(compactions).toHaveLength(1);
    expect(compactions[0].details["om.folded"]).toBeDefined();
    expect(JSON.stringify(compactions[0].details["om.folded"])).toContain("terse");
  });
});
