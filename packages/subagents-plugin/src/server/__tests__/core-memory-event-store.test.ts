// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
import { DEFAULT_MEMORY_LIMITS } from "@blackbelt-technology/pi-dashboard-shared/memory-limits.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it, vi } from "vitest";
import {
  byteTrimSlack,
  capString,
  createMemoryEventStore as createStoreRaw,
  DEFAULT_MAX_CACHED_SESSIONS,
  DEFAULT_MAX_EVENT_DATA_SIZE,
  DEFAULT_MAX_STRING_SIZE,
  __testEndSubsumes as endSubsumesGeneric,
  exceedsSerializedSize,
  globalTrimSlack,
  MEASURE_CEILING_FALLBACK,
  measureBytes,
  truncateStrings,
} from "../../../../server/src/persistence/memory-event-store.js";
import { createPluginPolicyRegistry } from "../../../../server/src/plugin-policy-registry.js";
import { createSubagentsPolicyRegistry, createSubagentsStorePolicy, subagentsOf } from "../../test-support/server-policy-slice.js";

/**
 * Every subagent rule lives in the subagents plugin's store policy now
 * (move-subagents-to-plugin D3). The suite's `createMemoryEventStore` is the
 * production store with that policy registered through the real registry, so
 * the existing subagent elision / delta-collapse / collapse-guard assertions run
 * unchanged against the policy. `createStoreWithoutPolicies` is the
 * plugin-absent store (generic rules only).
 */
const subagentsRegistry = createSubagentsPolicyRegistry();
const subagentsPolicy = createSubagentsStorePolicy();
/** End-side gate with the owner's `vetoSupersede` (identity rules) applied. */
const endSubsumes = (tail: DashboardEvent, end: DashboardEvent) =>
  endSubsumesGeneric(tail, end, subagentsPolicy);
const createMemoryEventStore = (...a: Parameters<typeof createStoreRaw>) =>
  createStoreRaw(a[0], a[1], a[2], a[3], a[4], a[5], a[6], (e) => subagentsRegistry.resolveStorePolicy(e));
const createStoreWithoutPolicies = (...a: Parameters<typeof createStoreRaw>) =>
  createStoreRaw(a[0], a[1], a[2], a[3], a[4], a[5], a[6], () => undefined);

function makeEvent(type: string = "test"): DashboardEvent {
  return { eventType: type, timestamp: Date.now(), data: {} };
}

describe("memory-event-store", () => {
  const neverPinned = () => false;

  // See change: reduce-subagent-details-payload (D5a).
  //
  // A resync reply is delivered as `subagent_started` with `{id, details}` and
  // matches NEITHER `toolName === "Agent"` NOR `tool_execution_update/end`, so
  // it falls through to the generic pass where any array > 20 items becomes the
  // string "[array truncated]" — which the reducer then ignores, rendering no
  // timeline at all. The pull path this change leans on is broken today past 20
  // entries; these tests pin the type gate that fixes it.
  describe("D5a: subagent_* carrier engages the timeline type gate", () => {
    const CEIL = 20_000;

    /** The resync-reply shape: `subagent_started` with `data.details.entries`. */
    function startedEvent(entries: unknown[], eventType = "subagent_started"): DashboardEvent {
      return {
        eventType,
        timestamp: Date.now(),
        data: {
          id: "ag1",
          details: { agentId: "ag1", description: "explore", entries },
        },
      };
    }

    function toolEntry(i: number, outputSize: number): unknown {
      return {
        kind: "tool",
        toolName: "Read",
        input: { file_path: `/src/file-${i}.ts` },
        output: "X".repeat(outputSize),
        ts: 1000 + i,
      };
    }

    it("E2: entries length 21 stays an Array, NOT the string '[array truncated]'", () => {
      const store = createMemoryEventStore(neverPinned, undefined, undefined, undefined, CEIL);
      store.insertEvent("s1", startedEvent(Array.from({ length: 21 }, (_, i) => toolEntry(i, 20))));
      const kept = (store.getEvent("s1", 1) as any).data.details.entries;
      expect(kept).not.toBe("[array truncated]");
      expect(Array.isArray(kept)).toBe(true);
      expect(kept).toHaveLength(21);
    });
  });

  // Streamed subagent timelines: terminal-frame elision + delta storage.
  // See change: add-plugin-bridge-contributions (D5/D6, test-plan E14–E20, P3).
  describe("streamed subagent timeline (subagent_entry / subagent_delta)", () => {
    const CEIL = 20_000;
    const big = (i: number) => ({ kind: "tool", toolName: "Read", input: { i }, output: "X".repeat(400), ts: i });
    const entryEv = (agentId: string, index: number, blockId?: number): DashboardEvent => ({
      eventType: "subagent_entry",
      timestamp: 1,
      data: { v: 1, agentId, toolCallId: "tc", index, entry: big(index), ...(blockId !== undefined ? { blockId } : {}) },
    });
    const deltaEv = (agentId: string, blockId: number, offset: number, text: string, final = false): DashboardEvent => ({
      eventType: "subagent_delta",
      timestamp: 1,
      data: { v: 1, agentId, toolCallId: "tc", blockId, kind: "thinking", offset, text, final },
    });
    const completed = (agentId: string, n: number, entryCount: unknown = n): DashboardEvent => ({
      eventType: "subagent_completed",
      timestamp: 1,
      data: {
        id: agentId,
        result: "done",
        details: { agentId, status: "completed", entryCount, entries: Array.from({ length: n }, (_, i) => big(i)) },
      },
    });
    const allText = (store: ReturnType<typeof createMemoryEventStore>) =>
      JSON.stringify(store.getEvents("s1", 0).map((e) => e.event.data));

    it("E14: over-ceiling terminal frame with every step resident elides entries", () => {
      const store = createMemoryEventStore(neverPinned, undefined, undefined, undefined, CEIL);
      for (let i = 0; i < 300; i++) store.insertEvent("s1", entryEv("a", i));
      const seq = store.insertEvent("s1", completed("a", 300));
      const d = (store.getEvent("s1", seq) as any).data;
      expect(d.details.entries).toEqual([]);
      expect(d.details.entryCount).toBe(300);
      expect(d.result).toBe("done");
      expect(Buffer.byteLength(JSON.stringify(d))).toBeLessThanOrEqual(CEIL);
      expect(allText(store)).not.toMatch(/steps hidden/);
    });

    it("E19: delta text is exempt from the per-string cap; an over-ceiling piece keeps its envelope", () => {
      const store = createMemoryEventStore(neverPinned, undefined, undefined, 4_000, 262_144);
      const seq1 = store.insertEvent("s1", deltaEv("a", 0, 0, "y".repeat(100_000)));
      expect((store.getEvent("s1", seq1) as any).data.text).toHaveLength(100_000);
      const seq2 = store.insertEvent("s1", deltaEv("a", 0, 100_000, "z".repeat(300_000)));
      const d2 = (store.getEvent("s1", seq2) as any).data;
      expect(d2).toMatchObject({ text: "", omittedLength: 300_000, blockId: 0, offset: 100_000, agentId: "a" });
    });

    it("E20: finished block and terminal agent drop their deltas with byte accounting", () => {
      const store = createMemoryEventStore(neverPinned, undefined, undefined, undefined, CEIL);
      const keep = store.insertEvent("s1", makeEvent("user_marker"));
      for (let k = 0; k < 5; k++) store.insertEvent("s1", deltaEv("a", 2, k * 3, "abc"));
      for (let k = 0; k < 3; k++) store.insertEvent("s1", deltaEv("a", 3, k * 3, "def"));
      store.insertEvent("s1", deltaEv("b", 2, 0, "other agent"));
      const bytesBefore = store.getBufferBytes("s1");
      store.insertEvent("s1", entryEv("a", 0, 2));
      const types = () => store.getEvents("s1", 0).map((e) => `${e.event.eventType}:${(e.event.data as any).agentId ?? ""}:${(e.event.data as any).blockId ?? ""}`);
      expect(types().filter((t) => t === "subagent_delta:a:2")).toHaveLength(0);
      expect(types().filter((t) => t === "subagent_delta:a:3")).toHaveLength(3);
      expect(store.getTrimStats().collapsedDeltas).toBe(5);
      store.insertEvent("s1", completed("a", 1));
      expect(types().filter((t) => t.startsWith("subagent_delta:a:"))).toHaveLength(0);
      expect(types()).toContain("subagent_delta:b:2");
      expect(store.getTrimStats().collapsedDeltas).toBe(8);
      expect(store.getEvent("s1", keep)).toBeDefined();
      const resident = store.getEvents("s1", 0).reduce((n, e) => n + e.bytes, 0);
      expect(store.getBufferBytes("s1")).toBe(resident);
      expect(store.getBufferBytes("s1")).toBeLessThan(bytesBefore + 100_000);
      const seqs = store.getEvents("s1", 0).map((e) => e.seq);
      expect([...seqs].sort((x, y) => x - y)).toEqual(seqs);
    });

    it("E20b: a retransmitted piece stored before the offset-0 piece is still collapsed", () => {
      const store = createMemoryEventStore(neverPinned, undefined, undefined, undefined, CEIL);
      store.insertEvent("s1", deltaEv("a", 2, 3, "def")); // retransmit after reconnect flush
      store.insertEvent("s1", deltaEv("a", 2, 0, "abc"));
      store.insertEvent("s1", deltaEv("a", 2, 3, "def"));
      store.insertEvent("s1", entryEv("a", 0, 2));
      const left = store.getEvents("s1", 0).filter((e) => e.event.eventType === "subagent_delta");
      expect(left).toHaveLength(0);
      expect(store.getTrimStats().collapsedDeltas).toBe(3);
    });
  });
});

// ---------------------------------------------------------------------------
// Superseded `tool_execution_update` collapse.
// See change: collapse-superseded-tool-execution-updates.
// ---------------------------------------------------------------------------

/**
 * Default subagent `details` — deliberately a SUBSUMING shape: every key
 * present, `entries` non-empty, and a sibling `content` that sets the rendered
 * result. Individual scenarios perturb exactly one axis so a failure names the
 * gate condition it broke.
 */
function baseDetails(over: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    agentId: "a1",
    agentSessionId: "as1",
    subagentType: "Explore",
    description: "d1",
    activity: "thinking",
    entries: [{ kind: "text", text: "step", ts: 1 }],
    ...over,
  };
}

/** A `tool_execution_update` with a structured `partialResult`. */
function mkUpdate(
  toolCallId: string | undefined,
  details: Record<string, unknown> | undefined = baseDetails(),
  opts: { content?: unknown; extra?: Record<string, unknown> } = {},
): DashboardEvent {
  const partialResult: Record<string, unknown> = {
    content: "content" in opts ? opts.content : [{ text: "running…" }],
  };
  if (details) partialResult.details = details;
  return {
    eventType: "tool_execution_update",
    timestamp: Date.now(),
    data: {
      ...(toolCallId !== undefined ? { toolCallId } : {}),
      toolName: "Agent",
      partialResult,
      ...opts.extra,
    },
  };
}

/** A `tool_execution_update` whose `partialResult` is a plain string. */
function mkPlainUpdate(toolCallId: string, text: string): DashboardEvent {
  return {
    eventType: "tool_execution_update",
    timestamp: Date.now(),
    data: { toolCallId, toolName: "Agent", partialResult: text },
  };
}

function mkTyped(type: string, toolCallId?: string): DashboardEvent {
  return {
    eventType: type,
    timestamp: Date.now(),
    data: toolCallId ? { toolCallId } : {},
  };
}

const neverPinnedFn = () => false;

/** Every stored `tool_execution_update` for `toolCallId`, oldest first. */
function updatesFor(store: ReturnType<typeof createMemoryEventStore>, sessionId: string, toolCallId: string) {
  return store
    .getEvents(sessionId, 1)
    .filter(
      (e) =>
        e.event.eventType === "tool_execution_update" &&
        (e.event.data as Record<string, unknown>)?.toolCallId === toolCallId,
    );
}

describe("collapse of superseded tool_execution_update events", () => {
  it("E1: retains the newest update per toolCallId plus the pinned creating tick", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    const s1 = store.insertEvent("s", mkTyped("tool_execution_start", "t1")); // seq1
    store.insertEvent("s", mkUpdate("t1")); // seq2 — creating tick (pinned)
    store.insertEvent("s", mkUpdate("t1")); // seq3
    store.insertEvent("s", mkUpdate("t1")); // seq4
    const s5 = store.insertEvent("s", mkUpdate("t1")); // seq5

    const kept = updatesFor(store, "s", "t1");
    // Creating tick (seq2) is pinned; exactly ONE non-pinned update survives.
    const nonPinned = kept.filter((e) => e.seq !== 2);
    expect(nonPinned).toHaveLength(1);
    expect(nonPinned[0].seq).toBe(s5);
    // The tool_execution_start is untouched by the collapse policy.
    expect(store.getEvent("s", s1)?.eventType).toBe("tool_execution_start");
    expect(store.getTrimStats().collapsedUpdates).toBe(2); // seq3, seq4
  });

  it("E2: does not subsume when a details key is missing from the successor", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("t1")); // creating (pinned)
    store.insertEvent("s", mkUpdate("t1")); // retained newest
    const details = baseDetails();
    delete details.agentSessionId;
    store.insertEvent("s", mkUpdate("t1", details));

    expect(updatesFor(store, "s", "t1")).toHaveLength(3);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("E3: does not subsume when non-empty entries are replaced by an empty array", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("t1")); // creating (pinned)
    store.insertEvent(
      "s",
      mkUpdate("t1", baseDetails({ entries: [{ ts: 1 }, { ts: 2 }, { ts: 3 }] })),
    );
    store.insertEvent("s", mkUpdate("t1", baseDetails({ entries: [] })));

    expect(updatesFor(store, "s", "t1")).toHaveLength(3);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("E4: does not subsume on a type downgrade of a present key", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("t1")); // creating (pinned)
    store.insertEvent("s", mkUpdate("t1", baseDetails({ activity: "thinking" })));
    store.insertEvent("s", mkUpdate("t1", baseDetails({ activity: 123 })));

    expect(updatesFor(store, "s", "t1")).toHaveLength(3);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("E6: collapses per toolCallId in isolation", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("t1")); // t1 creating
    store.insertEvent("s", mkUpdate("t2")); // t2 creating
    store.insertEvent("s", mkUpdate("t1"));
    store.insertEvent("s", mkUpdate("t2"));
    const lastT1 = store.insertEvent("s", mkUpdate("t1"));
    const lastT2 = store.insertEvent("s", mkUpdate("t2"));

    const t1 = updatesFor(store, "s", "t1");
    const t2 = updatesFor(store, "s", "t2");
    // creating + newest each; neither call collapsed the other's events.
    expect(t1.map((e) => e.seq)).toEqual([1, lastT1]);
    expect(t2.map((e) => e.seq)).toEqual([2, lastT2]);
  });

  it("E9: the pinned creating tick is never collapsed by a subsuming successor", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    const creating = store.insertEvent("s", mkUpdate("t1")); // only retained update
    const successor = store.insertEvent("s", mkUpdate("t1")); // fully subsuming

    // BOTH retained — the two-pointer index keeps the pin from being the
    // collapse target even when it IS the current newest.
    expect(updatesFor(store, "s", "t1").map((e) => e.seq)).toEqual([creating, successor]);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("E12: resolves details from partialResult.details only, never data.details", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("t1")); // creating (pinned)
    const predecessor = store.insertEvent("s", mkUpdate("t1")); // retained newest
    // Successor carries a SUPERSET at the top level but no partialResult at all.
    store.insertEvent("s", {
      eventType: "tool_execution_update",
      timestamp: Date.now(),
      data: { toolCallId: "t1", toolName: "Agent", details: baseDetails() },
    });

    // The predecessor is NOT dropped on the strength of `data.details`.
    expect(store.getEvent("s", predecessor)).toBeDefined();
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("X1: a trim-removed retained update makes the next collapse a no-op", () => {
    // cap 20 → trimSlack 1: the two updates are the only non-essential events,
    // so the trim at length 22 sheds exactly them and leaves the buffer at 20 —
    // one below the reclaim threshold, so the final insert triggers no trim and
    // the assertion isolates the COLLAPSE path.
    const cap = 20;
    const store = createMemoryEventStore(neverPinnedFn, 100, cap);
    store.insertEvent("s", mkUpdate("t1")); // creating (pinned)
    store.insertEvent("s", mkUpdate("t1")); // retained newest
    for (let i = 0; i < 20; i++) store.insertEvent("s", mkTyped("message_end"));
    const before = store.getEvents("s", 1);
    const maxBefore = store.getMaxSeq("s");
    expect(before.some((e) => e.event.eventType === "tool_execution_update")).toBe(false);

    const seq = store.insertEvent("s", mkUpdate("t1"));
    const after = store.getEvents("s", 1);
    // The stale index entry resolved to nothing: no OTHER event was removed…
    expect(after.filter((e) => e.seq !== seq).map((e) => e.seq)).toEqual(
      before.map((e) => e.seq),
    );
    // …and the max-seq event advanced only by the insert itself.
    expect(store.getMaxSeq("s")).toBe(seq);
    expect(seq).toBeGreaterThan(maxBefore);
  });

  it("X7: a late update after tool_execution_end applies the policy unchanged", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("t1")); // creating (pinned)
    store.insertEvent("s", mkUpdate("t1")); // retained newest
    const endSeq = store.insertEvent("s", mkTyped("tool_execution_end", "t1"));
    const lateSeq = store.insertEvent("s", mkUpdate("t1"));

    // The superseded predecessor collapsed; the terminal end is untouched.
    expect(store.getEvent("s", endSeq)?.eventType).toBe("tool_execution_end");
    expect(updatesFor(store, "s", "t1").map((e) => e.seq)).toEqual([1, lateSeq]);
    expect(store.getMaxSeq("s")).toBe(lateSeq);
  });
});

// ---------------------------------------------------------------------------
// END-triggered tail drop.
// See change: drop-final-update-on-tool-execution-end (design D2/D3/D4).
// ---------------------------------------------------------------------------

/**
 * A `tool_execution_end`. `toolName` is omitted unless passed, so E10(a) can
 * probe the identity rule's first clause. `result` defaults to a truthy string.
 */
function mkEnd(
  toolCallId: string | undefined,
  opts: {
    details?: Record<string, unknown> | null | unknown[];
    result?: unknown;
    toolName?: string;
    isError?: boolean;
  } = {},
): DashboardEvent {
  const data: Record<string, unknown> = {
    ...(toolCallId !== undefined ? { toolCallId } : {}),
    ...(opts.toolName !== undefined ? { toolName: opts.toolName } : {}),
    result: "result" in opts ? opts.result : "done",
    ...(opts.details !== undefined ? { details: opts.details } : {}),
    ...(opts.isError ? { isError: true } : {}),
  };
  return { eventType: "tool_execution_end", timestamp: Date.now(), data };
}

/** A subsuming end for `toolCallId` (`details` = `baseDetails`). */
function mkSubsumingEnd(toolCallId: string, over: Record<string, unknown> = {}): DashboardEvent {
  return mkEnd(toolCallId, { toolName: "Agent", details: baseDetails(over), result: "done" });
}

describe("end-side gate — tool_execution_end subsumption (D2)", () => {

  it("E10: identity rule — toolName absent / wrong / agentId mismatch return false", () => {
    const tail = mkUpdate("tc1", baseDetails());
    // (a) toolName absent
    expect(endSubsumes(tail, mkEnd("tc1", { details: baseDetails(), result: "done" }))).toBe(false);
    // (b) toolName not Agent
    expect(
      endSubsumes(tail, mkEnd("tc1", { toolName: "bash", details: baseDetails(), result: "done" })),
    ).toBe(false);
    // (c) agentId mismatch
    expect(
      endSubsumes(
        tail,
        mkEnd("tc1", { toolName: "Agent", details: baseDetails({ agentId: "a2" }), result: "done" }),
      ),
    ).toBe(false);
  });

  it("E11: identity rule — agentSessionId mismatch returns false", () => {
    const tail = mkUpdate("tc1", baseDetails({ agentSessionId: "s1" }));
    const end = mkEnd("tc1", {
      toolName: "Agent",
      details: baseDetails({ agentSessionId: "s2" }),
      result: "done",
    });
    expect(endSubsumes(tail, end)).toBe(false);
  });
});

describe("end-triggered tail drop — collapseOnEnd (D3/D4)", () => {
  it("S1: a subsuming end drops the retained tail", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    const tick = store.insertEvent("s", mkUpdate("tc1")); // pinned creating tick
    store.insertEvent("s", mkUpdate("tc1")); // retained tail
    const end = store.insertEvent("s", mkSubsumingEnd("tc1"));

    expect(updatesFor(store, "s", "tc1").map((e) => e.seq)).toEqual([tick]);
    expect(store.getEvent("s", end)?.eventType).toBe("tool_execution_end");
    expect(store.getTrimStats().collapsedUpdates).toBe(1);
  });

  it("S2: a non-subsuming end retains the tail", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("tc1"));
    const tail = store.insertEvent("s", mkUpdate("tc1"));
    const ed = baseDetails();
    delete ed.activity;
    store.insertEvent("s", mkEnd("tc1", { toolName: "Agent", details: ed, result: "done" }));

    expect(updatesFor(store, "s", "tc1").map((e) => e.seq)).toEqual([1, tail]);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S3: the tail IS the pin → nothing dropped", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    const only = store.insertEvent("s", mkUpdate("tc1")); // creating tick, also the newest
    store.insertEvent("s", mkSubsumingEnd("tc1"));

    expect(updatesFor(store, "s", "tc1").map((e) => e.seq)).toEqual([only]);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S4: a trimmed-away pin (no resident pin) retains an Agent-shaped tail", () => {
    // cap 10 → trimSlack 0: the first over-cap insert drops exactly ONE oldest
    // non-essential. `x` (for another call) precedes the pin, so the drop
    // releases the pin but leaves the tail resident.
    const store = createMemoryEventStore(neverPinnedFn, 100, 10);
    store.insertEvent("s", mkUpdate("tc1")); // seq1 pin
    store.insertEvent("s", mkUpdate("other")); // seq2 intervening non-essential
    const tail = store.insertEvent("s", mkUpdate("tc1")); // seq3 tail
    for (let i = 0; i < 8; i++) store.insertEvent("s", mkTyped("message_start")); // trims seq1

    const end = store.insertEvent("s", mkSubsumingEnd("tc1"));
    const kept = updatesFor(store, "s", "tc1");
    expect(kept.map((e) => e.seq)).toEqual([tail]);
    expect(store.getEvent("s", end)?.eventType).toBe("tool_execution_end");
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S4b: a pin holed out of the buffer while `creatingSeq` is unreleased still counts as absent", () => {
    // `trimBufferToLimit` drops oldest NON-essential first but keeps older
    // ESSENTIALS, so the pin seq can fall below the buffer floor while `minSeq`
    // stays under it ⇒ `pruneCollapseIndex` never releases `creatingSeq`. The
    // residency check must consult the BUFFER, else an Agent-shaped tail drops
    // with no resident pin (design D3 "without a pin, retain").
    const store = createMemoryEventStore(neverPinnedFn, 100, 10);
    store.insertEvent("s", mkTyped("message_start")); // seq1 essential (keeps minSeq low)
    store.insertEvent("s", mkUpdate("tc1")); // seq2 pin (trimmed out)
    store.insertEvent("s", mkUpdate("other")); // seq3 intervening non-essential
    const tail = store.insertEvent("s", mkUpdate("tc1")); // seq4 tail
    for (let i = 0; i < 7; i++) store.insertEvent("s", mkTyped("message_start")); // trims seq2

    const end = store.insertEvent("s", mkSubsumingEnd("tc1"));
    expect(updatesFor(store, "s", "tc1").map((e) => e.seq)).toEqual([tail]);
    expect(store.getEvent("s", end)?.eventType).toBe("tool_execution_end");
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S5: an end with no toolCallId is a no-op", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("tc1"));
    store.insertEvent("s", mkUpdate("tc1"));
    expect(() =>
      store.insertEvent("s", mkEnd(undefined, { toolName: "Agent", details: baseDetails() })),
    ).not.toThrow();
    expect(updatesFor(store, "s", "tc1")).toHaveLength(2);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S6: an end for an unknown call is a no-op", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("tc1"));
    store.insertEvent("s", mkUpdate("tc1"));
    expect(() => store.insertEvent("s", mkSubsumingEnd("other"))).not.toThrow();
    expect(updatesFor(store, "s", "tc1")).toHaveLength(2);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S7: an index naming trimmed events no-ops (fail-open, no throw)", () => {
    // cap 10: the first trim drops the pin, the second drops the tail, leaving
    // the index naming absent seqs while an older essential keeps `minSeq` low
    // enough that `pruneCollapseIndex` does not delete the entry.
    const store = createMemoryEventStore(neverPinnedFn, 100, 10);
    store.insertEvent("s", mkTyped("message_start")); // seq1 essential
    store.insertEvent("s", mkUpdate("tc1")); // seq2 pin (trimmed)
    store.insertEvent("s", mkUpdate("tc1")); // seq3 tail (trimmed)
    for (let i = 0; i < 9; i++) store.insertEvent("s", mkTyped("message_start"));

    expect(() => store.insertEvent("s", mkSubsumingEnd("tc1"))).not.toThrow();
    expect(updatesFor(store, "s", "tc1")).toHaveLength(0);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S9: a truncated ({__truncated}) end is a no-op", () => {
    const store = createMemoryEventStore(neverPinnedFn, 100, 20_000, 4_000, 500);
    store.insertEvent("s", mkUpdate("tc1"));
    store.insertEvent("s", mkUpdate("tc1"));
    expect(() =>
      store.insertEvent("s", {
        eventType: "tool_execution_end",
        timestamp: Date.now(),
        data: { toolCallId: "tc1", toolName: "bash", result: "x".repeat(50_000) },
      }),
    ).not.toThrow();
    expect(updatesFor(store, "s", "tc1")).toHaveLength(2);
    expect(store.getTrimStats().collapsedUpdates).toBe(0);
  });

  it("S10: the end itself is never dropped; a second subsuming end no-ops", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    store.insertEvent("s", mkUpdate("tc1"));
    store.insertEvent("s", mkUpdate("tc1"));
    const end1 = store.insertEvent("s", mkSubsumingEnd("tc1"));
    const end2 = store.insertEvent("s", mkSubsumingEnd("tc1"));

    const ends = store.getEvents("s", 1).filter((e) => e.event.eventType === "tool_execution_end");
    expect(ends.map((e) => e.seq)).toEqual([end1, end2]);
    expect(store.getTrimStats().collapsedUpdates).toBe(1);
  });

  it("S11: the end drop folds into `collapsedUpdates` with no new counter key", () => {
    const store = createMemoryEventStore(neverPinnedFn);
    const before = Object.keys(store.getTrimStats()).sort();
    store.insertEvent("s", mkUpdate("tc1"));
    store.insertEvent("s", mkUpdate("tc1"));
    store.insertEvent("s", mkSubsumingEnd("tc1"));

    const stats = store.getTrimStats();
    expect(stats.collapsedUpdates).toBe(1);
    expect(Object.keys(stats).sort()).toEqual(before);
  });
});

describe("end-triggered tail drop — post-drop index (D3)", () => {
  it("S8: the pin survives a trim and a late update is not re-pinned", () => {
    // Older non-essentials ahead of the pin absorb the trim's drops, so the pin
    // stays resident and prune keeps the (pin==newest) entry alive.
    const store = createMemoryEventStore(neverPinnedFn, 100, 20);
    for (let i = 0; i < 4; i++) store.insertEvent("s", mkUpdate(`old${i}`)); // seq1-4
    const tick = store.insertEvent("s", mkUpdate("tc1")); // seq5 pin
    store.insertEvent("s", mkUpdate("tc1")); // seq6 tail
    store.insertEvent("s", mkSubsumingEnd("tc1")); // drops seq6
    for (let i = 0; i < 16; i++) store.insertEvent("s", mkTyped("message_start")); // trims seq1-2

    const late = store.insertEvent("s", mkUpdate("tc1"));
    expect(store.getEvent("s", tick)).toBeDefined();
    expect(store.getEvent("s", late)).toBeDefined();
    expect(store.getTrimStats().collapsedUpdates).toBe(1);

    // Not re-pinned: a second end drops the LATE update, leaving the pin.
    store.insertEvent("s", mkSubsumingEnd("tc1"));
    expect(updatesFor(store, "s", "tc1").map((e) => e.seq)).toEqual([tick]);
    expect(store.getTrimStats().collapsedUpdates).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Per-session aggregate serialized-byte budget.
// See change: bound-event-store-by-bytes (D1-D5, D9).
// ---------------------------------------------------------------------------

/**
 * A non-essential event whose serialized `data` measures EXACTLY `bytes`.
 * `{p:"x".repeat(n)}` walks to `2 (braces) + 4 ("p":) + (n + 2) (quoted string)
 * + 1 (comma) = n + 9` bytes, so `n = bytes - 9`.
 */
function mkSized(type: string, bytes: number): DashboardEvent {
  return { eventType: type, timestamp: Date.now(), data: { p: "x".repeat(bytes - 9) } };
}

// See change: stream-subagent-reasoning-and-stable-card (#X1). Crosses into the
// client reducer like collapse-replay-equivalence.test.ts does.
describe("liveTail clear-sentinel subsumption + fold equivalence", () => {
  it("X1: each tail→clear update subsumes its predecessor; raw ≡ compacted fold with cleared tail", async () => {
    const { createInitialState, reduceEvent } = await import("../../../../client/src/lib/chat/event-reducer.js");
    const CLEARED = { kind: "none", text: "" };
    const store = createMemoryEventStore(neverPinnedFn);
    const raw: DashboardEvent[] = [];
    const put = (e: DashboardEvent) => {
      raw.push(e);
      store.insertEvent("s", e);
    };
    const upd = (liveTail: Record<string, unknown>) =>
      mkUpdate("t1", baseDetails({ status: "running", liveTail }));
    put({ eventType: "tool_execution_start", timestamp: Date.now(), data: { toolCallId: "t1", toolName: "Agent", args: {} } });
    put(upd(CLEARED)); // creating tick (pinned)
    for (let i = 0; i < 3; i++) {
      put(upd({ kind: "thinking", text: `block ${i}` }));
      const before = store.getTrimStats().collapsedUpdates;
      put(upd(CLEARED));
      expect(store.getTrimStats().collapsedUpdates).toBe(before + 1);
    }
    put({
      eventType: "tool_execution_end",
      timestamp: Date.now(),
      data: {
        toolCallId: "t1",
        toolName: "Agent",
        result: { content: [{ type: "text", text: "done" }], details: baseDetails({ status: "completed", liveTail: CLEARED }) },
        isError: false,
      },
    });
    const fold = (events: DashboardEvent[]) => events.reduce((s, e) => reduceEvent(s, e), createInitialState());
    const full = fold(raw);
    const compacted = fold(store.getEvents("s", 1).map((e) => e.event));
    expect(subagentsOf(compacted).get("a1")).toEqual(subagentsOf(full).get("a1"));
    expect(subagentsOf(full).get("a1")?.liveTail).toEqual(CLEARED);
  });
});

// ---------------------------------------------------------------------------
// Plugin store policy (D3): the store consults the owner's policy for owned
// event types and claimed tools only; every subagent rule is the subagents
// plugin's policy. See change: move-subagents-to-plugin (test-plan #E10-#E18).
// ---------------------------------------------------------------------------
describe("plugin store policy — subagents plugin through the registry", () => {
  const CEIL = 20_000;
  const noPin = () => false;
  const ev = (eventType: string, data: Record<string, unknown>): DashboardEvent => ({
    eventType,
    timestamp: Date.now(),
    data,
  });
  /** 300 resident `subagent_entry` steps (index range), agent a1. */
  const seedEntries = (store: ReturnType<typeof createMemoryEventStore>, from: number, to: number) => {
    for (let i = from; i <= to; i++) store.insertEvent("s1", ev("subagent_entry", { agentId: "a1", index: i }));
  };
  /** An over-ceiling terminal frame carrying a 300-step timeline. */
  const bigCompleted = (extraDetails: Record<string, unknown> = {}) =>
    ev("subagent_completed", {
      id: "a1",
      details: {
        agentId: "a1",
        status: "completed",
        entryCount: 300,
        entries: Array.from({ length: 300 }, (_, i) => ({ kind: "text", text: "x".repeat(100), ts: i })),
        ...extraDetails,
      },
    });
  const last = (store: ReturnType<typeof createMemoryEventStore>) => {
    const all = store.getEvents("s1", 0);
    return all[all.length - 1].event;
  };

  it("E10: an over-ceiling terminal frame with every step resident elides entries, keeps entryCount", () => {
    const store = createMemoryEventStore(noPin, undefined, undefined, undefined, CEIL);
    seedEntries(store, 0, 299);
    store.insertEvent("s1", bigCompleted());
    const details = (last(store).data as any).details;
    expect(details.entries).toEqual([]);
    expect(details.entryCount).toBe(300);
  });

  it("E12: the over-size placeholder keeps owner identity fields, each cut to 256 B", () => {
    const store = createMemoryEventStore(noPin, undefined, undefined, undefined, CEIL);
    const blobs = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`k${i}`, "y".repeat(3_900)]));
    store.insertEvent("s1", ev("subagent_completed", { id: "a1", details: { status: "completed", ...blobs } }));
    const ph = last(store).data as any;
    expect(ph).toMatchObject({
      __truncated: true,
      eventType: "subagent_completed",
      id: "a1",
      details: { status: "completed" },
    });
    expect(measureBytes(ph, CEIL * 10)).toBeLessThanOrEqual(CEIL);

    store.insertEvent("s1", ev("subagent_completed", { id: "i".repeat(1024), details: { status: "completed", ...blobs } }));
    const ph2 = last(store).data as any;
    expect(ph2.__truncated).toBe(true);
    expect(Buffer.byteLength(ph2.id)).toBe(256);
    expect(measureBytes(ph2, CEIL * 10)).toBeLessThanOrEqual(CEIL);
  });

  it("E14: a finished block drops its deltas and only its deltas", () => {
    const store = createMemoryEventStore(noPin, undefined, undefined, undefined, CEIL);
    const delta = (blockId: number, offset: number) =>
      ev("subagent_delta", { agentId: "a1", blockId, offset, text: "t" });
    for (let i = 0; i < 5; i++) store.insertEvent("s1", delta(2, i));
    for (let i = 0; i < 2; i++) store.insertEvent("s1", delta(3, i));
    store.insertEvent("s1", ev("subagent_entry", { agentId: "a1", index: 0, blockId: 2 }));
    const deltas = store.getEvents("s1", 0).filter((e) => e.event.eventType === "subagent_delta");
    expect(deltas.filter((e) => (e.event.data as any).blockId === 2)).toHaveLength(0);
    expect(deltas.filter((e) => (e.event.data as any).blockId === 3)).toHaveLength(2);
    expect(store.getTrimStats().collapsedDeltas).toBe(5);
  });

  it("E15: an open agent's created + latest started frame survive the trim; pins cap at 500 and are counted", () => {
    const filler = () => ev("tool_execution_end", { toolCallId: "f" });
    // Count-bound trim on every over-cap insert (trimSlack = 0 for cap 5).
    const pinned = createMemoryEventStore(noPin, 100, 5);
    pinned.insertEvent("s1", ev("subagent_created", { id: "a1" })); // oldest seq
    pinned.insertEvent("s1", ev("subagent_started", { id: "a1" }));
    pinned.insertEvent("s1", ev("subagent_started", { id: "a1", details: { status: "running" } })); // latest
    for (let i = 0; i < 12; i++) pinned.insertEvent("s1", filler());
    const types = pinned.getEvents("s1", 0).map((e) => e.event.eventType);
    expect(types.filter((t) => t === "subagent_created")).toHaveLength(1);
    const started = pinned.getEvents("s1", 0).filter((e) => e.event.eventType === "subagent_started");
    expect(started).toHaveLength(1);
    expect((started[0].event.data as any).details).toEqual({ status: "running" });

    // Control: without the policy the same trim drops them.
    const bare = createStoreWithoutPolicies(noPin, 100, 5);
    bare.insertEvent("s1", ev("subagent_created", { id: "a1" }));
    for (let i = 0; i < 12; i++) bare.insertEvent("s1", filler());
    expect(bare.getEvents("s1", 0).some((e) => e.event.eventType === "subagent_created")).toBe(false);

    // 501 pin candidates: 500 kept, the oldest one ignored and counted.
    const many = createMemoryEventStore(noPin, 100, 600);
    for (let i = 0; i < 501; i++) many.insertEvent("s1", ev("subagent_created", { id: `a${i}` }));
    for (let i = 0; i < 200; i++) many.insertEvent("s1", filler());
    const created = many.getEvents("s1", 0).filter((e) => e.event.eventType === "subagent_created");
    expect(created).toHaveLength(500);
    expect((created[0].event.data as any).id).toBe("a1"); // a0 was the ignored (oldest) pin
    expect(many.getTrimStats().pinOverflow).toBe(1);
  });

  it("E16: the owner veto keeps a retained Agent tail update the end would otherwise subsume", () => {
    const run = (store: ReturnType<typeof createMemoryEventStore>) => {
      const update = (extra: Record<string, unknown>) =>
        mkUpdate("tc1", baseDetails({ agentId: "a1", ...extra }));
      store.insertEvent("s1", update({})); // creating tick (pinned)
      const tail = store.insertEvent("s1", update({ activity: "writing" })); // retained tail
      // End whose identity does NOT match the tail's subagent: still needed.
      store.insertEvent(
        "s1",
        mkEnd("tc1", { toolName: "Agent", result: "done", details: baseDetails({ agentId: "other", activity: "writing" }) }),
      );
      return store.getEvents("s1", 0).some((e) => e.seq === tail);
    };
    expect(run(createMemoryEventStore(noPin))).toBe(true);
    // Control: with no policy the generic gate subsumes the tail.
    expect(run(createStoreWithoutPolicies(noPin))).toBe(false);
  });

  it("E17: an over-ceiling subagent_delta is stored cut to the owner's bound (envelope, offsets kept)", () => {
    const store = createMemoryEventStore(noPin, undefined, undefined, undefined, CEIL);
    const text = "z".repeat(CEIL * 2);
    store.insertEvent("s1", ev("subagent_delta", { agentId: "a1", blockId: 1, offset: 40, text }));
    const data = last(store).data as any;
    expect(data).toMatchObject({ agentId: "a1", blockId: 1, offset: 40, text: "", omittedLength: text.length });
  });
});
