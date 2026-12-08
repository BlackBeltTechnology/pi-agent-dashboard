/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Pre-spawn latency budgets P1 (stat path) and P2 (shim-probe path). Moved whole from
 * `native-module-abi.test.ts`; the drift / probe-per-v8-entry semantics stay covered there by E12.
 *
 * See change: migrate-budget-assertions (B-shared-11, B-shared-12).
 */
import path from "node:path";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import {
  checkManifestDrift,
  findAbiMismatches,
  type NativeModuleEntry,
  type NativeModuleManifest,
  type ProbeOutcome,
} from "../platform/native-module-abi.js";

/** p95 of per-iteration durations (test-plan P1/P2 timing glue). */
function p95(durations: number[]): number {
  const sorted = [...durations].sort((a, b) => a - b);
  return sorted[Math.ceil(0.95 * sorted.length) - 1];
}

/** 100-entry synthetic manifest backed by an in-memory stat map. */
function hundredEntryManifest(): { manifest: NativeModuleManifest; stat: (p: string) => { size: number; mtimeMs: number } | null } {
  const sigs = new Map<string, { size: number; mtimeMs: number }>();
  const entries: NativeModuleEntry[] = [];
  for (let i = 0; i < 100; i++) {
    const p = path.join(`/fake-tree/pkg-${i}`, "build", "Release", `mod-${i}.node`);
    const sig = { size: 1000 + i, mtimeMs: 1_700_000_000_000 + i };
    sigs.set(p, sig);
    entries.push({ path: p, size: sig.size, mtimeMs: sig.mtimeMs, classification: i % 2 === 0 ? "v8" : "napi" });
  }
  return {
    manifest: { treeRoot: "/fake-tree", scannedAt: new Date().toISOString(), entries },
    stat: (p) => sigs.get(p) ?? null,
  };
}

describe("pre-spawn latency budgets", () => {
  it("P1: stat path p95 < 50ms over a 100-entry manifest, 100 iterations (test-plan P1 / task 9.16)", () => {
    const { manifest, stat } = hundredEntryManifest();
    const durations: number[] = [];
    for (let i = 0; i < 100; i++) {
      const start = performance.now();
      const result = checkManifestDrift(manifest, { stat });
      durations.push(performance.now() - start);
      // Unchanged signatures → the cheap path: no drift, fresh manifest kept.
      if (i === 0) {
        expect(result.driftedPaths).toEqual([]);
        expect(result.fresh.entries).toHaveLength(100);
      }
    }
    expect(durations.length).toBe(100);
    expect(p95(durations)).toBeLessThan(50);
  });

  it("P2: shim-probe path p95 < 250ms over a 100-entry manifest, 20 iterations (test-plan P2 / task 9.17)", () => {
    // Shim-shaped resolution forces the per-spawn probe; the equivalent
    // workload here is drift re-stat + full re-evaluation with a probe
    // injection that resolves instantly.
    const { manifest, stat } = hundredEntryManifest();
    let probeCalls = 0;
    const probe = (): ProbeOutcome => {
      probeCalls++;
      return { compatible: false, builtAbi: 999, requiredAbi: 137, raw: "" };
    };
    const durations: number[] = [];
    for (let i = 0; i < 20; i++) {
      const start = performance.now();
      checkManifestDrift(manifest, { stat });
      const rows = findAbiMismatches(manifest.entries, 137, { nodeBinary: "/fake/node", probe, stat });
      durations.push(performance.now() - start);
      if (i === 0) {
        // Only the 50 v8 entries probe; the 50 napi entries never do.
        expect(rows).toHaveLength(50);
      }
    }
    expect(durations.length).toBe(20);
    expect(probeCalls).toBe(50 * 20);
    expect(p95(durations)).toBeLessThan(250);
  });
});
