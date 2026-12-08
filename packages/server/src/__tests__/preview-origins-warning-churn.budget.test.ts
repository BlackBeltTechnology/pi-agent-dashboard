/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). T.P20 — 200 alternating invalid/valid writes finish within 10 s (copy of the blocking case with the bound),
 * and evaluation time per write with the warning path live is ≤ 1.2× the same churn with nothing to warn about.
 * Module state `tmp`/`origHome` is copied (reassigned in `beforeEach`).
 * Split from `preview-origins-warning-churn.test.ts`. See change: serve-live-previews-on-capability-origin (D10; task 4.3; test-plan #P20, Q21, Q48), migrate-budget-assertions.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getResolvedPreviewOrigins,
  resetConfigSnapshot,
  setPreviewOriginsRuntime,
} from "../config-snapshot.js";
import { HOST, INVALID, makeConfigWriter, SEPARATE, SHARED, sharedWarnings } from "./helpers/preview-origins-churn-kit.js";

let tmp: string;
let origHome: string | undefined;
const writer = makeConfigWriter(() => tmp);
const write = writer.write;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "po-churn-"));
  origHome = process.env.HOME;
  process.env.HOME = tmp;
  writer.reset();
  resetConfigSnapshot();
  setPreviewOriginsRuntime({});
});
afterEach(() => {
  process.env.HOME = origHome;
  vi.restoreAllMocks();
  setPreviewOriginsRuntime({});
  resetConfigSnapshot();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("T.P20 — warning storm on config churn", () => {
  it("200 alternating invalid/valid shared-parent writes within 10 s: exactly one warning per effective change into the shared state, none otherwise", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const started = performance.now();
    let effectiveChanges = 0; // writes that moved the resolved state INTO "tier 2 + shared parent"
    for (let i = 0; i < 200; i++) {
      const shared = i % 2 === 1; // 0: invalid, 1: shared, 2: invalid, …
      write(shared ? SHARED : INVALID);
      const before = sharedWarnings(warn).length;
      getResolvedPreviewOrigins();
      const emitted = sharedWarnings(warn).length - before;
      if (shared) {
        effectiveChanges++;
        expect(emitted, `write ${i}`).toBe(1);
      } else expect(emitted, `write ${i}`).toBe(0);
    }
    const elapsedMs = performance.now() - started;
    expect(effectiveChanges).toBe(100);
    expect(sharedWarnings(warn)).toHaveLength(100); // ≤ 1 per effective change, never a storm
    expect(elapsedMs).toBeLessThan(10_000); // the window of the workload
    // every line names the dashboard host once (one forHosts entry ⇒ one line per change)
    expect(sharedWarnings(warn).every((c) => String(c[0]).includes(HOST))).toBe(true);
  });

  it("evaluation time per write with the warning path live is ≤ 1.2× the same churn with nothing to warn about (same run)", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

    /** Mean µs of `getResolvedPreviewOrigins()` right after a write, over a 200-write alternating run. */
    const run = (valid: object): number => {
      resetConfigSnapshot();
      let total = 0;
      for (let i = 0; i < 200; i++) {
        write(i % 2 === 1 ? valid : INVALID);
        const t0 = process.hrtime.bigint();
        getResolvedPreviewOrigins();
        total += Number(process.hrtime.bigint() - t0);
      }
      return total / 200 / 1000;
    };

    // warm both paths, then alternate rounds so drift hits both equally
    run(SHARED);
    run(SEPARATE);
    const withWarning: number[] = [];
    const without: number[] = [];
    for (let round = 0; round < 9; round++) {
      if (round % 2 === 0) {
        withWarning.push(run(SHARED));
        without.push(run(SEPARATE));
      } else {
        without.push(run(SEPARATE));
        withWarning.push(run(SHARED));
      }
    }
    const w = median(withWarning);
    const b = median(without);
    process.stderr.write(`[P20] 200 writes/round × 9 rounds: eval with warning median=${w.toFixed(1)}µs, without=${b.toFixed(1)}µs, ratio=${(w / b).toFixed(3)}\n`);
    expect(w).toBeLessThanOrEqual(b * 1.2);
  }, 120_000);
});
