/**
 * Latency budget: a hung `git` never blocks the event loop and every status call fails closed within 5.5 s
 * while `/api/health` stays ≤ 100 ms. See change: dashboard-grant-pipeline-trust (task 2.27, test-plan #P1).
 */
import { describe, expect, it } from "vitest";
import { CONFIG, makeRig, repoWith, statusOf, stubGit, useRigHooks } from "./pipeline-trust-routes-fixture.js";

useRigHooks();

describe("2.27 / #P1 a hung git never blocks the event loop and fails closed within the budget", () => {
  it("5 parallel status calls each answer git_unavailable ≤ 5.5 s while /api/health stays ≤ 100 ms", async () => {
    const repo = repoWith(CONFIG("npm test"));
    const rig = await makeRig();
    stubGit("exec sleep 30");

    const timed = async () => {
      const t0 = performance.now();
      const res = await statusOf(rig, repo);
      return { ms: performance.now() - t0, status: res.statusCode, body: res.json() as { code?: string } };
    };
    const calls = Promise.all(Array.from({ length: 5 }, timed));

    const healthMs: number[] = [];
    let done = false;
    const settled = calls.finally(() => {
      done = true;
    });
    void settled.catch(() => {});
    while (!done) {
      const t0 = performance.now();
      const h = await rig.app.inject({ method: "GET", url: "/api/health" });
      healthMs.push(performance.now() - t0);
      expect(h.statusCode).toBe(200);
      await new Promise((r) => setTimeout(r, 200));
    }
    const results = await calls;
    for (const r of results) {
      expect(r.body.code).toBe("git_unavailable");
      expect(r.status).toBeGreaterThanOrEqual(400);
      expect(r.ms).toBeLessThanOrEqual(5_500);
    }
    expect(healthMs.length).toBeGreaterThan(5);
    expect(Math.max(...healthMs)).toBeLessThanOrEqual(100);
  }, 30_000);
});
