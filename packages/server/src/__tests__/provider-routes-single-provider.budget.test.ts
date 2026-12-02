/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P1: with the upstream stalled, 20 PATCH responses stay p95 < 300 ms
 * (spec custom-provider-crud: p95 < 300 ms). Each PATCH answers 200 in the blocking `provider-routes-single-provider.test.ts`
 * ("single probe" case).
 * Split from `provider-routes-single-provider.test.ts`. See change: redesign-providers-settings-page (D3), migrate-budget-assertions.
 */
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearProviderHealth } from "../routes/provider-health-cache.js";
import { buildApp, PROVIDERS_PATH, writeFixture } from "./helpers/provider-routes-single-kit.js";
import { startStalledUpstream } from "./stalled-upstream.js";

vi.mock("../model-proxy/registry-singleton.js", () => ({
  refreshModelRegistry: vi.fn().mockResolvedValue(undefined),
}));

let backup: string | null = null;
beforeEach(() => {
  try { backup = readFileSync(PROVIDERS_PATH, "utf-8"); } catch { backup = null; }
  clearProviderHealth();
});
afterEach(() => {
  try {
    if (backup !== null) writeFileSync(PROVIDERS_PATH, backup);
    else rmSync(PROVIDERS_PATH, { force: true });
  } catch {}
  clearProviderHealth();
});

describe("PATCH /api/providers/:name — single-provider writes (budget)", () => {
  it("P1: with the upstream stalled, 20 PATCH responses stay p95 < 300 ms", async () => {
    const stalled = await startStalledUpstream();
    try {
      writeFixture({ slow: { baseUrl: stalled.url, apiKey: "sk-slow", api: "openai-completions" } });
      const { app } = await buildApp();

      const durations: number[] = [];
      for (let i = 0; i < 20; i++) {
        const t0 = Date.now();
        const res = await app.inject({
          method: "PATCH",
          url: "/api/providers/slow",
          payload: { apiKey: `sk-${i}` },
        });
        durations.push(Date.now() - t0);
        expect(res.statusCode).toBe(200);
      }
      durations.sort((a, b) => a - b);
      const p95 = durations[Math.min(durations.length - 1, Math.ceil(0.95 * durations.length) - 1)];
      expect(p95).toBeLessThan(300);
      await app.close();
    } finally {
      await stalled.close();
    }
  }, 30_000);
});
