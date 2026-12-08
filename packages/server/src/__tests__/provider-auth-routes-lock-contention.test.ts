/**
 * Route-level proof that a lock-contended credential write (a) surfaces its
 * lock reason instead of Fastify's generic 500 and (b) never blocks the event
 * loop while it waits (test-plan X1, P1, P2; the p95 < 200 ms / wall < 2 s bounds are timed in
 * `provider-auth-routes-lock-contention.budget.test.ts`).
 *
 * Uses the REAL storage module and the REAL route — `provider-auth-routes.test.ts`
 * mocks the storage module wholesale, which would make these rows vacuous
 * (same rationale as `provider-auth-routes-corrupt.test.ts`).
 *
 * The `/api/health` handler here is a minimal stand-in for the real one: the
 * assertion under test is that the WAITING WRITE yields the event loop, not
 * what health's payload contains, so the instrument is deliberately small and
 * cannot itself be the reason a probe is slow.
 *
 * See change: fix-provider-auth-lock-contention.
 */

import fs from "node:fs";
import type Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, } from "vitest";
import { AUTH_DIR, AUTH_PATH, LOCK_PATH } from "./helpers/provider-auth-lock-kit.js";
import { holdLock, makeApp } from "./helpers/provider-auth-routes-lock-kit.js";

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

  // #X1
  it("DELETE reports the lock reason instead of the generic 500", async () => {
    fs.writeFileSync(
      AUTH_PATH,
      `${JSON.stringify({ anthropic: { type: "oauth", refresh: "r", access: "sk-SECRETLOCK", expires: 1 } })}\n`,
      { mode: 0o600 },
    );

    const release = await holdLock(3_000);
    let res: Awaited<ReturnType<typeof app.inject>>;
    try {
      res = await app.inject({ method: "DELETE", url: "/api/provider-auth/anthropic" });
    } finally {
      await release();
    }

    expect(res.statusCode).toBe(500);
    const body = res.json() as { error?: string };
    expect(body.error).toMatch(/lock/i);
    expect(body.error).not.toBe("Internal Server Error");
    expect(JSON.stringify(body)).not.toContain("sk-SECRETLOCK");
  }, 15_000);

  // #P1
  it("keeps answering /api/health while a DELETE waits for the lock", async () => {
    fs.writeFileSync(AUTH_PATH, "{}\n", { mode: 0o600 });
    const release = await holdLock(1_500);

    let deleteSettled = false;
    const started = Date.now();
    const pending = app
      .inject({ method: "DELETE", url: "/api/provider-auth/anthropic" })
      .finally(() => { deleteSettled = true; });

    for (let i = 0; i < 20; i++) {
      const health = await app.inject({ method: "GET", url: "/api/health" });
      expect(health.statusCode).toBe(200);
    }

    // Every probe above was answered while the DELETE was still waiting.
    expect(deleteSettled).toBe(false);

    await release();
    const res = await pending;
    expect(res.statusCode).toBe(200);
    // ...and the DELETE really did wait for the holder rather than winning outright.
    expect(Date.now() - started).toBeGreaterThanOrEqual(1_200);

  }, 15_000);

  // #P2
  it("does not serialize concurrent writes into a stall", async () => {
    fs.writeFileSync(AUTH_PATH, "{}\n", { mode: 0o600 });
    const release = await holdLock(500);

    const writes = Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        app.inject({
          method: "PUT",
          url: "/api/provider-auth/api-key",
          payload: { provider: `p2-${i}`, key: `sk-p2-${i}-000000000` },
        }),
      ),
    );

    for (let i = 0; i < 20; i++) {
      const health = await app.inject({ method: "GET", url: "/api/health" });
      expect(health.statusCode).toBe(200);
    }

    await release();
    const results = await writes;

    for (const r of results) expect(r.statusCode).toBe(200);
    expect(Object.keys(JSON.parse(fs.readFileSync(AUTH_PATH, "utf-8"))).sort()).toEqual([
      "p2-0", "p2-1", "p2-2", "p2-3", "p2-4",
    ]);
  }, 15_000);
});
