/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). #P1 /api/health keeps answering while a DELETE waits for the lock, p95 < 200 ms (spec provider-auth-server), and
 * #P2 concurrent writes do not stall: wall < 2 s and health p95 < 200 ms. The blocking
 * `provider-auth-routes-lock-contention.test.ts` keeps the functional outcomes (DELETE waits then 200, five PUTs 200,
 * five keys stored). Real storage module and real route; in-process Fastify and same-process lockfile holder.
 * Split from `provider-auth-routes-lock-contention.test.ts`. See change: fix-provider-auth-lock-contention, migrate-budget-assertions.
 */

import fs from "node:fs";
import type Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AUTH_DIR, AUTH_PATH, LOCK_PATH } from "./helpers/provider-auth-lock-kit.js";
import { holdLock, makeApp, p95 } from "./helpers/provider-auth-routes-lock-kit.js";

describe("provider-auth routes under lock contention", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    for (const p of [AUTH_PATH, LOCK_PATH]) {
      try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* absent */ }
    }
    app = await makeApp();
  });

  afterEach(async () => {
    await app.close();
    for (const p of [AUTH_PATH, LOCK_PATH]) {
      try { fs.rmSync(p, { recursive: true, force: true }); } catch { /* absent */ }
    }
  });

  it("keeps answering /api/health while a DELETE waits for the lock", async () => {
    fs.writeFileSync(AUTH_PATH, "{}\n", { mode: 0o600 });
    const release = await holdLock(1_500);

    let deleteSettled = false;
    const started = Date.now();
    const pending = app
      .inject({ method: "DELETE", url: "/api/provider-auth/anthropic" })
      .finally(() => { deleteSettled = true; });

    const latencies: number[] = [];
    for (let i = 0; i < 20; i++) {
      const probeStarted = Date.now();
      const health = await app.inject({ method: "GET", url: "/api/health" });
      latencies.push(Date.now() - probeStarted);
      expect(health.statusCode).toBe(200);
    }

    // Every probe above was answered while the DELETE was still waiting.
    expect(deleteSettled).toBe(false);

    await release();
    const res = await pending;
    expect(res.statusCode).toBe(200);
    // ...and the DELETE really did wait for the holder rather than winning outright.
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_200);

    expect(p95(latencies)).toBeLessThan(200);
  }, 15_000);

  it("does not serialize concurrent writes into a stall", async () => {
    fs.writeFileSync(AUTH_PATH, "{}\n", { mode: 0o600 });
    const release = await holdLock(500);

    const started = Date.now();
    const writes = Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        app.inject({
          method: "PUT",
          url: "/api/provider-auth/api-key",
          payload: { provider: `p2-${i}`, key: `sk-p2-${i}-000000000` },
        }),
      ),
    );

    const latencies: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = Date.now();
      const health = await app.inject({ method: "GET", url: "/api/health" });
      latencies.push(Date.now() - t);
      expect(health.statusCode).toBe(200);
    }

    await release();
    const results = await writes;
    const wall = Date.now() - started;

    for (const r of results) expect(r.statusCode).toBe(200);
    expect(wall).toBeLessThan(2_000);
    expect(p95(latencies)).toBeLessThan(200);
    expect(Object.keys(JSON.parse(fs.readFileSync(AUTH_PATH, "utf-8"))).sort()).toEqual([
      "p2-0", "p2-1", "p2-2", "p2-3", "p2-4",
    ]);
  }, 15_000);
});
