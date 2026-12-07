/**
 * Reconcile latency baseline (test-plan P1, task 9.19 / 3.7). Needs a REAL `codegraph` (resolved via the
 * ladder, e.g. CODEGRAPH_BIN) — skipped without one. Per design C3 there is NO pre-set threshold: the
 * test records the observed p95 of the latency added by the pre-query status+reconcile step, and asserts
 * only a loose sanity ceiling so a pathological regression still goes red. The measured baseline is
 * written into the change's tasks.md (3.7).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createDriver } from "@blackbelt-technology/pi-dashboard-codegraph-driver";
import { describe, expect, it } from "vitest";
import { createLifecycle } from "../lifecycle.js";

const driver = createDriver();
const available = await driver.resolve().then((r) => r.kind === "ok");

describe.skipIf(!available)("reconcile latency baseline (real codegraph)", () => {
  it("P1: 100 explores on a warm index — records the p95 added latency", async () => {
    const cwd = mkdtempSync(path.join(tmpdir(), "cg-latency-"));
    mkdirSync(path.join(cwd, "src"));
    execFileSync("git", ["init", "-q", "."], { cwd });
    for (let i = 0; i < 20; i++) writeFileSync(path.join(cwd, "src", `m${i}.ts`), `export function f${i}() { return ${i === 0 ? 0 : `f${i - 1}()`}; }\n`);
    expect((await driver.init(cwd)).kind).toBe("ok");

    const lc = createLifecycle(driver);
    const added: number[] = [];
    for (let i = 0; i < 100; i++) {
      const r = await lc.explore(cwd, "f10 f11");
      expect(r.kind).toBe("result");
      added.push(Number(r.details.reconcileMs ?? 0));
    }
    added.sort((a, b) => a - b);
    const p95 = added[Math.floor(added.length * 0.95) - 1] ?? 0;
    const line = `[codegraph-latency] reconcile-added p95=${p95}ms p50=${added[49]}ms max=${added.at(-1)}ms (100 explores, warm index, no pending changes)`;
    console.log(line);
    if (process.env.CODEGRAPH_LATENCY_OUT) writeFileSync(process.env.CODEGRAPH_LATENCY_OUT, `${line}\n`);
    expect(p95).toBeLessThan(5_000); // sanity ceiling only — NOT a performance threshold
  }, 300_000);
});
