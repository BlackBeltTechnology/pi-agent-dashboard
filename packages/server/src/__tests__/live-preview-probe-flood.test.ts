/**
 * Probe flood on unknown labels (D13, Q48): 10,000 requests with distinct random `<L>.localhost:8000` Hosts from one peer
 * through the REAL dispatcher on a real socket. The refusal log obeys the host gate's limiter semantics (one line per host per
 * 60 s window, ≤ 256 tracked hosts — behavioural parity with `HostGateState`), `GET /api/host-gate` `recent` is unchanged, every
 * probe is the same opaque 403, and the dashboard stays responsive.
 *
 * SCALED: the 10 s flood runs as fast as the loopback allows (~seconds) and the "60 s observe" is a fake clock the observer reads.
 * RECORDED, not asserted: heap delta, and the 1.5x `/api/health` p95 ratio (a wall-clock ratio is not a deterministic assertion;
 * only a loose liveness bound is asserted).
 *
 * See change: serve-live-previews-on-capability-origin (D13; test-plan #P3).
 */
import { afterEach, describe, expect, it } from "vitest";
import { runProbeFlood } from "./helpers/preview-probe-flood-harness.js";

// The `/api/health` p95 liveness bounds (flood and recovery) live in `live-preview-probe-flood.budget.test.ts`.
let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

describe("T.P3 / #P3 — probe flood on unknown labels", () => {
  it("10k distinct random labels: one opaque 403 each, ≤ 1 refuse line per host per window, tracked ≤ 256, host-gate recent unchanged, dashboard alive", async () => {
    const r = await runProbeFlood((s) => {
      stop = s;
    });
    // dashboard liveness: the flood never starved /api/health (answered at least once during the flood, 200 each)
    expect(r.during.length).toBeGreaterThan(0);
    expect(r.after).toHaveLength(20); // and it recovers once the flood is over
    console.info(r.summary);
  }, 180_000);
});
