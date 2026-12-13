/**
 * Consolidated pure event-reducer satellite tests (merged from 6 tiny files).
 */
import { disableFixturePlugin, FIXTURE_PLUGIN_ID, FIXTURE_TOOL, fixtureOf, registerFixtureSlice } from "../../test-support/fixture-plugin-slice.js";
import { createInitialState, finalizeBackfillSegment, hasLaterAssistantInference, reduceEvent, seedRunningToolCall, type SessionState, TOOL_STOPPED_SENTINEL_BODY } from "../chat/event-reducer.js";
import { registerCustomEntryProjector, setSessionReducerEnabledSet } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionReducersForTests, fixtureToolRowFinalizer } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import { type DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("event-reducer-usage-kind", () => {
/**
 * Turn bookkeeping (`TurnStat`, `turnIndex`, `turnCount`) runs only for
 * turn-kind `stats_update`; totals (cache included) run for every kind.
 * Harness: event-reducer.test.ts.
 *
 * test-plan #E19. See change: count-non-message-usage.
 */

const ev = (eventType: string, data: Record<string, unknown>): DashboardEvent =>
  ({ eventType, timestamp: 1, data }) as DashboardEvent;

function withUserMessage(): SessionState {
  return reduceEvent(createInitialState(), ev("message_start", { message: { role: "user", content: "hello" } }));
}

describe("#E19 reducer: turn bookkeeping only for turn kind", () => {
  it("non-turn usage adds cache/totals, leaves turn state untouched; a later turn-kind event does the bookkeeping", () => {
    const s0 = withUserMessage();
    const lastUser = (s: SessionState) => s.messages.findLast((m) => m.role === "user");
    expect(lastUser(s0)?.turnIndex).toBeUndefined();

    const s1 = reduceEvent(
      s0,
      ev("stats_update", {
        usageKind: "usage:cache_warm",
        tokensIn: 0,
        tokensOut: 0,
        cost: 0.015,
        turnUsage: { input: 0, output: 0, cacheRead: 50000, cacheWrite: 0 },
      }),
    );
    expect(s1.cacheRead).toBe(s0.cacheRead + 50000);
    expect(s1.cost).toBeCloseTo(s0.cost + 0.015, 10);
    expect(s1.turnStats).toEqual(s0.turnStats);
    expect(s1.turnCount).toBe(s0.turnCount);
    expect(lastUser(s1)?.turnIndex).toBeUndefined();

    const s2 = reduceEvent(
      s1,
      ev("stats_update", {
        tokensIn: 100,
        tokensOut: 10,
        cost: 0.001,
        turnUsage: { input: 100, output: 10, cacheRead: 1, cacheWrite: 2 },
      }),
    );
    expect(s2.turnStats).toHaveLength(s1.turnStats.length + 1);
    expect(s2.turnCount).toBe(s1.turnCount + 1);
    expect(lastUser(s2)?.turnIndex).toBe(s1.turnCount);
    expect(s2.turnStats[s2.turnStats.length - 1].turnIndex).toBe(s1.turnCount);
    expect(s2.cacheRead).toBe(s1.cacheRead + 1);
  });

  it("explicit usageKind \"turn\" is turn kind", () => {
    const s0 = withUserMessage();
    const s1 = reduceEvent(
      s0,
      ev("stats_update", { usageKind: "turn", tokensIn: 1, turnUsage: { input: 1, output: 0, cacheRead: 0, cacheWrite: 0 } }),
    );
    expect(s1.turnStats).toHaveLength(s0.turnStats.length + 1);
    expect(s1.turnCount).toBe(s0.turnCount + 1);
  });

  it.each(["tool", "compaction", "branch_summary", "usage:future_kind"])("%s never appends a TurnStat", (usageKind) => {
    const s0 = withUserMessage();
    const s1 = reduceEvent(
      s0,
      ev("stats_update", { usageKind, tokensIn: 5, turnUsage: { input: 5, output: 0, cacheRead: 0, cacheWrite: 3 } }),
    );
    expect(s1.turnStats).toEqual(s0.turnStats);
    expect(s1.turnCount).toBe(s0.turnCount);
    expect(s1.tokensIn).toBe(s0.tokensIn + 5);
    expect(s1.cacheWrite).toBe(s0.cacheWrite + 3);
  });
});
});

describe("event-reducer.custom-entry-projector", () => {
/**
 * Custom-entry body projectors (design D14): a plugin's pure `project(content)`
 * runs BEFORE extract+truncate, on both custom arms, live and replay.
 * See change: externalize-flows-and-subagents (test-plan E38–E40).
 */


const apply = (events: DashboardEvent[]): SessionState => events.reduce((s, e) => reduceEvent(s, e), createInitialState());
const entry = (customType: string, data: unknown): DashboardEvent => ({ eventType: "custom_entry", timestamp: 1, data: { customType, data, entryId: "e1" } });
const message = (customType: string, content: unknown): DashboardEvent => ({
  eventType: "message_end",
  timestamp: 1,
  data: { message: { role: "custom", customType, content } },
});
const bodies = (s: SessionState) => s.messages.filter((m) => m.role === "custom").map((m) => m.content);

const big = { id: "bg-1", status: "completed", result: "ok", details: Array.from({ length: 300 }, (_, i) => ({ line: i })) };
const dropDetails = (c: unknown) => {
  const { details: _d, ...rest } = c as Record<string, unknown>;
  return rest;
};

beforeEach(() => __resetSessionReducersForTests());
afterEach(() => {
  __resetSessionReducersForTests();
  vi.restoreAllMocks();
});

describe("custom entry projector", () => {
  it("projects custom_entry body before truncation (head survives)", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: dropDetails });
    const [body] = bodies(apply([entry("x:run", big)]));
    expect(JSON.parse(body as string)).toEqual({ id: "bg-1", status: "completed", result: "ok" });
  });

  it("projects the message_end custom arm identically (live == replay)", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: dropDetails });
    const a = bodies(apply([entry("x:run", big)]));
    const b = bodies(apply([message("x:run", big)]));
    expect(JSON.parse(b[0] as string)).toEqual({ id: "bg-1", status: "completed", result: "ok" });
    expect(b).toEqual(a);
  });

  it("without a projector the head is tail-truncated away (baseline)", () => {
    const [body] = bodies(apply([entry("x:run", big)]));
    expect(() => JSON.parse(body as string)).toThrow();
  });

  it("only the matching customType is projected", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: () => "projected" });
    expect(bodies(apply([entry("y:other", "raw")]))).toEqual(["raw"]);
  });

  it("a throwing projector falls back to raw content and warns once per (plugin, type)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    registerCustomEntryProjector("p", {
      customType: "x:run",
      project: () => {
        throw new Error("boom");
      },
    });
    const out = bodies(apply([entry("x:run", "raw-1"), entry("x:run", "raw-2"), message("x:run", "raw-3")]));
    expect(out).toEqual(["raw-1", "raw-2", "raw-3"]);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("a disabled plugin's projector is ignored", () => {
    registerCustomEntryProjector("p", { customType: "x:run", project: () => "projected" });
    setSessionReducerEnabledSet(new Set(["other"]));
    expect(bodies(apply([entry("x:run", "raw")]))).toEqual(["raw"]);
  });
});
});

describe("event-reducer.finalizer-by-owned-type", () => {
/**
 * Test-plan #E38 (dashboard-plugin-loader: finalizer by owned type).
 *
 * A session event without a `toolName` (`fixture_ended`) is settled by the finalizer of the
 * plugin that OWNS the type — core names no tool. Plugin enabled: its `onSessionEvent` runs.
 * Plugin disabled: the type falls into the absent-owner group row and no plugin state slot appears.
 *
 * Drives the FIXTURE plugin (`dashboard-plugin-runtime/test-support`), not a first-party one.
 * See change: move-subagents-to-plugin (D8, task 9.10); externalize-flows-and-subagents (task 5.2).
 */


const completed: DashboardEvent = {
  eventType: "fixture_ended",
  timestamp: 10,
  data: { id: "a1" },
};

describe("finalizer lookup by owned event type (E38)", () => {
  beforeEach(() => registerFixtureSlice());
  afterEach(() => {
    vi.restoreAllMocks();
    registerFixtureSlice();
  });

  it("plugin enabled: the owner's onSessionEvent is called and writes its slot", () => {
    const spy = vi.spyOn(fixtureToolRowFinalizer, "onSessionEvent");
    const next = reduceEvent(createInitialState(), completed);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][1]).toMatchObject({ eventType: "fixture_ended" });
    expect(next.pluginState.has(FIXTURE_PLUGIN_ID)).toBe(true);
    expect(next.messages.filter((m) => m.ownedGroup)).toHaveLength(0);
  });

  it("plugin disabled: absent-owner group row, finalizer not called, no slot change", () => {
    const spy = vi.spyOn(fixtureToolRowFinalizer, "onSessionEvent");
    disableFixturePlugin();
    const before = createInitialState();
    const next = reduceEvent(before, completed);
    expect(spy).not.toHaveBeenCalled();
    expect(next.pluginState).toBe(before.pluginState);
    expect(next.pluginState.size).toBe(0);
    const groups = next.messages.filter((m) => m.role === "rawEvent" && m.ownedGroup);
    expect(groups.map((m) => [m.toolName, m.ownedGroup?.ownerId])).toEqual([["fixture_ended", "fixture"]]);
  });
});
});

describe("event-reducer.no-subagent-writers", () => {
/**
 * @structural-pin the plugin-core boundary: every subagent-state writer lives in the subagents plugin, so the
 * core reducer's source must hold no `subagents.set(` / `setSubagentState(` (spec `subagents-plugin-state`, E46).
 * Core copy of the guard that also sits in the plugin's moved `event-reducer.subagent-stream.test.ts`.
 * See change: externalize-flows-and-subagents (task 5.2).
 */

describe("core reducer holds no subagent-state writer (E46)", () => {
  it("the core reducer source has no `subagents.set(` writer", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../chat/event-reducer.ts"), "utf8");
    expect(src).not.toMatch(/subagents\.set\(/);
    expect(src).not.toMatch(/setSubagentState\(/);
  });
});
});

describe("event-reducer.revive-elided", () => {
/**
 * A long-running tool whose `tool_execution_start` lands in a lazy BACKFILL
 * segment (tail-only replay after restart/reload) must not be stuck at
 * "result not loaded": a server-reported open call stays running through the
 * splice, and a live top-level tick revives an elided row.
 *
 * Promoted from the spike (commit 4dd743584) and extended with test-plan
 * scenarios F1–F7 (core). The fixture plugin is registered by the vitest setup file
 * (`test-support/fixture-plugin-slice.ts`); F8/F9 (the real Agent finalizer) live in
 * `packages/subagents-plugin/src/__tests__/event-reducer.revive-elided.test.ts`.
 * See change: externalize-flows-and-subagents (task 5.2).
 * See change: fix-backfill-elides-live-tools (D2, D3).
 */

const evt = (eventType: string, data: Record<string, unknown> = {}, ts = 1000): DashboardEvent =>
  ({ eventType, timestamp: ts, data }) as DashboardEvent;
const fold = (events: DashboardEvent[], from: SessionState = createInitialState()) =>
  events.reduce((s, e) => reduceEvent(s, e), from);

const assistantStart = () => evt("message_start", { message: { role: "assistant", content: [] } });
const toolStart = (id: string, toolName = "FixtureTool", ts = 1000) =>
  evt("tool_execution_start", { toolCallId: id, toolName, args: { description: `apply ${id}` } }, ts);
const agentTick = (id: string, details: Record<string, unknown> = { agentId: `a-${id}`, status: "running" }, ts = 5000) =>
  evt(
    "tool_execution_update",
    { toolCallId: id, toolName: "FixtureTool", partialResult: { content: [{ type: "text", text: "working" }], details } },
    ts,
  );
const realEnd = (id: string, toolName = "FixtureTool") =>
  evt("tool_execution_end", { toolCallId: id, toolName, isError: false, result: "done" }, 9000);
const sessionEndedHeal = (id: string) =>
  evt("tool_execution_end", {
    toolCallId: id,
    toolName: "FixtureTool",
    isError: true,
    result: "parent session ended",
    healedBy: "session_ended",
  });

/** Mirror of the `useMessageHandler` `history_backfill_result` splice (gap row omitted). */
function splice(current: SessionState, backfill: DashboardEvent[], openToolCallIds?: ReadonlySet<string>): SessionState {
  const seg = fold(backfill);
  const spliced = finalizeBackfillSegment(seg.messages, openToolCallIds);
  let toolCalls = current.toolCalls;
  for (const row of spliced) {
    if (row.toolStatus === "running" && row.toolCallId && openToolCallIds?.has(row.toolCallId)) {
      toolCalls = seedRunningToolCall(toolCalls, row, current.assistantInferenceSeq, backfill[0]?.timestamp);
    }
  }
  return { ...current, messages: [...spliced, ...current.messages], toolCalls };
}

const row = (s: SessionState, id: string) => s.messages.find((m) => m.toolCallId === id);

/** Live tail newer than the Agent start, with `n` assistant inferences already seen. */
const tail = (inferences = 0) =>
  fold([
    ...Array.from({ length: inferences }, assistantStart),
    evt("message_start", { message: { role: "user", content: [{ type: "text", text: "later" }] } }),
  ]);

describe("backfill elides a still-running tool (spike reproduction)", () => {
  it("without an open report the splice stamps the row elided", () => {
    const s = splice(tail(), [toolStart("t1")]);
    expect(row(s, "t1")?.toolStatus).toBe("elided");
  });

  it("a live tick revives an elided row and re-seats the toolCalls entry", () => {
    let s = splice(tail(), [toolStart("t1")]);
    s = reduceEvent(s, agentTick("t1"));
    expect(row(s, "t1")?.toolStatus).toBe("running");
    expect(s.toolCalls.get("t1")?.status).toBe("running");
  });

  it("an id the server reports open is never elided", () => {
    const s = splice(tail(), [toolStart("t1"), toolStart("t2")], new Set(["t1"]));
    expect(row(s, "t1")?.toolStatus).toBe("running");
    expect(row(s, "t2")?.toolStatus).toBe("elided");
  });
});

describe("reviveElidedRow on a top-level tool_execution_update (F1–F7)", () => {
  /** A spliced elided Agent row carrying stale heal-settled details. */
  function elidedAgent(inferences = 3): SessionState {
    const s = splice(tail(inferences), [toolStart("r", "FixtureTool", 1000)]);
    return {
      ...s,
      messages: s.messages.map((m) =>
        m.toolCallId === "r" ? { ...m, toolDetails: { status: "completed", healedBy: "turn_settled", resultMissing: true } } : m,
      ),
    };
  }

  it("F1: a structured tick revives the row, clears heal keys and seeds a complete entry", () => {
    const before = elidedAgent(3);
    expect(row(before, "r")?.toolStatus).toBe("elided");
    expect(before.assistantInferenceSeq).toBe(3);
    const s = reduceEvent(before, agentTick("r", { status: "running" }));
    expect(row(s, "r")?.toolStatus).toBe("running");
    expect(row(s, "r")?.toolDetails?.status).toBe("running");
    expect(row(s, "r")?.toolDetails).not.toHaveProperty("healedBy");
    expect(s.toolCalls.get("r")).toMatchObject({ status: "running", startedAt: 1000, emittedAtInferenceSeq: 3 });
  });

  it("F2: a tick without partialResult, or with a plain string, revives and seeds", () => {
    for (const partialResult of [undefined, "line of output"]) {
      const base = splice(tail(), [toolStart("b", "Bash")]);
      expect(row(base, "b")?.toolStatus).toBe("elided");
      const s = reduceEvent(base, evt("tool_execution_update", { toolCallId: "b", toolName: "Bash", partialResult }));
      expect(row(s, "b")?.toolStatus, String(partialResult)).toBe("running");
      expect(s.toolCalls.get("b")?.status, String(partialResult)).toBe("running");
    }
  });

  it("F3: a nested update naming the elided root never revives it", () => {
    const base = splice(tail(), [toolStart("r", "FixtureTool")]);
    const s = reduceEvent(
      base,
      evt("tool_execution_update", { toolCallId: "child", toolName: "Bash", parentToolCallId: "r", partialResult: "x" }),
    );
    expect(row(s, "r")?.toolStatus).toBe("elided");
    expect(s.toolCalls.has("r")).toBe(false);
  });

  it("F4: a real end completes a revived row", () => {
    let s = reduceEvent(elidedAgent(), agentTick("r", { status: "running" }));
    s = reduceEvent(s, realEnd("r"));
    expect(row(s, "r")?.toolStatus).toBe("complete");
    expect(row(s, "r")?.result).toBe("done");
  });

  it("F5: a session_ended heal closes both a revived row and a splice-kept row", () => {
    let s = splice(tail(), [toolStart("rev", "Bash"), toolStart("kept", "Bash")], new Set(["kept"]));
    expect(row(s, "kept")?.toolStatus).toBe("running");
    s = reduceEvent(s, evt("tool_execution_update", { toolCallId: "rev", toolName: "Bash" }));
    s = reduceEvent(s, sessionEndedHeal("rev"));
    s = reduceEvent(s, sessionEndedHeal("kept"));
    expect(row(s, "rev")?.toolStatus).toBe("error");
    expect(row(s, "kept")?.toolStatus).toBe("error");
  });

  it("F6: only an inference AFTER the revive makes the call supersedable", () => {
    const s = reduceEvent(elidedAgent(3), agentTick("r", { status: "running" }));
    expect(s.toolCalls.get("r")?.emittedAtInferenceSeq).toBe(3);
    expect(hasLaterAssistantInference(s, "r")).toBe(false);
    expect(hasLaterAssistantInference(reduceEvent(s, assistantStart()), "r")).toBe(true);
  });

  it("F7: a late tick never revives a row completed by a real end", () => {
    let s = fold([toolStart("c", "Bash"), realEnd("c", "Bash")]);
    s = reduceEvent(s, evt("tool_execution_update", { toolCallId: "c", toolName: "Bash", partialResult: "late" }));
    expect(row(s, "c")?.toolStatus).toBe("complete");
  });
});

describe("seedRunningToolCall", () => {
  const keptRow = { id: "tool-c1", role: "toolResult", content: "FixtureTool", toolName: "FixtureTool", toolCallId: "c1", toolStatus: "running", timestamp: 9, startedAt: 9 } as SessionState["messages"][number];

  it("leaves an existing RUNNING entry untouched (same Map)", () => {
    const map = new Map([["c1", { toolCallId: "c1", toolName: "FixtureTool", status: "running" as const, startedAt: 5, emittedAtInferenceSeq: 1 }]]);
    expect(seedRunningToolCall(map, keptRow, 4)).toBe(map);
  });

  it("restores a TERMINAL entry the server reports open to running, refreshing only its inference stamp", () => {
    const map = new Map([["c1", { toolCallId: "c1", toolName: "FixtureTool", status: "complete" as const, startedAt: 5, emittedAtInferenceSeq: 1 }]]);
    const out = seedRunningToolCall(map, keptRow, 4);
    expect(out).not.toBe(map);
    expect(out.get("c1")).toMatchObject({ status: "running", startedAt: 5, emittedAtInferenceSeq: 4 });
    expect(map.get("c1")?.status).toBe("complete");
  });
});
});

describe("event-reducer.session-ended-heal.fixture", () => {
/**
 * Core heals stay in core with the owning plugin DISABLED (test-plan #X4, same three scenarios as the
 * plugin's `event-reducer.session-ended-heal.test.ts` "plugin disabled" block, driven by the FIXTURE
 * plugin): the server-synthesized end still stops the tool row, the neutral settle heal still runs, a live tick
 * still reopens the row — the plugin's `pluginState` slot is never written, and an owned event folds into the
 * owned group row. The full real-plugin heal suite moved to `packages/subagents-plugin/src/__tests__/`.
 * See change: decouple-plugins-from-core (design D5 items 8-9); externalize-flows-and-subagents (task 5.2).
 */

const apply = (events: DashboardEvent[], from: SessionState = createInitialState()): SessionState =>
  events.reduce((s, e) => reduceEvent(s, e), from);

const asstStart = (t: number): DashboardEvent => ({
  eventType: "message_start",
  timestamp: t,
  data: { message: { role: "assistant", content: [] } },
});
const toolStart = (t: number, id: string): DashboardEvent => ({
  eventType: "tool_execution_start",
  timestamp: t,
  data: { toolCallId: id, toolName: FIXTURE_TOOL, args: {} },
});
/** Exactly what `synthesizeSessionEndedEnd` puts on the wire. */
const healEnd = (t: number, id: string, runId?: string): DashboardEvent => ({
  eventType: "tool_execution_end",
  timestamp: t,
  data: {
    toolCallId: id,
    toolName: FIXTURE_TOOL,
    isError: true,
    result: "parent session ended",
    healedBy: "session_ended",
    ...(runId ? { details: { agentId: runId } } : {}),
  },
});
const healOwnedFail = (t: number, id: string): DashboardEvent => ({
  eventType: "fixture_ended",
  timestamp: t,
  data: { id, error: "parent session ended", healedBy: "session_ended" },
});
const liveTick = (t: number, id: string, runId: string): DashboardEvent => ({
  eventType: "tool_execution_update",
  timestamp: t,
  data: {
    toolCallId: id,
    partialResult: {
      content: [{ type: "text", text: "(running…)" }],
      details: { agentId: runId, description: "probe", status: "running", toolUses: 5 },
    },
  },
});

describe("session_ended heal — owning plugin disabled (test-plan #X4, fixture)", () => {
  afterEach(() => {
    registerFixtureSlice();
  });

  it("tool card heals without the plugin; an owned event folds into the group row", () => {
    disableFixturePlugin();
    const before = apply([asstStart(1), toolStart(2, "A"), liveTick(3, "A", "ag-1")]);
    const slotBefore = fixtureOf(before);
    const s = apply([healEnd(4, "A", "ag-1"), healOwnedFail(5, "ag-1")], before);

    const row = s.messages.findLast((m) => m.toolCallId === "A");
    expect(row?.toolStatus).toBe("error");
    expect(row?.result).toBe("parent session ended");
    expect(s.toolCalls.get("A")?.status).toBe("error");
    expect(s.pluginState.has("fixture")).toBe(false);
    expect(fixtureOf(s).size).toBe(slotBefore.size);
    const group = s.messages.find((m) => (m as { ownedGroup?: unknown }).ownedGroup);
    expect(group).toMatchObject({ role: "rawEvent", toolName: "fixture_ended", ownedGroup: { ownerId: "fixture", count: 1 } });
  });

  it("a live tick on a session_ended row reopens the row and leaves the plugin slot untouched", () => {
    disableFixturePlugin();
    const healed = apply([asstStart(1), toolStart(2, "A"), healEnd(3, "A", "ag-1")]);
    const s = reduceEvent(healed, liveTick(10, "A", "ag-1"));
    const row = s.messages.findLast((m) => m.toolCallId === "A");
    expect(row?.toolStatus).toBe("running");
    expect(row?.toolDetails?.healedBy).toBeUndefined();
    expect(row?.duration).toBeUndefined();
    expect(s.toolCalls.get("A")?.status).toBe("running");
    expect(s.pluginState).toBe(healed.pluginState);
  });

  it("a running tool row at turn settle gets the neutral sentinel body", () => {
    disableFixturePlugin();
    const s = apply([
      asstStart(1),
      toolStart(2, "A"),
      liveTick(3, "A", "ag-1"),
      { eventType: "agent_settled", timestamp: 4, data: {} },
    ]);
    const row = s.messages.findLast((m) => m.toolCallId === "A");
    expect(row?.toolStatus).toBe("complete");
    expect(row?.result).toBe(TOOL_STOPPED_SENTINEL_BODY);
    expect(row?.toolDetails?.resultMissing).toBe(true);
    expect(row?.toolDetails?.healedBy).toBe("turn_settled");
    expect(fixtureOf(s).size).toBe(0);
  });
});
});
