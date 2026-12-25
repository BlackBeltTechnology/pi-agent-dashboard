// Part of the pi-blackhole fork; not upstream code.
/**
 * Gates of the boundary compaction consumer (design B5, tasks 4.5–4.7, 4.9–4.12, 4.14; E5–E7, E9–E12,
 * E14): which boundaries return a compaction draft and which do not. Each negative case has a positive
 * control on the same branch, so the gate (not the fixture) is what suppressed the draft.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCompactionResult } from "../hooks/before-compact.js";
import { BranchBuilder, draftOf, triggerRig } from "./helpers/trigger-rig.js";

// The builder passes through; E14 stubs one call.
vi.mock("../hooks/before-compact.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../hooks/before-compact.js")>();
  return { ...actual, buildCompactionResult: vi.fn(actual.buildCompactionResult) };
});

let warn: { mock: { calls: unknown[][] } };
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** Four exchanges: well above `compactAfterTokens: 20`, compactable with the rig's tiny `keepRecentTokens`. */
const longBranch = () => new BranchBuilder().exchanges(4);

describe("positive control", () => {
  it("a turn_end above the threshold returns the entries it received plus one compaction draft, and never sets continue", async () => {
    const rig = triggerRig();
    rig.setBranch(longBranch().entries);
    const pending = { type: "custom", customType: "x", data: {} };
    const result = await rig.turnEnd({ entries: [pending] });
    expect(result.entries).toHaveLength(2);
    expect(result.entries[0]).toBe(pending);
    const draft = draftOf(result)!;
    expect(draft.summary.length).toBeGreaterThan(0);
    expect(draft.details["context-manager.boundary"]).toBe(true);
    expect(draft.details.compactor).toBe("blackhole");
    expect("continue" in result).toBe(false);
  });
});

describe("E5/E6: no compaction over an unpaired trailing tool call", () => {
  /** A branch ending with an assistant tool call; `results` = whether its tool result is present. */
  const callBranch = (results: boolean, trailingCustom = false) => {
    const b = new BranchBuilder().exchanges(3);
    b.user("run it");
    b.assistant("calling", ["call-1"]);
    if (results) b.toolResult("call-1", "done");
    if (trailingCustom) b.custom("note");
    return b;
  };

  it("E5: contextMessages ending with a tool call without a result → no draft (control: with the result → draft)", async () => {
    const rig = triggerRig();
    rig.setBranch(callBranch(false).entries);
    expect(await rig.turnEnd()).toBeUndefined();
    rig.setBranch(callBranch(true).entries);
    expect(draftOf(await rig.turnEnd())).toBeDefined();
  });

  it("E6: a custom entry after the unpaired tool call does not hide it", async () => {
    const rig = triggerRig();
    rig.setBranch(callBranch(false, true).entries);
    expect(await rig.turnEnd()).toBeUndefined();
    rig.setBranch(callBranch(true, true).entries);
    expect(draftOf(await rig.turnEnd())).toBeDefined();
  });
});

describe("E7: none at a boundary directly after a compacting one", () => {
  it("resume: the turn after a persisted compaction returns no draft even above the threshold; the one after that may", async () => {
    const rig = triggerRig();
    const b = longBranch();
    rig.setBranch(b.entries);
    rig.agentStart();
    expect(draftOf(await rig.turnEnd())).toBeDefined(); // turn N compacts

    // pi persisted the draft; the context is still above the threshold at turn N+1
    const keep = b.entries[b.entries.length - 1]!;
    b.compaction(keep.id);
    b.exchanges(4);
    rig.setBranch(b.entries);
    expect(await rig.turnEnd()).toBeUndefined(); // N+1: directly after the compacting boundary
    expect(draftOf(await rig.turnEnd())).toBeDefined(); // N+2: nothing new since, still above the threshold
  });
});

describe("E9: a draft pi did not persist suppresses nothing", () => {
  it("the final turn_end drafted but nothing was persisted: agent_before_settle returns a draft", async () => {
    const rig = triggerRig();
    rig.setBranch(longBranch().entries);
    rig.agentStart();
    expect(draftOf(await rig.turnEnd())).toBeDefined();
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("whereas a persisted compaction in the run suppresses the settle draft (control)", async () => {
    const rig = triggerRig();
    const b = longBranch();
    rig.setBranch(b.entries);
    rig.agentStart();
    const keep = b.entries[b.entries.length - 1]!;
    b.compaction(keep.id);
    b.exchanges(4);
    rig.setBranch(b.entries);
    expect(await rig.settle()).toBeUndefined();
  });

  it("a ctx.compact() the fork called (pause, persisted) suppresses the settle draft even before it is persisted", async () => {
    const rig = triggerRig({ config: { midRunCompaction: "pause" } });
    rig.setBranch(longBranch().entries);
    rig.agentStart();
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.ctx.compact).toHaveBeenCalledTimes(1);
    rig.runtime.compactInFlight = false; // the compaction finished
    expect(await rig.settle()).toBeUndefined();
  });
});

describe("E10: another extension's compaction draft", () => {
  it("returns no draft of its own and leaves the incoming entries alone", async () => {
    const rig = triggerRig();
    rig.setBranch(longBranch().entries);
    rig.agentStart();
    const theirs = { type: "compaction", summary: "theirs", firstKeptEntryId: null };
    const incoming = [theirs];
    const result = await rig.settle({ entries: incoming });
    expect(result?.entries ?? incoming).toEqual([theirs]);
    expect(result).toBeUndefined();
    expect(draftOf(await rig.settle())).toBeDefined(); // control: without theirs
  });
});

describe("E11: an undefined preparation", () => {
  it("a branch ending with a compaction has nothing to summarize → no draft", async () => {
    const rig = triggerRig();
    const b = longBranch();
    b.compaction(b.entries[0]!.id); // keeps everything from the first entry: the tokens since it are above the threshold
    rig.setBranch(b.entries);
    rig.agentStart();
    expect(await rig.settle()).toBeUndefined();
  });
});

describe("E12: invalid pi compaction settings", () => {
  const invalid = { compaction: { modelOverrides: { "faux/m": { keepRecentTokens: -1 } } } };

  it("no draft and one [context-manager] warning containing invalid_settings per session", async () => {
    const rig = triggerRig({ settings: invalid });
    rig.setBranch(longBranch().entries);
    rig.agentStart();
    expect(await rig.settle()).toBeUndefined();
    expect(await rig.turnEnd()).toBeUndefined();
    const warnings = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[context-manager]"));
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain("invalid_settings");
  });
});

describe("E14: the builder cancels", () => {
  it("{ cancel: true } → no draft, the run continues; the retry backoff is armed", async () => {
    const rig = triggerRig();
    rig.setBranch(longBranch().entries);
    rig.agentStart();
    vi.mocked(buildCompactionResult).mockReturnValueOnce({ cancel: true });
    expect(await rig.turnEnd()).toBeUndefined();
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(1);
    expect(await rig.turnEnd()).toBeUndefined(); // backed off
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith("[context-manager]"))).toHaveLength(0); // a cancel is not an error
  });
});

describe("mode and persistence", () => {
  const cases: { name: string; config: Record<string, unknown>; persisted: boolean; turnEnd: "draft" | "compact" | "none"; settle: "draft" | "none" }[] = [
    { name: "off, persisted", config: { midRunCompaction: "off" }, persisted: true, turnEnd: "none", settle: "draft" },
    { name: "resume, persisted", config: { midRunCompaction: "resume" }, persisted: true, turnEnd: "draft", settle: "draft" },
    { name: "pause, persisted", config: { midRunCompaction: "pause" }, persisted: true, turnEnd: "compact", settle: "draft" },
    { name: "off, non-persisted", config: { midRunCompaction: "off" }, persisted: false, turnEnd: "draft", settle: "draft" },
    { name: "pause, non-persisted", config: { midRunCompaction: "pause" }, persisted: false, turnEnd: "draft", settle: "draft" },
  ];
  for (const c of cases) {
    it(`${c.name}: turn_end → ${c.turnEnd}, agent_before_settle → ${c.settle}`, async () => {
      const turn = triggerRig({ config: c.config, persisted: c.persisted });
      turn.setBranch(longBranch().entries);
      turn.agentStart();
      const r = await turn.turnEnd();
      expect(draftOf(r) !== undefined).toBe(c.turnEnd === "draft");
      expect(turn.ctx.compact).toHaveBeenCalledTimes(c.turnEnd === "compact" ? 1 : 0);

      const settle = triggerRig({ config: c.config, persisted: c.persisted });
      settle.setBranch(longBranch().entries);
      settle.agentStart();
      expect(draftOf(await settle.settle()) !== undefined).toBe(c.settle === "draft");
      expect(settle.ctx.compact).not.toHaveBeenCalled();
    });
  }
});

describe("other gates", () => {
  it("below the threshold: nothing, and the backoff clears", async () => {
    const rig = triggerRig({ config: { compactAfterTokens: 1_000_000 } });
    rig.setBranch(longBranch().entries);
    rig.runtime.midRunCompactionRetry = { failures: 2, retryAfter: 0 };
    expect(await rig.settle()).toBeUndefined();
    expect(rig.runtime.midRunCompactionRetry.failures).toBe(0);
  });

  it.each([
    ["compaction manual", { compaction: "manual" }],
    ["compaction off", { compaction: "off" }],
    ["compactionEngine pi-default", { compactionEngine: "pi-default" }],
    ["skipForProviders", { skipForProviders: ["faux"] }],
  ])("%s: no draft", async (_name, config) => {
    const rig = triggerRig({ config });
    rig.setBranch(longBranch().entries);
    expect(await rig.settle()).toBeUndefined();
  });

  it("a compaction in flight, an aborted run, and an active retry backoff each suppress the draft", async () => {
    const rig = triggerRig();
    rig.setBranch(longBranch().entries);
    rig.runtime.compactInFlight = true;
    expect(await rig.settle()).toBeUndefined();
    rig.runtime.compactInFlight = false;
    rig.ctx.signal = AbortSignal.abort();
    expect(await rig.settle()).toBeUndefined();
    rig.ctx.signal = undefined;
    rig.runtime.midRunCompactionRetry = { failures: 1, retryAfter: Date.now() + 60_000 };
    expect(await rig.settle()).toBeUndefined();
    rig.runtime.midRunCompactionRetry = { failures: 0, retryAfter: 0 };
    expect(draftOf(await rig.settle())).toBeDefined();
  });

  it("a final assistant error pi will retry does not compact at the settle boundary", async () => {
    const rig = triggerRig();
    const b = longBranch();
    rig.setBranch(b.entries);
    const failed = { role: "assistant", content: [], stopReason: "error", errorMessage: "503 service unavailable" };
    expect(await rig.settle({ context: { contextMessages: [...b.messages(), failed], canContinue: true } })).toBeUndefined();
  });
});

describe("the token estimate without provider usage (adopt-pi-blackhole-0-6 #E9)", () => {
  /** pi's persisted system prompt (~5,000 tokens) in front of a small exchange (~100 tokens). */
  const withSystemPrompt = (role: "system" | "user") => {
    const b = new BranchBuilder();
    const text = "s".repeat(20_000);
    const prompt = b.user(text);
    prompt.message = role === "system" ? { role, content: "", sections: { base: text }, timestamp: 0 } : prompt.message;
    return b.exchanges(2, 40).entries;
  };

  it("excludes `role: \"system\"` entries: only a conversation of the same size reaches the threshold", async () => {
    const rig = triggerRig({ config: { compactAfterTokens: 1_000 } });
    rig.agentStart();
    rig.setBranch(withSystemPrompt("system"));
    expect(draftOf(await rig.settle())).toBeUndefined();
    rig.setBranch(withSystemPrompt("user")); // control: the same size as conversation does compact
    expect(draftOf(await rig.settle())).toBeDefined();
  });
});
