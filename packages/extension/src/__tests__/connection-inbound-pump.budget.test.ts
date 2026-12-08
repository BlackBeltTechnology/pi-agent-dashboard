/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Serialized inbound pump hot path (test-plan P1): a 1000-message burst drains well within the budget — a shape
 * guard against an accidental O(n^2) queue, not a latency SLA. The pump's functional drain order stays covered by
 * the blocking cases in `connection-inbound-pump.test.ts`.
 *
 * Split from `connection-inbound-pump.test.ts`. See change: migrate-budget-assertions (B-ext-03).
 */
import { beforeEach, describe, expect, it } from "vitest";
import { connect, flush, MockWebSocket } from "./helpers/connection-pump-harness.js";

describe("inbound message pump — hot-path overhead", () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });

  // P1 — shape guard against an accidental O(n^2) queue, NOT a latency SLA.
  it("drains a 1000-message burst well within the budget", async () => {
    const { cm, ws } = connect({
      maxInboundQueue: 2000,
      onMessage: () => {
        /* no-op */
      },
    });

    const started = Date.now();
    for (let i = 0; i < 1000; i++) ws.simulateMessage({ type: "send_prompt", id: i });
    await flush(2000);
    const elapsed = Date.now() - started;

    expect(elapsed).toBeLessThan(500);
    cm.disconnect();
  });
});
