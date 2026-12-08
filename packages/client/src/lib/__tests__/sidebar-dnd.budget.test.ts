/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * `compatibleClosestCenter` #P1: p95 < 2 ms over ~420 droppables (it runs on every pointer move). Its
 * type-compatibility filtering stays covered by the blocking cases in `sidebar-dnd.test.ts`.
 *
 * Moved from `sidebar-dnd.test.ts` (node-listed source, so this file is node-listed too).
 * See change: migrate-budget-assertions (B-client-07).
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@dnd-kit/core", () => ({
  closestCenter: (args: { droppableContainers: unknown[] }) => args.droppableContainers,
}));

import { compatibleClosestCenter } from "../layout/sidebar-dnd.js";

// #P1 — the matrix runs on EVERY pointer move; it must stay cheap on a
// realistically large sidebar.
describe("compatibleClosestCenter performance", () => {
  it("stays under 2 ms p95 over ~420 droppables", () => {
    const containers: unknown[] = [];
    for (let w = 0; w < 20; w++) {
      containers.push({ data: { current: { type: "workspace" } } });
      containers.push({ data: { current: { type: "workspace-header", wsId: `w${w}` } } });
      for (let f = 0; f < 20; f++) {
        containers.push({ data: { current: { type: "workspace-folder", wsId: `w${w}` } } });
      }
    }
    const active = { data: { current: { type: "workspace-folder" } } };
    const samples: number[] = [];
    for (let i = 0; i < 1000; i++) {
      const t0 = performance.now();
      compatibleClosestCenter({ active, droppableContainers: containers } as never);
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    expect(samples[Math.floor(samples.length * 0.95)]).toBeLessThan(2);
  });
});
