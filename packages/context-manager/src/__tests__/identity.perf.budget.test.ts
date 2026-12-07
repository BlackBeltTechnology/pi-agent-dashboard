// Identity-check budget (test-plan #P2), timed like the P1 scenario of kb-extension's
// doctrine-hook.test.ts: 150 registered tools, 1,000 epochs with a warm cache
// (p95 < 2 ms) and one cold check (< 50 ms).
// See change: context-manager-kernel (task 4.3).
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createIdentityCache, findOverlap } from "../identity.js";
import { createKernelState, type KernelCtx, type KernelPi, type ToolInfoLike } from "../state.js";

let root: string;
const tools: ToolInfoLike[] = [];

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "cm-identity-perf-"));
  // 150 tools: a third npm-sourced, the rest path-sourced in 25 package dirs of unrelated names.
  for (let p = 0; p < 25; p++) {
    mkdirSync(join(root, `pkg${p}`, "dist", "deep"), { recursive: true });
    writeFileSync(join(root, `pkg${p}`, "package.json"), JSON.stringify({ name: `unrelated-${p}` }));
  }
  for (let i = 0; i < 150; i++) {
    tools.push(
      i % 3 === 0
        ? { name: `t${i}`, sourceInfo: { source: `npm:unrelated-npm-${i}@1.0.0`, path: join(root, `npm${i}`, "index.ts") } }
        : { name: `t${i}`, sourceInfo: { source: "local", path: join(root, `pkg${i % 25}`, "dist", "deep", `e${i}.js`) } },
    );
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const makePi = (): KernelPi => ({
  getAllTools: () => tools,
  getActiveTools: () => ["read"],
  setActiveTools: () => {},
  registerTool: () => {},
});
const ctx = (): KernelCtx => ({ cwd: root, sessionManager: {}, ui: { notify: () => {} } });

const timed = (fn: () => void): number => {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
};

describe("identity-check budget (P2)", () => {
  it("cold check < 50 ms (best of 5 cold caches, to reject scheduler noise from parallel test forks)", () => {
    const samples = Array.from({ length: 5 }, () => timed(() => expect(findOverlap(tools, createIdentityCache())).toBeUndefined()));
    expect(Math.min(...samples)).toBeLessThan(50);
  });

  it("warm p95 over 1,000 epochs with 150 tools < 2 ms", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const c = ctx();
    const kernel = createKernelState(makePi(), { resolveFlag: () => true, cache: createIdentityCache() });
    expect(kernel.start(c)).toBe("active"); // cold, fills the cache

    const samples: number[] = [];
    for (let i = 0; i < 1000; i++) samples.push(timed(() => kernel.resolveState(c, {})));
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.ceil(samples.length * 0.95) - 1] ?? Number.NaN;

    expect(kernel.resolveState(c, {})).toBe("active");
    expect(p95).toBeLessThan(2);
    vi.restoreAllMocks();
  });
});
