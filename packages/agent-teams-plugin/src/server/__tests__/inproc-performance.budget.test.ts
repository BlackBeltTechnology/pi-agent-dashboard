/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * S96 command/ack round-trip latency of the in-process command channel. Latency numbers are REPORT-ONLY until a baseline is committed
 * (decision A12): `BASELINE_P99_MS` stays `undefined` until a recorded run fills it, after which the gate is "≤ 1.5× the baseline".
 * The p99 guard is a generous sanity bound, not an SLO. The no-loss outcome stays covered by the blocking `inproc-performance.test.ts`.
 *
 * Split from `inproc-performance.test.ts`. See change: migrate-budget-assertions (X-teams-02).
 */
import { describe, expect, it } from "vitest";
import { mailTo, steers, until, world } from "./helpers/inproc-perf-world.js";

/** Committed p99 baseline in ms (absolute numbers are committed after the first recorded run). */
const BASELINE_P99_MS: number | undefined = undefined;
const RATCHET = 1.5;

const percentile = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))] ?? 0;

describe("S96 command/ack round trip", () => {
  it("4 busy members, 200 steer commands per minute for 5 minutes: no ack loss; p95/p99 recorded as a report-only baseline", async () => {
    const names = ["a", "b", "c", "d"];
    const pair = await world(names);
    const total = 200 * 5;
    const latencies: number[] = [];
    const ids: number[] = [];
    for (let i = 0; i < total; i++) {
      pair.clock.advance(300); // 200 per minute
      const to = names[i % names.length] as string;
      const mail = mailTo(pair, to, `steer ${i}`);
      ids.push(mail.id);
      const t0 = performance.now();
      pair.driver.deliver({ teamId: pair.team.id, member: to }, [mail], { wake: true });
      await until(pair, () => pair.store.pendingMail(pair.team.id, to).every((m) => m.id !== mail.id), 200);
      latencies.push(performance.now() - t0);
    }
    const sorted = [...latencies].sort((x, y) => x - y);
    const p95 = percentile(sorted, 95);
    const p99 = percentile(sorted, 99);
    console.info(`[inproc-perf] steer round trip over ${total} commands: p95=${p95.toFixed(2)}ms p99=${p99.toFixed(2)}ms (report-only until BASELINE_P99_MS is committed)`);
    // no loss: every command was acknowledged, every mail handed over, nothing timed out or is still queued
    expect(steers(pair)).toHaveLength(total);
    expect(pair.store.mailLog(pair.team.id).filter((m) => ids.includes(m.id) && m.ackedAt === undefined)).toHaveLength(0);
    expect(pair.counters.get("inproc_delivery_timeout")).toBe(0);
    expect(pair.driver.queueSize()).toBe(0);
    expect(p99).toBeLessThan(250); // sanity guard, not an SLO
    if (BASELINE_P99_MS !== undefined) expect(p99).toBeLessThanOrEqual(BASELINE_P99_MS * RATCHET);
  });
});

