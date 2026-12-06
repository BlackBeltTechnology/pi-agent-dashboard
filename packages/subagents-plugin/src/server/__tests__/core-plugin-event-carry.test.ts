// @vitest-environment node
/**
 * Moved from the core server suite (same assertions, subagents-specific blocks only): these assert the REAL
 * subagents store / delivery / replay-carry policies, which core suites no longer register (they use the
 * fixture plugin). Core keeps the generic remainder. See change: externalize-flows-and-subagents (task 5.2).
 */
/**
 * Windowed-replay plugin carry — test-plan E19-E21, E23, P2/P3, F3, X1 for
 * change: move-subagents-to-plugin (D2). Drives `sendEventBatches` (the sole
 * emitter of `history_window` + `event_replay`) with the process-wide plugin
 * policy registry swapped for an isolated one.
 */
import type { ServerToBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sendEventBatches } from "../../../../server/src/browser-handlers/subscription-handler.js";
import type { StoredEvent } from "../../../../server/src/persistence/memory-event-store.js";
import { createPluginPolicyRegistry, resetPluginPolicyRegistry } from "../../../../server/src/plugin-policy-registry.js";
import { createSubagentsReplayCarry } from "../../test-support/server-policy-slice.js";

const ev = (eventType: string, data: Record<string, unknown> = {}, ts = 1): DashboardEvent => ({ eventType, timestamp: ts, data });
const stored = (seq: number, e: DashboardEvent): StoredEvent => ({ bytes: 0, seq, event: e });

/** 3000 non-compactable fillers; `extra` replaces the filler at its seq. */
function stream(extra: StoredEvent[] = [], n = 3000): StoredEvent[] {
  const out = Array.from({ length: n }, (_, i) => stored(i + 1, ev("tool_execution_end", {}, i + 1)));
  for (const x of extra) out[x.seq - 1] = x;
  return out;
}

const openWs = (bufferedAmount = 0) => ({ readyState: 1, OPEN: 1, bufferedAmount }) as any;

async function deliver(events: StoredEvent[], limit = 500, ws = openWs()) {
  const sent: ServerToBrowserMessage[] = [];
  await sendEventBatches(ws, "S", events, (_w, m) => sent.push(m), limit);
  const carries = sent.filter((m): m is Extract<ServerToBrowserMessage, { type: "plugin_event_carry" }> => m.type === "plugin_event_carry");
  return { sent, carries };
}

function install() {
  const r = createPluginPolicyRegistry();
  r.setOwnership("subagents", { eventTypes: ["subagent_*"], tools: [] });
  r.setOwnership("other", { eventTypes: ["other_*"], tools: [] });
  resetPluginPolicyRegistry(r);
  return r;
}

afterEach(() => {
  resetPluginPolicyRegistry();
  vi.restoreAllMocks();
});

const owned = (seq: number, type = "subagent_created", data: Record<string, unknown> = { id: `a${seq}` }) => stored(seq, ev(type, data, seq));

describe("plugin_event_carry", () => {

  it("E23: a trimmed gap carries the pinned identity, no error, no missing entries", async () => {
    const r = install();
    r.registerReplayCarry("subagents", createSubagentsReplayCarry());
    // Gap holds only a1's pinned created + started; its entries were trimmed.
    const events = stream([owned(900, "subagent_created", { id: "a1" }), owned(901, "subagent_started", { id: "a1" })]).filter(
      (e) => e.seq <= 100 || e.seq === 900 || e.seq === 901 || e.seq > 2500,
    );
    const { carries } = await deliver(events);
    expect(carries).toHaveLength(1);
    expect(carries[0].events.map((e) => e.event.eventType)).toEqual(["subagent_created", "subagent_started"]);
  });
});
