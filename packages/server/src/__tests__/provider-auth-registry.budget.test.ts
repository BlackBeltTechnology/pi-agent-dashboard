/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). P1: registry build p95 < 1500 ms over five builds (the registry-built-without-error outcome is asserted by
 * the blocking `provider-auth-registry.test.ts`).
 *
 * Split from `provider-auth-registry.test.ts`. See change: delegate-provider-oauth-to-pi-ai (D1, D3), migrate-budget-assertions.
 */

import { beforeAll, describe, expect, it } from "vitest";
import {
  getRegistryError,
  initOAuthRegistry,
  oauthRegistryReady,
  setOAuthRegistryRuntimeSource,
} from "../auth/provider-auth-registry.js";
import { getServerModelRuntime } from "../model-proxy/server-model-runtime.js";

beforeAll(async () => {
  // server.ts wires the single runtime in at boot.
  setOAuthRegistryRuntimeSource(getServerModelRuntime);
  await oauthRegistryReady();
});

describe("P1: registry build latency", () => {
  it("p95 stays under the 1500 ms ceiling over five builds", async () => {
    const samples: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = performance.now();
      await initOAuthRegistry();
      samples.push(performance.now() - t0);
    }
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.min(samples.length - 1, Math.ceil(samples.length * 0.95) - 1)];
    expect(getRegistryError()).toBeNull();
    expect(p95).toBeLessThan(1500);
  }, 30_000);
});
