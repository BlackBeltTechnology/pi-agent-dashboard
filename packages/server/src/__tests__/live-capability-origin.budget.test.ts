/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P2 — lookup is hash-indexed: 100k mixed lookups against a 1,024-entry store stay within 1.2x of the 1-entry
 * store. Moved from `live-capability-origin.test.ts` (the store behaviour stays covered there).
 * See change: migrate-budget-assertions.
 */
import { describe, expect, it } from "vitest";
import {
  type CapabilityPrincipal,
  LiveCapabilityStore,
  type LiveCapabilityStoreOptions,
  type MintOptions,
} from "../live-server/live-capability.js";
import { hashPreviewKey } from "../live-server/preview-origin.js";

const t = 1_000_000;
const clock = { now: () => t };
const store = (extra: LiveCapabilityStoreOptions = {}) => new LiveCapabilityStore({ now: clock.now, ...extra });
const tier1 = (ancestors = ["http://localhost:8000"]): MintOptions => ({
  preview: {
    tier: 1,
    ancestors,
    buildOrigin: (l) => ({ origin: `http://${l}.localhost:8000`, originHost: `${l}.localhost:8000` }),
  },
});
const hostOf = (label: string) => `${label}.localhost:8000`;

describe("P2: lookup is hash-indexed", () => {
  it("100k mixed lookups against a 1,024-entry store stay within 1.2× of the 1-entry store (same run)", () => {
    const fill = (n: number) => {
      const s = store();
      const labels: string[] = [];
      for (let i = 0; i < n; i++) {
        const p: CapabilityPrincipal = { kind: "session", tier: "control", sessionKey: `s${i}` };
        labels.push(s.mint("t", p, tier1()).token);
      }
      return { s, labels };
    };
    // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: moved verbatim from the blocking file; a flat measurement loop
    const bench = (n: number) => {
      const { s, labels } = fill(n);
      const hashes = labels.map(hashPreviewKey);
      const samples: number[] = [];
      for (let i = 0; i < 100_000; i++) {
        const k = i % hashes.length;
        const mode = i % 4;
        const t0 = performance.now();
        if (mode === 0) s.lookupByHost(hashes[k], hostOf(labels[k]), true);
        else if (mode === 1) s.lookupByHost(hashPreviewKey(`miss${i}`), hostOf(labels[k]), true);
        else if (mode === 2) s.lookupByHost(hashes[k], `${labels[k]}.localhost:8001`, true);
        else s.lookupByHost(hashes[k], `x${labels[k]}.localhost:8000`, true);
        if (i % 50 === 0) samples.push(performance.now() - t0);
      }
      samples.sort((a, b) => a - b);
      return samples[Math.floor(samples.length * 0.95)];
    };
    const small = bench(1);
    const large = bench(1024);
    // generous noise floor: both are microsecond-scale; a linear scan would be ~1000×
    expect(large).toBeLessThanOrEqual(Math.max(small * 1.2, 0.05));
  });
});
