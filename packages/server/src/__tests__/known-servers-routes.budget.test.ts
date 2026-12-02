/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — a slow lookup plus a hanging HTTP answer stays within the dns + http budgets. Timed copy of the case in
 * `known-servers-routes.test.ts`, which keeps the `timeout` outcome without the wall-time bound.
 * See change: migrate-budget-assertions.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createKnownServersKit } from "./helpers/known-servers-kit.js";

const T0 = "2026-01-01T00:00:00.000Z";

describe("known-servers routes (identity pinning) — probe latency", () => {
  const kit = createKnownServersKit();
  const { seed, operator } = kit;

  beforeEach(() => kit.setup());
  afterEach(() => kit.teardown());

  describe("P1 probe", () => {
    const probe = (host = "a.local", port = 8000) => operator("POST", "/api/known-servers/probe", { host, port });
    const status = async (host?: string, port?: number) => (await probe(host, port)).json().data?.status;

    beforeEach(() => seed([{ host: "a.local", port: 8000, addedAt: T0 }]));

    it("P1 a slow lookup plus a hanging HTTP answer stays within dns + http budgets", async () => {
      const ctx = await kit.mkCtx();
      ctx.lookup.mockImplementationOnce(() => new Promise((r) => setTimeout(() => r({ address: "1.1.1.1" }), 90)));
      ctx.fetchImpl.mockImplementationOnce((_u: unknown, init: RequestInit) => new Promise((_res, rej) => {
        init.signal?.addEventListener("abort", () => rej(Object.assign(new Error("t"), { name: "TimeoutError" })));
      }));
      const t0 = Date.now();
      expect(await status()).toBe("timeout");
      expect(Date.now() - t0).toBeLessThan(100 + 80 + 250);
    });
  });
});
