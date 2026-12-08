// Forked from pi-blackhole v0.5.20 tests/compaction-trigger.test.ts (MIT, © 2026 k0valik).
/**
 * Ported from upstream pi-observational-memory, then rewritten for the boundary consumer
 * (design B5, task 4.28). Upstream's trigger polled `ctx.isIdle()` after `agent_end` and called
 * `ctx.compact()` (or the private inline adapter mid-run); the fork returns a compaction draft
 * from `agent_before_settle` (default) and from `turn_end` (`resume`, non-persisted), and keeps
 * `ctx.compact()` only for persisted `pause`. So "compacts" below means "the boundary consumer
 * returns a draft", and the cases that exercised the idle-wait loop, its deferral/session-change
 * re-checks and the inline adapter's availability (`InlineCompactionUnavailableError`,
 * `installHostInlineCompactionAdapter`, `inlineCompactionAdapterStatus`) have no counterpart and were
 * removed with that machinery; every other case is kept with the same inputs and expectations.
 * The "eligibility" cases now exercise the vendored `prepareCompaction` (undefined = not eligible)
 * and pi's compaction settings instead of a host helper.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { buildCompactionResult } from "../hooks/before-compact.js";
import {
  recordMidRunFailure,
  recordStaleCtxSkip,
  resetMidRunRetry,
  STALE_SKIP_WARN_MAX_SESSIONS,
} from "../om/compaction-trigger.js";
import { rawTokensSinceLastCompaction } from "../om/ledger/index.js";
import { BranchBuilder, draftOf, triggerRig } from "./helpers/trigger-rig.js";

// The builder passes through; the cancellation cases stub single calls.
vi.mock("../hooks/before-compact.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/before-compact.js")>();
  return { ...actual, buildCompactionResult: vi.fn(actual.buildCompactionResult) };
});

const STALE = "This extension ctx is stale after session replacement or reload.";

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(buildCompactionResult).mockClear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Four exchanges: far above `compactAfterTokens: 20`, compactable. */
const dueBranch = () => new BranchBuilder().exchanges(4).entries;
/** One short message: 1 token. */
const shortBranch = () => {
  const b = new BranchBuilder();
  b.user("aa");
  return b.entries;
};

/** Four exchanges, then a tiny last message: a compaction keeping only that message leaves ~1 token above it. */
const withTinyTail = () => {
  const b = new BranchBuilder().exchanges(4);
  const tail = b.user("ok");
  return { b, tail };
};

const agentEnd = (extra: Record<string, unknown> = {}) => ({ type: "agent_end", messages: [{ role: "user", content: "hello" }, { role: "assistant", content: "done", stopReason: "end_turn" }], ...extra });

describe("V3 compaction trigger (blackhole): end of run (agent_before_settle)", () => {
  it("does nothing below compactAfterTokens", async () => {
    const rig = triggerRig();
    rig.setBranch(shortBranch());
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(false);
  });

  it("returns a compaction draft when compactAfterTokens is reached, without calling ctx.compact()", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    const draft = draftOf(await rig.settle());
    expect(draft).toBeDefined();
    expect(rig.ctx.compact).not.toHaveBeenCalled();
    expect(rig.runtime.compactInFlight).toBe(false);
  });

  it("forwards the UI context to flushNoticeSummary on agent_end", () => {
    const rig = triggerRig();
    const flush = vi.spyOn(rig.runtime, "flushNoticeSummary");
    rig.handlers.get("agent_end")!(agentEnd(), rig.ctx);
    expect(flush).toHaveBeenCalledWith(true, rig.ctx.ui);
  });

  it("forwards hasUI:false to flushNoticeSummary for a headless ctx", () => {
    const rig = triggerRig();
    const flush = vi.spyOn(rig.runtime, "flushNoticeSummary");
    const headless = { ...rig.ctx, hasUI: false };
    rig.handlers.get("agent_end")!(agentEnd(), headless);
    expect(flush).toHaveBeenCalledWith(false, rig.ctx.ui);
  });

  it("compaction:auto + compactionEngine:pi-default skips trigger (pi-default means Pi handles timing too)", async () => {
    const rig = triggerRig({ config: { compaction: "auto", compactionEngine: "pi-default" } });
    rig.setBranch(dueBranch());
    expect(await rig.settle()).toBeUndefined();
  });

  it("LEGACY-BACKWARD: overrideDefaultCompaction:false with no new keys — legacy guard fires, no trigger", async () => {
    const rig = triggerRig({ config: { overrideDefaultCompaction: false, compaction: undefined, compactionEngine: undefined } });
    rig.setBranch(dueBranch());
    expect(await rig.settle()).toBeUndefined();
  });

  it("LEGACY-BACKWARD: passive:true with no new keys — legacy guard fires, no trigger", async () => {
    const rig = triggerRig({ config: { passive: true, overrideDefaultCompaction: true, compaction: undefined, compactionEngine: undefined } });
    rig.setBranch(dueBranch());
    expect(await rig.settle()).toBeUndefined();
  });

  it("skips when compaction is already in flight", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    rig.runtime.compactInFlight = true;
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(true);
  });

  it("skips retryable assistant errors", async () => {
    const rig = triggerRig();
    const b = new BranchBuilder().exchanges(4);
    rig.setBranch(b.entries);
    const failed = { role: "assistant", content: [], stopReason: "error", errorMessage: "fetch failed: connection lost" };
    expect(await rig.settle({ context: { contextMessages: [...b.messages(), failed], canContinue: true } })).toBeUndefined();
  });

  it("ignores stale extension ctx during agent_end", () => {
    const rig = triggerRig();
    rig.runtime.ensureConfig = () => {
      throw new Error(STALE);
    };
    expect(() => rig.handlers.get("agent_end")!(agentEnd(), rig.ctx)).not.toThrow();
  });

  it("counts raw tokens since the latest Pi compaction using V3 progress helpers", async () => {
    // A compaction that keeps the tail: only the tail's tokens count, and they are below the threshold.
    const { b, tail } = withTinyTail();
    expect(rawTokensSinceLastCompaction(b.entries as never)).toBeGreaterThan(20);
    b.compaction(tail.id);
    expect(rawTokensSinceLastCompaction(b.entries as never)).toBeLessThan(20);
    const rig = triggerRig();
    rig.setBranch(b.entries);
    expect(await rig.settle()).toBeUndefined();
  });

  describe("stale-ctx skip surfacing (issue #92)", () => {
    /** A ctx that goes stale at the boundary: every session-bound read after the first id lookup throws. */
    function staleCtx(rig: ReturnType<typeof triggerRig>, id: string) {
      const ctx = { ...rig.ctx, ui: { notify: vi.fn() } };
      ctx.sessionManager = { ...rig.ctx.sessionManager, getSessionId: () => id };
      ctx.sessionManager.getBranch = () => {
        throw new Error(STALE);
      };
      return ctx;
    }
    const settleWith = (rig: ReturnType<typeof triggerRig>, ctx: unknown) => Promise.resolve(rig.handlers.get("agent_before_settle")!({ type: "agent_before_settle", entries: [], continue: false, outcome: "completed", context: { contextMessages: [], canContinue: true } }, ctx));
    const warningCalls = (ctx: { ui: { notify: ReturnType<typeof vi.fn> } }) => ctx.ui.notify.mock.calls.filter((c) => c[1] === "warning");

    it("warns once per session across repeated stale-ctx bails", async () => {
      const rig = triggerRig();
      const first = staleCtx(rig, "test-session-001");
      const second = staleCtx(rig, "test-session-001");
      expect(await settleWith(rig, first)).toBeUndefined();
      expect(await settleWith(rig, second)).toBeUndefined();
      expect(rig.runtime.staleCtxSkippedCompactions).toBe(2);
      expect(warningCalls(first)).toHaveLength(1);
      expect(warningCalls(second)).toHaveLength(0);
    });

    it("warns again for a different session id", async () => {
      const rig = triggerRig();
      const first = staleCtx(rig, "test-session-001");
      const second = staleCtx(rig, "test-session-002");
      await settleWith(rig, first);
      await settleWith(rig, second);
      expect(rig.runtime.staleCtxSkippedCompactions).toBe(2);
      expect(warningCalls(first)).toHaveLength(1);
      expect(warningCalls(second)).toHaveLength(1);
    });

    it("headless stale bails use console.warn and never ui.notify", async () => {
      const warnSpy = vi.mocked(console.warn);
      const rig = triggerRig();
      const ctx = { ...staleCtx(rig, "test-session-001"), hasUI: false };
      await settleWith(rig, ctx);
      expect(rig.runtime.staleCtxSkippedCompactions).toBe(1);
      expect(ctx.ui.notify).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(String(warnSpy.mock.calls[0]?.[0])).toContain("auto-compaction skipped");
    });

    it("bounds the warned-session set", () => {
      const runtime: any = { staleCtxSkippedCompactions: 0, staleCtxWarnedSessions: new Set<string>() };
      for (let i = 0; i < STALE_SKIP_WARN_MAX_SESSIONS + 1; i += 1) recordStaleCtxSkip(runtime, false, undefined, `session-${i}`);
      expect(runtime.staleCtxSkippedCompactions).toBe(STALE_SKIP_WARN_MAX_SESSIONS + 1);
      expect(runtime.staleCtxWarnedSessions.size).toBeLessThanOrEqual(STALE_SKIP_WARN_MAX_SESSIONS);
    });
  });

  it("T13: compaction:auto compacts when threshold reached", async () => {
    const rig = triggerRig({ config: { compaction: "auto" } });
    rig.setBranch(dueBranch());
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("T14: compaction:auto does nothing below threshold", async () => {
    const rig = triggerRig({ config: { compaction: "auto" } });
    rig.setBranch(shortBranch());
    expect(await rig.settle()).toBeUndefined();
  });

  it("T15: compaction:manual skips threshold check entirely", async () => {
    const rig = triggerRig({ config: { compaction: "manual" } });
    rig.setBranch(dueBranch());
    const getBranch = vi.spyOn(rig.ctx.sessionManager, "getBranch");
    expect(await rig.settle()).toBeUndefined();
    expect(getBranch).not.toHaveBeenCalled();
  });

  it("T16: compaction:off skips threshold check entirely", async () => {
    const rig = triggerRig({ config: { compaction: "off" } });
    rig.setBranch(dueBranch());
    const getBranch = vi.spyOn(rig.ctx.sessionManager, "getBranch");
    expect(await rig.settle()).toBeUndefined();
    expect(getBranch).not.toHaveBeenCalled();
  });

  it("T17: memory:false + compaction:auto still compacts when threshold reached", async () => {
    const rig = triggerRig({ config: { compaction: "auto", memory: false } });
    rig.setBranch(dueBranch());
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("T18: compaction:manual with retryable error skips before threshold check", async () => {
    const rig = triggerRig({ config: { compaction: "manual" } });
    const b = new BranchBuilder().exchanges(4);
    rig.setBranch(b.entries);
    const getBranch = vi.spyOn(rig.ctx.sessionManager, "getBranch");
    const failed = { role: "assistant", content: [], stopReason: "error", errorMessage: "fetch failed: connection lost" };
    expect(await rig.settle({ context: { contextMessages: [...b.messages(), failed], canContinue: true } })).toBeUndefined();
    expect(getBranch).not.toHaveBeenCalled();
  });
});

describe("mid-run compaction trigger (turn_end)", () => {
  it("M1: does nothing below compactAfterTokens", async () => {
    const rig = triggerRig();
    rig.setBranch(shortBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M2: resume mode returns the draft immediately at the threshold", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "resume" } });
    rig.setBranch(dueBranch());
    const result = await rig.turnEnd();
    expect(draftOf(result)).toBeDefined();
    expect(rig.runtime.compactInFlight).toBe(false);
  });

  it("M3: resume mode continues the same run without a synthetic message or a continue request", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "resume" } });
    rig.setBranch(dueBranch());
    const result = await rig.turnEnd();
    expect("continue" in result).toBe(false);
    expect(rig.pi.sendMessage).not.toHaveBeenCalled();
  });

  it("M4: pause mode compacts through ctx.compact but does not inject a resume message", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "pause" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.ctx.compact).toHaveBeenCalledTimes(1);
    expect(rig.runtime.compactInFlight).toBe(true);
    const options = rig.ctx.compact.mock.calls[0]![0];
    options.onComplete();
    expect(rig.runtime.compactInFlight).toBe(false);
    expect(rig.pi.sendMessage).not.toHaveBeenCalled();
  });

  it("M5: off mode never compacts mid-run (the settle path still works)", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "off" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.ctx.compact).not.toHaveBeenCalled();
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("M6: a failed attempt leaves no draft, clears in-flight state and suspends retries without aborting", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    vi.mocked(buildCompactionResult).mockImplementationOnce(() => {
      throw new Error("provider exploded");
    });
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(false);
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(1);
    expect(rig.ctx.ui.notify.mock.calls.some((c) => c[1] === "error" && String(c[0]).includes("provider exploded"))).toBe(true);
    expect(await rig.turnEnd()).toBeUndefined(); // suspended
  });

  it("M6a: retries once the backoff window has elapsed", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    vi.mocked(buildCompactionResult).mockImplementationOnce(() => {
      throw new Error("transient");
    });
    expect(await rig.turnEnd()).toBeUndefined();
    rig.runtime.midRunCompactionRetry.retryAfter = Date.now() - 1;
    expect(draftOf(await rig.turnEnd())).toBeDefined();
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(0); // success resets the backoff
  });

  it("M7: skips when compaction is already in flight", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    rig.runtime.compactInFlight = true;
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M7a: skips when another operation already aborted the run", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    rig.ctx.signal = AbortSignal.abort();
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(false);
  });

  it("M8: respects compaction:off guard", async () => {
    const rig = triggerRig({ config: { compaction: "off" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M9: respects compaction:manual guard", async () => {
    const rig = triggerRig({ config: { compaction: "manual" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M10: respects compactionEngine:pi-default guard", async () => {
    const rig = triggerRig({ config: { compactionEngine: "pi-default" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M11: LEGACY-BACKWARD: overrideDefaultCompaction:false with no new keys — no mid-run trigger", async () => {
    const rig = triggerRig({ config: { overrideDefaultCompaction: false, compaction: undefined, compactionEngine: undefined } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M12: LEGACY-BACKWARD: noAutoCompact:true with no new keys — no mid-run trigger", async () => {
    const rig = triggerRig({ config: { noAutoCompact: true, overrideDefaultCompaction: true, compaction: undefined, compactionEngine: undefined } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("M13: ignores stale extension ctx at turn_end", async () => {
    const rig = triggerRig();
    rig.runtime.ensureConfig = () => {
      throw new Error(STALE);
    };
    await expect(rig.turnEnd()).resolves.toBeUndefined();
  });

  it("M14: threshold reset — a fresh compaction entry zeroes accumulated tokens, no re-trigger loop", async () => {
    const rig = triggerRig();
    const { b, tail } = withTinyTail();
    rig.setBranch(b.entries);
    rig.agentStart();
    expect(draftOf(await rig.turnEnd())).toBeDefined();
    // pi persists it: a compaction entry that keeps only the tail; the tokens since it are below the threshold
    b.compaction(tail.id);
    expect(rawTokensSinceLastCompaction(b.entries as never)).toBeLessThan(20);
    rig.setBranch(b.entries);
    expect(await rig.turnEnd()).toBeUndefined();
    expect(await rig.turnEnd()).toBeUndefined();
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(0);
  });
});

describe("non-persisted session boundary path (issue #92)", () => {
  it("N1: off + non-persisted compacts at the turn_end boundary at the threshold", async () => {
    const rig = triggerRig({ persisted: false, config: { midRunCompaction: "off" } });
    rig.setBranch(dueBranch());
    expect(draftOf(await rig.turnEnd())).toBeDefined();
    expect(rig.ctx.compact).not.toHaveBeenCalled();
  });

  it("N2: off + non-persisted stays silent below the threshold", async () => {
    const rig = triggerRig({ persisted: false, config: { midRunCompaction: "off" } });
    rig.setBranch(shortBranch());
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.notices).toEqual([]);
  });

  it("N3: pause + non-persisted maps to the draft path (never ctx.compact, which would abort the run)", async () => {
    const rig = triggerRig({ persisted: false, config: { midRunCompaction: "pause" } });
    rig.setBranch(dueBranch());
    expect(draftOf(await rig.turnEnd())).toBeDefined();
    expect(rig.ctx.compact).not.toHaveBeenCalled();
  });

  it("N6: shared gates still apply for non-persisted sessions (manual compaction)", async () => {
    const rig = triggerRig({ persisted: false, config: { compaction: "manual" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
    expect(await rig.settle()).toBeUndefined();
  });

  it("N7: a non-persisted draft emits the info notice", async () => {
    const rig = triggerRig({ persisted: false, config: { midRunCompaction: "off" } });
    rig.setBranch(dueBranch());
    rig.agentStart();
    await rig.turnEnd();
    expect(rig.notices.some((n) => n.level === "info" && n.message.includes("compaction threshold reached"))).toBe(true);
  });

  it("N12: a persisted session in off mode only compacts at the settle boundary", async () => {
    const rig = triggerRig({ persisted: true, config: { midRunCompaction: "off" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
    expect(draftOf(await rig.settle())).toBeDefined();
  });
});

describe("mid-run compaction cancellation resilience", () => {
  it("M15: a cancelled build suspends retries without injecting a continuation or a toast", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    vi.mocked(buildCompactionResult).mockReturnValueOnce({ cancel: true });
    const result = await rig.turnEnd();
    expect(result).toBeUndefined();
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(1);
    expect(rig.runtime.compactInFlight).toBe(false);
    expect(rig.pi.sendMessage).not.toHaveBeenCalled();
    expect(rig.ctx.ui.notify.mock.calls.some((c) => c[1] === "error")).toBe(false); // the builder already said why
  });

  it("M15a: the settle boundary does not immediately retry a cancelled mid-run build", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    rig.agentStart();
    vi.mocked(buildCompactionResult).mockReturnValueOnce({ cancel: true });
    await rig.turnEnd();
    expect(await rig.settle()).toBeUndefined();
    expect(vi.mocked(buildCompactionResult)).toHaveBeenCalledTimes(1);
  });

  it("M16: the suspension clears once pressure drops below the threshold", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    vi.mocked(buildCompactionResult).mockReturnValueOnce({ cancel: true });
    await rig.turnEnd();
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(1);
    rig.setBranch(shortBranch());
    await rig.turnEnd();
    expect(rig.runtime.midRunCompactionRetry).toEqual({ failures: 0, retryAfter: 0 });
  });

  it("M17: pause mode does not resume on cancellation", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "pause" } });
    rig.setBranch(dueBranch());
    await rig.turnEnd();
    rig.ctx.compact.mock.calls[0]![0].onError({ message: "Compaction cancelled" });
    expect(rig.pi.sendMessage).not.toHaveBeenCalled();
    expect(rig.ctx.ui.notify.mock.calls.some((c) => c[1] === "error")).toBe(false);
  });

  it("M18: a pause failure records backoff; completion resets it", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "pause" } });
    rig.setBranch(dueBranch());
    await rig.turnEnd();
    rig.ctx.compact.mock.calls[0]![0].onError({ message: "boom" });
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(1);
    expect(rig.runtime.compactInFlight).toBe(false);
    rig.runtime.midRunCompactionRetry.retryAfter = 0;
    await rig.turnEnd();
    rig.ctx.compact.mock.calls[1]![0].onComplete();
    expect(rig.runtime.midRunCompactionRetry).toEqual({ failures: 0, retryAfter: 0 });
  });
});

describe("mid-run compaction retry math", () => {
  it("doubles the delay per failure and caps at 30 seconds", () => {
    const runtime: any = { midRunCompactionRetry: { failures: 0, retryAfter: 0 } };
    const expectedDelays = [1000, 2000, 4000, 8000, 16000, 30000, 30000];
    for (const expected of expectedDelays) expect(recordMidRunFailure(runtime)).toBe(expected);
    resetMidRunRetry(runtime);
    expect(runtime.midRunCompactionRetry).toEqual({ failures: 0, retryAfter: 0 });
  });
});

describe("Context-window-derived threshold (issue #60)", () => {
  /** A branch holding exactly `tokens` estimated tokens (4 messages, chars/4 each, ceil). */
  const branchOf = (tokens: number) => {
    const per = Math.floor(tokens / 4);
    const lengths = [per * 4, per * 4, per * 4, (tokens - per * 3) * 4];
    const b = BranchBuilder.fromLengths(lengths);
    expect(rawTokensSinceLastCompaction(b.entries as never)).toBe(tokens);
    return b.entries;
  };
  const model = (contextWindow: number) => ({ provider: "test", id: "test", contextWindow });
  const noFixed = { compactAfterTokens: undefined };

  it("compacts above a window-derived ratio threshold (0.5 × 100 = 50)", async () => {
    const rig = triggerRig({ config: { ...noFixed, compactAfterRatio: 0.5 }, model: model(100) });
    rig.setBranch(branchOf(75));
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("fires exactly at the derived threshold (tokens == threshold)", async () => {
    const rig = triggerRig({ config: { ...noFixed, compactAfterRatio: 0.5 }, model: model(100) });
    rig.setBranch(branchOf(50));
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("does not compact below the derived threshold", async () => {
    const rig = triggerRig({ config: { ...noFixed, compactAfterRatio: 0.5 }, model: model(100) });
    rig.setBranch(branchOf(49));
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(false);
  });

  it("compacts above a reserve-derived threshold (100 − 60 = 40)", async () => {
    const rig = triggerRig({ config: { ...noFixed, compactReserveTokens: 60 }, model: model(100) });
    rig.setBranch(branchOf(50));
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("re-derives from the session model window at each evaluation (/model switch)", async () => {
    // Same configured ratio, two evaluations with different model windows: a 100-window model compacts
    // at 50; a 1M-window model's derived threshold (500k) is far above the same 75-token branch.
    const small = triggerRig({ config: { ...noFixed, compactAfterRatio: 0.5 }, model: model(100) });
    small.setBranch(branchOf(75));
    expect(draftOf(await small.settle())).toBeDefined();

    const big = triggerRig({ config: { ...noFixed, compactAfterRatio: 0.5 }, model: model(1_000_000) });
    big.setBranch(branchOf(75));
    expect(await big.settle()).toBeUndefined();
    expect(big.runtime.compactInFlight).toBe(false);
  });

  it("explicit compactAfterTokens beats a configured ratio", async () => {
    const rig = triggerRig({ config: { compactAfterTokens: 3, compactAfterRatio: 0.5 }, model: model(100) });
    rig.setBranch(branchOf(10)); // 10 tokens ≥ explicit 3; < ratio 50
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("an explicit fixed token threshold applies regardless of window", async () => {
    // A literal explicit compactAfterTokens (here 81k, the legacy flat value) wins over any window-derived surface
    // at the resolution level, so a 75-token branch must NOT auto-compact on a tiny-window model.
    const rig = triggerRig({ config: { compactAfterTokens: 81_000 }, model: model(100) });
    rig.setBranch(branchOf(75));
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(false);
  });
});

describe("Eligibility guard (proactive auto-compaction: Nothing to compact / session too small)", () => {
  /** pi's keep-recent budget for the rig session (`pi.getSettings()`). */
  const keepRecent = (tokens: number) => ({ compaction: { keepRecentTokens: tokens } });

  it("skips auto-compaction when the threshold is reached but the session is within keepRecentTokens", async () => {
    const rig = triggerRig({ settings: keepRecent(20_000) });
    rig.setBranch(dueBranch()); // above 20 tokens, far below pi's 20k keep-recent budget
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.compactInFlight).toBe(false);
    expect(vi.mocked(console.warn)).not.toHaveBeenCalled(); // not an error: nothing to compact
  });

  it("resumes auto-compaction after history grows past keepRecentTokens", async () => {
    const rig = triggerRig({ settings: keepRecent(300) });
    const b = new BranchBuilder().exchanges(1, 200);
    rig.setBranch(b.entries); // ~100 tokens: within the budget
    expect(await rig.settle()).toBeUndefined();
    b.exchanges(4, 400); // now well past it
    rig.setBranch(b.entries);
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("respects the effective configured keepRecentTokens (model override), not a hardcoded 20k", async () => {
    const settings = { compaction: { keepRecentTokens: 20_000, modelOverrides: { "faux/m": { keepRecentTokens: 1 } } } };
    const rig = triggerRig({ settings });
    rig.setBranch(dueBranch());
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("mid-run mode (resume): skips the draft when the threshold is reached but the session is ineligible", async () => {
    const rig = triggerRig({ settings: keepRecent(20_000), config: { midRunCompaction: "resume" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
  });

  it("mid-run mode (pause): skips ctx.compact when the threshold is reached but the session is ineligible", async () => {
    const rig = triggerRig({ settings: keepRecent(20_000), config: { midRunCompaction: "pause" } });
    rig.setBranch(dueBranch());
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.ctx.compact).not.toHaveBeenCalled();
    expect(rig.runtime.compactInFlight).toBe(false);
  });

  it("genuine compaction errors remain visible when an eligible compaction fails", async () => {
    const rig = triggerRig();
    rig.setBranch(dueBranch());
    vi.mocked(buildCompactionResult).mockImplementationOnce(() => {
      throw new Error("summarizer unavailable");
    });
    expect(await rig.settle()).toBeUndefined();
    expect(rig.ctx.ui.notify.mock.calls.some((c) => c[1] === "error" && String(c[0]).includes("summarizer unavailable"))).toBe(true);
  });

  it("a branch ending with a compaction (nothing new to summarize) is not eligible", async () => {
    const rig = triggerRig();
    const b = new BranchBuilder().exchanges(4);
    b.compaction(b.entries[0]!.id);
    rig.setBranch(b.entries);
    expect(await rig.settle()).toBeUndefined();
  });
});
