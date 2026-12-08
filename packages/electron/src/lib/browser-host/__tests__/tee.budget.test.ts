/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected by the
 * `electron-budget` project when the nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Local frame tee latency: 200 x 20 KB frames, p95 receipt -> onFrame <= 50 ms (spec electron-browser-host).
 * The tee's copy outcomes (#E54) stay in the blocking `tee.test.ts`.
 * See change: add-operator-browser-relay (test-plan #P1), migrate-budget-assertions (B-electron-01, O7, D9).
 */

import { describe, expect, it } from "vitest";
import { createTee } from "../tee.js";
import { FakeExtension } from "./fixtures.js";

const L = "link-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const frameParams = (data = "JPEG==") => ({ data, metadata: { deviceWidth: 800, deviceHeight: 600, timestamp: 12.5, offsetTop: 0 }, sessionId: 3 });

describe("tee latency (P1)", () => {
  it("200 × 20 KB frames: p95 receipt → onFrame ≤ 50 ms (one run)", () => {
    const delays: number[] = [];
    let t0 = 0;
    const tee = createTee(() => delays.push(performance.now() - t0));
    tee.set(L, "X", 7, true);
    const payload = "A".repeat(20 * 1024);
    for (let i = 0; i < 200; i++) {
      const msg = FakeExtension.debuggerEvent(7, "Page.screencastFrame", frameParams(payload));
      t0 = performance.now();
      tee.observe(L, msg);
    }
    expect(delays).toHaveLength(200);
    delays.sort((a, b) => a - b);
    expect(delays[Math.floor(0.95 * delays.length) - 1]!).toBeLessThanOrEqual(50);
  });
});
