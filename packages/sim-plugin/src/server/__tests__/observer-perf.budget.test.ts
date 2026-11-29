// @vitest-environment node
/**
 * P3: the dashboard stays responsive while the observation worker runs over
 * the P1 corpus — `/api/health` p95 < 500 ms over ≥ 200 samples. Nightly lane.
 * The measurement runs in a child process (helpers/p3-probe.ts): the vitest
 * fork itself injects periodic ~480 ms stalls that a production server does
 * not have. See change: add-self-improvement-memory.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const probe = path.join(path.dirname(fileURLToPath(import.meta.url)), "helpers", "p3-probe.ts");

describe("P3 responsiveness during observation", () => {
  it("/api/health p95 < 500 ms with ≥ 200 samples", () => {
    const r = spawnSync(process.execPath, ["--import", "tsx", probe, "6100"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
    expect(r.status, r.stderr).toBe(0);
    const { samples, eldMaxMs, lastRun } = JSON.parse(r.stdout.trim().split("\n").pop() as string) as {
      samples: number[];
      eldMaxMs: number;
      lastRun: { sessions: number; error?: string };
    };
    const sorted = [...samples].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    console.log(`P3 ${samples.length} samples, p95 ${p95.toFixed(1)} ms, event-loop max ${eldMaxMs.toFixed(0)} ms, ${lastRun.sessions} sessions`);
    expect(lastRun.error).toBeUndefined();
    expect(lastRun.sessions).toBe(6100);
    expect(samples.length).toBeGreaterThanOrEqual(200);
    expect(p95).toBeLessThan(500);
  }, 40 * 60 * 1000);
});
