/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — waiting for the auth.json lock on the refresh path keeps the event loop responsive (p95 timer delay
 * < 200 ms). The blocking copy in `internal-auth-storage-coordination.test.ts` keeps the overlap outcome
 * (every timer fired before the resolution) without the delay bound.
 *
 * Split from `internal-auth-storage-coordination.test.ts`. See change: migrate-budget-assertions.
 */
import { beforeEach, describe, expect, it } from "vitest";
import {
  driver,
  minted,
  OPENAI,
  oauth,
  piRefreshHolder,
  resetAuthDir,
  sleep,
  writeAuth,
} from "./helpers/auth-coordination-fixture.js";

beforeEach(() => {
  resetAuthDir();
});

describe("performance", () => {
  it("P1: waiting for the lock on the refresh path does not block the event loop", async () => {
    const { getAuth } = driver(async () => minted());
    writeAuth({ anthropic: oauth("old-a", "r-old", -1), openai: OPENAI });
    const { done: holder } = await piRefreshHolder(3_000);

    let resolvedAt = 0;
    const pending = getAuth().then((r) => {
      resolvedAt = Date.now();
      return r;
    });
    const delays: number[] = [];
    const firedAt: number[] = [];
    for (let i = 0; i < 20; i++) {
      await sleep(100);
      const scheduled = Date.now();
      await new Promise<void>((r) =>
        setTimeout(() => {
          delays.push(Date.now() - scheduled);
          firedAt.push(Date.now());
          r();
        }, 0),
      );
    }
    await expect(pending).resolves.toBe("dash-a");
    await holder;

    const sorted = [...delays].sort((a, b) => a - b);
    expect(sorted[Math.ceil(sorted.length * 0.95) - 1]).toBeLessThan(200);
    expect(Math.max(...firedAt)).toBeLessThanOrEqual(resolvedAt);
  }, 15_000);
});
