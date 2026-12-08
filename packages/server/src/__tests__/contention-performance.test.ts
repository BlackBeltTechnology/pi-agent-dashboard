/**
 * Contention rule — #P3 (an old bridge looping refused registers cannot flood the
 * log or grow the health payload). #P1 (uncontended fast path) and #P2 (contended
 * register resolves inside its window) moved to `contention-performance.budget.test.ts`.
 *
 * P3 is a 5-minute soak: opt in with `RUN_CONTENTION_SOAK=1`, so `npm test`
 * stays fast.
 *
 * See change: fix-duplicate-bridge-registration; migrate-budget-assertions.
 */

import { afterEach, describe, expect, it } from "vitest";
import { CONTENTION_RATE_LIMIT, createContentionTracker } from "../pi/bridge-contention.js";
import { createContentionRig, delay } from "../test-support/contention-rig.js";

const SOAK = process.env.RUN_CONTENTION_SOAK === "1";

describe("contention performance", () => {
  const rig = createContentionRig();
  const { start, client, reg } = rig;

  afterEach(() => rig.cleanup());

  // ── P3 ────────────────────────────────────────────────────────────────────
  it.runIf(SOAK)(
    "P3: an old bridge looping refused registers is rate-limited and the payload stays flat",
    async () => {
      const { port } = await start({ contentionProbeWindow: 200 });

      const a = await client(port);
      reg(a, "S", { pid: 1111 });
      await delay(200);

      const durationMs = 5 * 60_000;
      const started = Date.now();
      let attempts = 0;

      while (Date.now() - started < durationMs) {
        const b = await client(port);
        const closed = new Promise<void>((r) => b.on("close", () => r()));
        reg(b, "S", { pid: 2222 });
        await closed;
        b.terminate();
        attempts++;
        await delay(500);
      }

      const elapsed = Date.now() - started;
      const maxEmissions = Math.ceil(elapsed / CONTENTION_RATE_LIMIT) + 1;

      // Every attempt counted …
      expect(rig.gateway.contention.count()).toBe(attempts);
      expect(attempts).toBeGreaterThan(maxEmissions);
      // … but the health payload stays a single id, not one entry per attempt.
      expect(rig.gateway.contention.contendedIds()).toEqual(["S"]);
    },
    6 * 60_000,
  );

  it("P3 (bounded proxy): emissions are capped per window while every refusal counts", async () => {
    // The soak's invariant, driven directly so it is checked on every run.
    const { createContentionTracker } = await import("../pi/bridge-contention.js");
    const clock = { t: 0 };
    const tracker = createContentionTracker(() => clock.t);

    let emissions = 0;
    const attempts = 600; // 5 min of a bridge retrying twice a second
    for (let i = 0; i < attempts; i++) {
      clock.t = i * 500;
      if (tracker.record("S")) emissions++;
    }

    const elapsed = attempts * 500;
    expect(tracker.count()).toBe(attempts);
    expect(emissions).toBeLessThanOrEqual(Math.ceil(elapsed / CONTENTION_RATE_LIMIT) + 1);
    expect(tracker.contendedIds()).toEqual(["S"]);
  }, 30000);
});

/**
 * Origin-refusal flood: an old bridge ignoring `register_rejected` and looping cannot flood the log or grow
 * the contention map. See change: harden-bridge-session-claim (BX6).
 */
describe("origin refusal flood (BX6)", () => {
  it("1000 refusals over 60 s across 50 ids: count 1000, at most one line per id per window, record map <= 50", () => {
    let t = 0;
    const tracker = createContentionTracker(() => t);
    let lines = 0;
    for (let i = 0; i < 1000; i++) {
      t = Math.floor((i / 1000) * 60_000);
      if (tracker.record(`S${i % 50}`)) lines++;
    }
    expect(tracker.count()).toBe(1000);
    expect(lines).toBeLessThanOrEqual(600);
    expect(tracker.contendedIds().length).toBeLessThanOrEqual(50);
  });
});

