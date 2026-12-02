/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — `findOpenToolCalls` scans a store-cap stream (20 000 events) in under 10 ms (25 ms for the
 * 50 000-event `findBackfillOpenToolCalls` suffix). The two timing-only cases moved whole from
 * `open-tool-calls.test.ts`; `stored`, `ev` and `start` are copied from it (three one-line fixtures).
 *
 * Split from `open-tool-calls.test.ts`. See change: migrate-budget-assertions (heal-orphaned-tool-cards-on-session-end).
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it } from "vitest";
import { createSubagentsPolicyRegistry } from "../../__tests__/setup/subagents-reducer-slice.js";
import type { StoredEvent } from "../../persistence/memory-event-store.js";
import { findBackfillOpenToolCalls, findOpenToolCalls as findOpenToolCallsRaw, type ToolIdentityResolver } from "../open-tool-calls.js";

const registry = createSubagentsPolicyRegistry();
const resolveIdentity: ToolIdentityResolver = (toolName, update) =>
  registry.resolveToolStorePolicy(toolName)?.identity?.(update);
const findOpenToolCalls = (events: StoredEvent[]) => findOpenToolCallsRaw(events, resolveIdentity);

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

describe("findOpenToolCalls — cost", () => {
  it("scans a full store-cap stream in under 10 ms (#P1)", () => {
    const events = stored(
      Array.from({ length: 20_000 }, (_, i) => start(`t-${i}`, "bash")),
    );
    findOpenToolCalls(events); // warm-up: the first call pays JIT cost
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      findOpenToolCalls(events);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    // 10 ms is the design bound (test-plan #P1). Shared CI runners measured a
    // median of 11.4 ms (nightly 2026-10-22); allow headroom there, still an
    // order of magnitude below anything that would need a scan limit.
    expect(times[2]).toBeLessThan(process.env.CI ? 30 : 10);
  });
});

describe("findBackfillOpenToolCalls — cost", () => {
  const upd = (toolCallId: string) => ev("tool_execution_update", { toolCallId });

  it("scans a 50,000-event suffix in under 25 ms (test-plan #P1)", () => {
    const suffix = stored([
      ...Array.from({ length: 20 }, (_, i) => start(`c-${i}`, "bash")),
      ...Array.from({ length: 49_980 }, (_, i) => upd(`c-${i % 20}`)),
    ]);
    const candidates = Array.from({ length: 20 }, (_, i) => `c-${i}`);
    expect(findBackfillOpenToolCalls(candidates, suffix)).toHaveLength(20); // warm-up
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t0 = performance.now();
      findBackfillOpenToolCalls(candidates, suffix);
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    expect(times[2]).toBeLessThan(25);
  });
});
