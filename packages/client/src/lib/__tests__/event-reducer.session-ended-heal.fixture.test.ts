/**
 * Core heals stay in core with the owning plugin DISABLED (test-plan #X4, same three scenarios as the
 * plugin's `event-reducer.session-ended-heal.test.ts` "plugin disabled" block, driven by the FIXTURE
 * plugin): the server-synthesized end still stops the tool row, the neutral settle heal still runs, a live tick
 * still reopens the row — the plugin's `pluginState` slot is never written, and an owned event folds into the
 * owned group row. The full real-plugin heal suite moved to `packages/subagents-plugin/src/__tests__/`.
 * See change: decouple-plugins-from-core (design D5 items 8-9); externalize-flows-and-subagents (task 5.2).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { disableFixturePlugin, FIXTURE_TOOL, fixtureOf, registerFixtureSlice } from "../../test-support/fixture-plugin-slice.js";
import { createInitialState, reduceEvent, type SessionState, TOOL_STOPPED_SENTINEL_BODY } from "../chat/event-reducer.js";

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
