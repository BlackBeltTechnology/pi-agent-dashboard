/**
 * Live subagent timeline from the entry/delta streams (L1).
 * Folded from test-plan.md E9–E13, X4. See change: add-plugin-bridge-contributions (D7).
 * 
 * Moved from `packages/client/src/lib/__tests__/` (same assertions) into the subagents plugin: it asserts the
 * REAL subagents slice/finalizer, which core suites no longer register (they use the fixture plugin).
 * See change: externalize-flows-and-subagents (task 5.2).
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import {
  createSlotRegistry,
  registerSessionEventReducer,
  registerToolRowFinalizer,
  setSessionReducerEnabledSet,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { __resetSessionReducersForTests } from "@blackbelt-technology/dashboard-plugin-runtime/test-support";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, describe, expect, it } from "vitest";
import { PLUGIN_REGISTRY } from "../../../client/src/generated/plugin-registry.js";
import { createInitialState, reduceEvent, type SessionState } from "../../../client/src/lib/chat/event-reducer.js";
import { setEventTypeOwners } from "../../../client/src/lib/plugins/event-type-owners.js";
import { disableSubagentsPlugin, registerSubagentsReducerSlice, subagentsOf } from "../test-support/client-reducer-slice.js";

const ev = (eventType: string, data: Record<string, unknown>): DashboardEvent => ({
  eventType,
  timestamp: 1000,
  data,
});
const apply = (events: DashboardEvent[], from: SessionState = createInitialState()) =>
  events.reduce((s, e) => reduceEvent(s, e), from);

const step = (i: number) => ({ kind: "tool", toolName: "Read", input: { i }, output: `o${i}`, ts: i });
const entry = (index: number, blockId?: number, agentId = "a") =>
  ev("subagent_entry", { v: 1, agentId, toolCallId: "tc", index, entry: step(index), ...(blockId !== undefined ? { blockId } : {}) });
const delta = (blockId: number, offset: number, text: string, agentId = "a") =>
  ev("subagent_delta", { v: 1, agentId, toolCallId: "tc", blockId, kind: "thinking", offset, text, final: false });
const started = (details: Record<string, unknown> = {}) =>
  ev("subagent_started", { id: "a", type: "Explore", description: "d", details: { agentId: "a", ...details } });

describe("subagent entry stream", () => {
  it("places steps by index, ignores duplicates, emits no raw rows (E9)", () => {
    const s = apply([started(), entry(0), entry(2), entry(1), entry(1)]);
    const entries = subagentsOf(s).get("a")!.entries!;
    expect(entries).toHaveLength(3);
    expect(entries.map((e) => (e as { input: { i: number } }).input.i)).toEqual([0, 1, 2]);
    expect(s.messages.some((m) => JSON.stringify(m).includes("subagent_entry"))).toBe(false);
    expect(s.messages).toHaveLength(0);
  });

  it("a terminal frame never shrinks the streamed list; a longer legacy list replaces it (E10)", () => {
    const ten = Array.from({ length: 10 }, (_, i) => entry(i));
    let s = apply([started(), ...ten]);
    s = apply([ev("subagent_completed", { id: "a", result: "ok", details: { agentId: "a", entries: [], entryCount: 10 } })], s);
    expect(subagentsOf(s).get("a")!.entries).toHaveLength(10);
    let t = apply([started(), ...ten]);
    t = apply([started({ entries: [step(0), step(1), step(2)] })], t);
    expect(subagentsOf(t).get("a")!.entries).toHaveLength(10);
    const legacy = Array.from({ length: 12 }, (_, i) => step(i));
    t = apply([ev("subagent_completed", { id: "a", result: "ok", details: { agentId: "a", entries: legacy } })], t);
    expect(subagentsOf(t).get("a")!.entries).toHaveLength(12);
  });
});

describe("subagent delta stream", () => {
  it("assembles contiguous pieces, ignores covered duplicates, marks gaps (E11)", () => {
    let s = apply([started(), delta(0, 0, "Let me "), delta(0, 7, "check"), delta(0, 3, "me")]);
    expect(subagentsOf(s).get("a")!.liveBlock).toMatchObject({ blockId: 0, text: "Let me check", end: 12, gap: false });
    s = apply([delta(0, 10, "ck it")], s); // partial overlap → only the uncovered tail
    expect(subagentsOf(s).get("a")!.liveBlock!.text).toBe("Let me check it");
    s = apply([delta(0, 30, "x")], s);
    const lb = subagentsOf(s).get("a")!.liveBlock!;
    expect(lb.gap).toBe(true);
    expect(lb.text).toMatch(/^Let me check it .+x$/);
    expect(lb.end).toBe(31);
  });

  it("ignores a late piece of a closed block and pieces after terminal (E12)", () => {
    let s = apply([started(), delta(4, 0, "abc"), entry(0, 4), delta(4, 3, "def")]);
    expect(subagentsOf(s).get("a")!.liveBlock).toBeUndefined();
    s = apply([ev("subagent_completed", { id: "a", result: "ok", details: { agentId: "a" } }), delta(5, 0, "late")], s);
    expect(subagentsOf(s).get("a")!.liveBlock).toBeUndefined();
  });

  it("an entry before its final piece shows the entry and no block (E13)", () => {
    const s = apply([started(), delta(2, 0, "thinking…"), entry(0, 2), delta(2, 9, " more")]);
    const sub = subagentsOf(s).get("a")!;
    expect(sub.entries).toHaveLength(1);
    expect(sub.liveBlock).toBeUndefined();
  });

  it("a new blockId replaces the previous block; an omitted piece leaves a gap", () => {
    let s = apply([started(), delta(0, 0, "one"), delta(1, 0, "two")]);
    expect(subagentsOf(s).get("a")!.liveBlock).toMatchObject({ blockId: 1, text: "two" });
    s = apply([ev("subagent_delta", { agentId: "a", blockId: 1, kind: "thinking", offset: 3, text: "", omittedLength: 500, final: false }), delta(1, 503, "tail")], s);
    expect(subagentsOf(s).get("a")!.liveBlock).toMatchObject({ gap: true, end: 507 });
  });
});

describe("legacy producer without step events (X4)", () => {
  it("keeps the tick timeline and liveTail path unchanged", () => {
    const s = apply([
      started({ entries: [step(0)], liveTail: { kind: "thinking", text: "tail" } }),
      ev("subagent_started", { id: "a", details: { agentId: "a", entries: [step(0), step(1)] } }),
    ]);
    const sub = subagentsOf(s).get("a")!;
    expect(sub.entries).toHaveLength(2);
    expect(sub.liveTail).toEqual({ kind: "thinking", text: "tail" });
    expect(sub.liveBlock).toBeUndefined();
  });
});

// Plugins register session event reducer slices (test-plan #E41, D5 item 6): the
// registry is built from the generated registry's ENTRY EXPORTS only — no plugin
// code calls a registration function — and filtered by the same enabled set as claims.
describe("plugin-registered session event reducer slice (E41)", () => {
  afterEach(() => {
    __resetSessionReducersForTests();
    setEventTypeOwners([]);
    // Restore the vitest-setup registration for later files in this worker.
    registerSubagentsReducerSlice();
  });

  /** Mirror of what `App.tsx` does with the generated registry. */
  function registerFromEntryExports(enabled: ReadonlySet<string> | null) {
    __resetSessionReducersForTests();
    const registry = createSlotRegistry();
    for (const entry of PLUGIN_REGISTRY) {
      registry.registerPlugin({ id: entry.manifest.id, displayName: entry.manifest.displayName, eventTypes: entry.manifest.eventTypes });
      if (entry.sessionEventReducer) registerSessionEventReducer(entry.manifest.id, entry.sessionEventReducer);
      for (const f of entry.toolRowFinalizers ?? []) registerToolRowFinalizer(entry.manifest.id, f);
    }
    setEventTypeOwners(registry.getEventTypeOwners());
    setSessionReducerEnabledSet(enabled);
  }

  it("the generated registry carries the subagents slice from the client entry's exports", () => {
    const entry = PLUGIN_REGISTRY.find((e) => e.manifest.id === "subagents");
    expect(entry?.sessionEventReducer?.eventTypes).toEqual([
      "subagent_created",
      "subagent_started",
      "subagent_entry",
      "subagent_delta",
      "subagent_question",
      "subagent_answer",
      "subagent_completed",
      "subagent_failed",
      // Liveness reconcile frames, claimed by the Agent finalizer.
      // See change: fix-background-subagent-ghost-rows.
      "subagent_stop_result",
      "subagent_registry_snapshot",
    ]);
    expect(entry?.toolRowFinalizers?.map((f) => f.toolName)).toEqual(["Agent"]);
  });

  it("subagents enabled: subagent_started updates `subagents`, adds no raw/group row", () => {
    registerFromEntryExports(new Set(["subagents"]));
    const s = apply([started()]);
    expect(subagentsOf(s).get("a")?.status).toBe("running");
    expect(s.messages).toHaveLength(0);
  });

  it("subagents disabled: the map ref is unchanged and the event folds into the owned group row", () => {
    registerFromEntryExports(new Set());
    const before = createInitialState();
    const s = reduceEvent(before, started());
    expect(subagentsOf(s)).toBe(subagentsOf(before));
    expect(s.messages).toHaveLength(1);
    expect(s.messages[0]).toMatchObject({ role: "rawEvent", toolName: "subagent_started", ownedGroup: { ownerId: "subagents", count: 1 } });
  });

  it("an enable-set change applies to LATER events; already-reduced state is not replayed", () => {
    registerFromEntryExports(new Set(["subagents"]));
    let s = apply([started()]);
    setSessionReducerEnabledSet(new Set());
    s = apply([entry(0)], s);
    expect(subagentsOf(s).get("a")?.entries).toBeUndefined();
    expect(s.messages.filter((m) => (m as { ownedGroup?: unknown }).ownedGroup)).toHaveLength(1);
    setSessionReducerEnabledSet(new Set(["subagents"]));
    s = apply([entry(0)], s);
    expect(subagentsOf(s).get("a")?.entries).toHaveLength(1);
  });
});

// ── The Agent finalizer owns every other writer of subagentsOf(SessionState) ────
// Durable partialResult hydration + the /resume backfill are plugin code (D5
// item 8): the dual index (agentId + agentSessionId) shares ONE object, and the
// live `subagent_completed` path commutes with the replay `tool_execution_end`.
// See change: decouple-plugins-from-core (test-plan #E46, #E47).
describe("subagent status writers are plugin hooks", () => {
  afterEach(() => {
    registerSubagentsReducerSlice();
  });

  const startAgent = (id = "tc") => ev("tool_execution_start", { toolCallId: id, toolName: "Agent", args: {} });
  const agentTick = (details: Record<string, unknown>, toolCallId = "tc", toolName = "Agent") =>
    ev("tool_execution_update", {
      toolCallId,
      toolName,
      partialResult: { content: [{ type: "text", text: "working" }], details },
    });
  const e1 = step(1);
  const e2 = step(2);

  it("partialResult hydrates the map live under both index keys, one reference (E46 a)", () => {
    const s = apply([
      startAgent(),
      agentTick({ agentId: "ag-1", agentSessionId: "s-9", status: "running", entries: [e1, e2] }),
    ]);
    const sub = subagentsOf(s).get("ag-1");
    expect(sub?.status).toBe("running");
    expect(sub?.entries).toHaveLength(2);
    expect(subagentsOf(s).get("s-9")).toBe(sub);
  });

  it("a non-Agent update leaves `subagents` untouched (E46 b)", () => {
    const before = apply([ev("tool_execution_start", { toolCallId: "r", toolName: "read", args: {} })]);
    const s = reduceEvent(before, agentTick({ agentId: "ag-1", status: "running" }, "r", "read"));
    expect(subagentsOf(s)).toBe(subagentsOf(before));
  });

  it("plugin off: Agent partialResult does not touch `subagents` (E46 c)", () => {
    disableSubagentsPlugin();
    const before = apply([startAgent()]);
    const s = reduceEvent(before, agentTick({ agentId: "ag-1", agentSessionId: "s-9", status: "running", entries: [e1] }));
    expect(subagentsOf(s)).toBe(subagentsOf(before));
    expect(subagentsOf(s).size).toBe(0);
    // The row still renders from the tick's details (collapsed summary + no state).
    expect(s.messages.find((m) => m.toolCallId === "tc")?.toolDetails?.agentId).toBe("ag-1");
  });

  it("plugin off: structured Agent end does not backfill `subagents`", () => {
    disableSubagentsPlugin();
    const before = apply([startAgent()]);
    const s = reduceEvent(
      before,
      ev("tool_execution_end", { toolCallId: "tc", toolName: "Agent", result: "done", isError: false, details: { agentId: "ag-1" } }),
    );
    expect(subagentsOf(s)).toBe(subagentsOf(before));
    expect(s.messages.find((m) => m.toolCallId === "tc")?.toolStatus).toBe("complete");
  });

  /**
   * @structural-pin the plugin-core boundary: every subagent-state writer lives in the subagents plugin, so the
   * core reducer's source must hold no `subagents.set(` / `setSubagentState(` (spec `subagents-plugin-state`).
   */
  it("the core reducer source has no `subagents.set(` writer (E46)", () => {
    const src = readFileSync(path.resolve(import.meta.dirname, "../../../client/src/lib/chat/event-reducer.ts"), "utf8");
    expect(src).not.toMatch(/subagents\.set\(/);
    expect(src).not.toMatch(/setSubagentState\(/);
  });

  it("live subagent_completed and replay end-backfill commute (E47)", () => {
    const L = ev("subagent_completed", { id: "ag-1", result: "R", durationMs: 90, toolUses: 3, details: { agentId: "ag-1", agentSessionId: "s-9" } });
    const Rend = ev("tool_execution_end", {
      toolCallId: "tc",
      toolName: "Agent",
      result: "R",
      isError: false,
      details: { agentId: "ag-1", agentSessionId: "s-9", toolUses: 3 },
    });
    const base = apply([startAgent(), agentTick({ agentId: "ag-1", agentSessionId: "s-9", subagentType: "Explore", description: "d", status: "running" })]);
    const lr = apply([L, Rend], base);
    const rl = apply([Rend, L], base);
    const a = subagentsOf(lr).get("ag-1");
    const b = subagentsOf(rl).get("ag-1");
    expect(a?.status).toBe("completed");
    expect(a).toEqual(b);
    expect(subagentsOf(lr).get("s-9")).toBe(a);
    expect(subagentsOf(rl).get("s-9")).toBe(b);
  });

  it("a replay end-backfill after /resume re-hydrates the map", () => {
    const s = apply([
      startAgent(),
      ev("tool_execution_end", {
        toolCallId: "tc",
        toolName: "Agent",
        result: "done",
        isError: false,
        details: { agentId: "ag-1", agentSessionId: "s-9", subagentType: "Explore", description: "probe" },
      }),
    ]);
    const sub = subagentsOf(s).get("ag-1");
    expect(sub).toMatchObject({ status: "completed", type: "Explore", description: "probe", result: "done" });
    expect(subagentsOf(s).get("s-9")).toBe(sub);
  });

  it("a late running tick never regresses a really-terminal subagent", () => {
    const s = apply([
      startAgent(),
      agentTick({ agentId: "ag-1", status: "running" }),
      ev("subagent_completed", { id: "ag-1", result: "R" }),
      agentTick({ agentId: "ag-1", status: "running", toolUses: 9 }),
    ]);
    expect(subagentsOf(s).get("ag-1")?.status).toBe("completed");
  });
});
