/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — bounded size measurement (5 MB event inserted in < 50 ms) and P3 — the resident completeness scan over 50k
 * events stays under 50 ms. P1 is a timed copy of the case in `memory-event-store.test.ts` (which keeps the ceiling +
 * no-full-stringify outcome); P3 moved whole.
 * See change: migrate-budget-assertions.
 */
import type { DashboardEvent } from "@blackbelt-technology/pi-dashboard-shared/types.js";
import { describe, expect, it, vi } from "vitest";
import { createMemoryEventStore as createStoreRaw } from "../persistence/memory-event-store.js";
import { createSubagentsPolicyRegistry } from "./setup/subagents-reducer-slice.js";

const subagentsRegistry = createSubagentsPolicyRegistry();
const createMemoryEventStore = (...a: Parameters<typeof createStoreRaw>) =>
  createStoreRaw(a[0], a[1], a[2], a[3], a[4], a[5], a[6], (e) => subagentsRegistry.resolveStorePolicy(e));

function makeEvent(type: string = "test"): DashboardEvent {
  return { eventType: type, timestamp: Date.now(), data: {} };
}

describe("memory-event-store — latency", () => {
  const neverPinned = () => false;

  describe("subagent-timeline bounding (no head+tail reduction)", () => {
    const CEIL = 20_000;
    const bytesOf = (data: unknown) => Buffer.byteLength(JSON.stringify(data));

    it("P1: size measurement is bounded and never full-stringifies oversized data", () => {
      const spy = vi.spyOn(JSON, "stringify");
      const store = createMemoryEventStore(neverPinned, undefined, undefined, undefined, CEIL);
      const event: DashboardEvent = {
        eventType: "message_start",
        timestamp: Date.now(),
        data: { huge: "S".repeat(5_000_000) },
      };
      const start = performance.now();
      store.insertEvent("s1", event);
      const elapsed = performance.now() - start;
      const stored = store.getEvent("s1", 1) as any;
      expect(bytesOf(stored.data)).toBeLessThanOrEqual(CEIL);
      // No stringify call was made on the 5MB string by the store.
      for (const call of spy.mock.calls) {
        const arg = call[0];
        const asStr = typeof arg === "string" ? arg : "";
        expect(asStr.length).toBeLessThan(1_000_000);
      }
      expect(elapsed).toBeLessThan(50);
      spy.mockRestore();
    });
  });

  describe("streamed subagent timeline (subagent_entry / subagent_delta)", () => {
    const CEIL = 20_000;
    const big = (i: number) => ({ kind: "tool", toolName: "Read", input: { i }, output: "X".repeat(400), ts: i });
    const entryEv = (agentId: string, index: number, blockId?: number): DashboardEvent => ({
      eventType: "subagent_entry",
      timestamp: 1,
      data: { v: 1, agentId, toolCallId: "tc", index, entry: big(index), ...(blockId !== undefined ? { blockId } : {}) },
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

    it("P3: the resident completeness scan over 50k events stays under 50 ms", () => {
      const store = createMemoryEventStore(neverPinned, 100, 60_000, undefined, CEIL);
      for (let i = 0; i < 50_000; i++) store.insertEvent("s1", makeEvent("noise"));
      for (let i = 0; i < 60; i++) store.insertEvent("s1", entryEv("a", i));
      const t0 = performance.now();
      store.insertEvent("s1", completed("a", 60));
      expect(performance.now() - t0).toBeLessThan(50);
    });
  });
});
