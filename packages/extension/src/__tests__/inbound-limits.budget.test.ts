/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Inbound bounds BP2: the limiter adds < 1 ms p99 per command (prompt bucket enabled minus disabled, and the
 * bash-concurrency gate). The limiter's functional outcomes stay covered by the blocking cases in
 * `inbound-limits.test.ts`.
 *
 * Split from `inbound-limits.test.ts`. See change: migrate-budget-assertions (B-ext-05, B-ext-06).
 */
import { describe, expect, it, vi } from "vitest";
import { createInboundLimits } from "../inbound-limits.js";
import { run, setup } from "./helpers/inbound-limits-harness.js";

vi.mock("@blackbelt-technology/pi-dashboard-shared/tool-registry/index.js", () => ({
  getDefaultRegistry: () => ({
    resolve: (name: string) => ({ name, ok: false, path: null, source: null, tried: [], resolvedAt: 0 }),
  }),
}));
vi.mock("../bridge.js", () => {
  throw new Error("bridge.ts (the entry point) was loaded by an extracted handler module");
});
vi.mock("../provider-register.js", () => ({
  reloadProviders: vi.fn(async () => ({ added: [], removed: [], changed: [] })),
  buildProviderCatalogue: vi.fn(() => []),
  toModelInfo: vi.fn((m: unknown) => m),
}));
vi.mock("../model-refresh.js", () => ({ refreshAfterCredentialsReload: vi.fn(async () => {}) }));

describe("prompt bucket", () => {
  it("BP2: the limiter adds < 1 ms p99 per command", async () => {
    const p99 = (xs: number[]) => xs.slice().sort((a, b) => a - b)[Math.floor(xs.length * 0.99)];
    const timeAll = async (limits: { takePrompt: (c: object) => boolean }) => {
      const s = setup({ limits: limits as never });
      const times: number[] = [];
      for (let i = 0; i < 10_000; i++) {
        const t0 = performance.now();
        await run(s.h as never, { type: "send_prompt", sessionId: "S1", text: "x" });
        times.push(performance.now() - t0);
      }
      return times;
    };
    // Enabled: a real limiter that never refuses (huge burst). Disabled: gate always opens.
    const enabled = await timeAll(createInboundLimits({ env: { PI_DASHBOARD_BRIDGE_PROMPT_RATE: "1000000/1000000" } }));
    const disabled = await timeAll({ takePrompt: () => true });
    expect(p99(enabled) - p99(disabled)).toBeLessThan(1);

    const limits = createInboundLimits({ env: { PI_DASHBOARD_BRIDGE_MAX_BASH: "4" } });
    const bash: number[] = [];
    for (let i = 0; i < 10_000; i++) {
      const t0 = performance.now();
      limits.tryAcquireBash("s")?.();
      bash.push(performance.now() - t0);
    }
    expect(p99(bash)).toBeLessThan(1);
  });
});
