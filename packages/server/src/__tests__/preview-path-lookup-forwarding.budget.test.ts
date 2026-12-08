/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). T.P10 256-entry p95 ≤ 1.2× 1-entry p95 in the same run (hash index, no linear scan). The blocking
 * `preview-path-lookup-forwarding.test.ts` keeps the 256-entry size and the correctness loops. The module-level
 * harness `beforeEach` is not needed here.
 * Split from `preview-path-lookup-forwarding.test.ts`. See change: serve-live-previews-on-capability-origin (test-plan #P10), migrate-budget-assertions.
 */
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import type { PreviewPathStore } from "../live-server/preview-path-store.js";
import { stores } from "./helpers/preview-path-stores-kit.js";

describe("T.P10 / #P10 — pid lookup under cap", () => {
  const p95 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)];

  it("T.P10 256-entry p95 ≤ 1.2× 1-entry p95 in the same run (hash index, no linear scan); unknown-dominated mix", async () => {
    const one = stores(1);
    const many = stores(256);
    expect(many.s.size()).toBe(256);
    // Unknown pids are well-shaped (so they reach the hash lookup) and never live.
    const unknown = Array.from({ length: 900 }, (_, i) => `U${String(i).padStart(21, "x")}`);
    const batch = (st: { s: PreviewPathStore; live: string[] }) => {
      const t0 = performance.now();
      for (let i = 0; i < 1000; i++) {
        // 90% unknown, 10% valid
        const probe = i % 10 === 0 ? st.live[(i / 10) % st.live.length] : unknown[i % unknown.length];
        st.s.validate(probe, { genuinelyLocal: true });
      }
      return performance.now() - t0;
    };
    for (let w = 0; w < 20; w++) {
      batch(one);
      batch(many);
    }
    const tOne: number[] = [];
    const tMany: number[] = [];
    // 400 interleaved batches × 1000 lookups per store (400k lookups each); interleaving cancels drift / GC bias.
    for (let b = 0; b < 400; b++) {
      tOne.push(batch(one));
      tMany.push(batch(many));
    }
    expect(p95(tMany)).toBeLessThanOrEqual(p95(tOne) * 1.2);
    // correctness under the same workload: every live pid still resolves, unknown ones never do
    for (const l of many.live) expect(many.s.validate(l, { genuinelyLocal: true })?.tier).toBe(5);
    for (const u of unknown.slice(0, 50)) expect(many.s.validate(u, { genuinelyLocal: true })).toBeNull();
  }, 60_000);
});
