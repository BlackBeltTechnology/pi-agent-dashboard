// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
/**
 * Pure open-tool-call / open-subagent derivation over a stored event stream.
 *
 * Folded 1:1 from the change's test-plan manifest: E1–E7 and P1.
 * See change: heal-orphaned-tool-cards-on-session-end.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createSubagentsPolicyRegistry } from "../../test-support/server-policy-slice.js";
import type { StoredEvent } from "../../../../server/src/persistence/memory-event-store.js";
import { findBackfillOpenToolCalls, findOpenToolCalls as findOpenToolCallsRaw, type ToolIdentityResolver } from "../../../../server/src/session/open-tool-calls.js";

/**
 * The claiming plugin's store-policy `identity` hook recovers a claimed tool's
 * identity (the heal names no plugin field). Here: the real subagents policy.
 * See change: move-subagents-to-plugin (D3, task 5.3).
 */
const registry = createSubagentsPolicyRegistry();
const resolveIdentity: ToolIdentityResolver = (toolName, update) =>
  registry.resolveToolStorePolicy(toolName)?.identity?.(update);
const findOpenToolCalls = (events: StoredEvent[]) => findOpenToolCallsRaw(events, resolveIdentity);
const AGENT_ID = (id: string) => ({ identity: { details: { agentId: id } } });

/** Wrap bare events into the store's `{seq, event}` shape, seq ascending. */
function stored(events: DashboardEvent[]): StoredEvent[] {
  return events.map((event, i) => ({ seq: i + 1, event, bytes: 0 }));
}

const ev = (eventType: string, data: Record<string, unknown>): DashboardEvent => ({
  eventType,
  timestamp: 1_000,
  data,
});

const start = (toolCallId: string, toolName: string) =>
  ev("tool_execution_start", { toolCallId, toolName });
const end = (toolCallId: string, extra: Record<string, unknown> = {}) =>
  ev("tool_execution_end", { toolCallId, ...extra });

/**
 * A `tool_execution_update` copied VERBATIM from a recorded dashboard stream
 * (captured off the live browser gateway). The `agentId` sits at
 * `data.partialResult.details.agentId`; a hand-shaped fixture could encode the
 * wrong path and go green while production stays broken (design D2).
 */
const RECORDED_UPDATE = JSON.parse(
  readFileSync(join(__dirname, "../../../../server/src/__fixtures__/recorded-agent-tool-update.json"), "utf8"),
) as { seq: number; event: DashboardEvent; bytes: number };

/** The recorded update re-pointed at a test tool-call id / agent id. */
function recordedUpdate(toolCallId: string, agentId: string): DashboardEvent {
  const src = RECORDED_UPDATE.event;
  const data = src.data as Record<string, unknown>;
  const partial = data.partialResult as Record<string, unknown>;
  const details = partial.details as Record<string, unknown>;
  return {
    ...src,
    data: {
      ...data,
      toolCallId,
      partialResult: { ...partial, details: { ...details, agentId } },
    },
  };
}

describe("findOpenToolCalls", () => {
  it("returns every unclosed start of the last turn, with the Agent's agentId (#E1)", () => {
    const events = stored([
      ev("agent_start", {}),
      start("A", "Agent"),
      recordedUpdate("A", "ag-1"),
      start("B", "bash"),
    ]);
    expect(findOpenToolCalls(events)).toEqual([
      { toolCallId: "A", toolName: "Agent", ...AGENT_ID("ag-1") },
      { toolCallId: "B", toolName: "bash" },
    ]);
  });

  it("reads agentId from the nested recorded path, not a flat data.details (#E2)", () => {
    const nested = stored([ev("agent_start", {}), start("A", "Agent"), recordedUpdate("A", "ag-1")]);
    expect(findOpenToolCalls(nested)[0].identity).toEqual({ details: { agentId: "ag-1" } });

    const flat = stored([
      ev("agent_start", {}),
      start("A", "Agent"),
      ev("tool_execution_update", { toolCallId: "A", details: { agentId: "ag-1" } }),
    ]);
    expect(findOpenToolCalls(flat)[0].identity).toBeUndefined();
  });
});

// A live bridge replay leaves its in-flight tail open and re-announces the
// running turn with a SYNTHETIC agent_start after the replay. That marked start
// must not bound the scan, or a real death never heals the tail.
// See change: fix-replay-fabricates-orphan-end-for-live-calls (D4).
describe("findOpenToolCalls — synthetic reconnect agent_start", () => {
  it("walks past a synthetic agent_start (test-plan #E7)", () => {
    const events = stored([
      ev("agent_start", {}),
      start("A", "Agent"),
      recordedUpdate("A", "ag-1"),
      ev("agent_start", { synthetic: true }),
    ]);
    expect(findOpenToolCalls(events)).toEqual([{ toolCallId: "A", toolName: "Agent", ...AGENT_ID("ag-1") }]);
  });
});
