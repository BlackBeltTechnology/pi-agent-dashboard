/**
 * Timing helpers shared by `scan-perf.budget.test.ts` and `scanner.budget.test.ts` (scan latency budgets, spec
 * untrusted-content-guard "25 ms per 100 KB"). See change: migrate-budget-assertions (B-ucg-01..06).
 */
import { scan } from "../../scanner/scan.js";

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] as number;
}

export function timeScan(input: string): number {
  const t0 = performance.now();
  scan(input, { mode: "strip" });
  return performance.now() - t0;
}

/** Median of 3 timed scans (after a warm-up), normalised to ms per 100 KB of input. */
export const msPer100KB = (input: string): number => {
  scan(input, { mode: "strip" }); // warm-up
  const times = [0, 1, 2].map(() => {
    const t0 = performance.now();
    scan(input, { mode: "strip" });
    return performance.now() - t0;
  });
  times.sort((a, b) => a - b);
  return (times[1] as number) / (input.length / (100 * 1024));
};
