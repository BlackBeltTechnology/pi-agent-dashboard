/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * T.P13 — hook overhead on the hot path (p95 <= 1.2x baseline over 100k requests) and the linear-time,
 * no-backtracking parse of a 16 KB -> 4 MB adversarial `pi_dash_` header. Moved from `dup-cookie-perf.test.ts`;
 * the 15 KB-cookie functional case and T.P14 stay blocking.
 * See change: migrate-budget-assertions.
 */
import type { FastifyInstance } from "fastify";
import { afterAll, describe, expect, it } from "vitest";
import { findDuplicateDashboardCookie } from "../auth/duplicate-cookie-gate.js";
import { client, median, mkApp, p95, realisticCookie } from "./helpers/dup-cookie-fixtures.js";

describe("T.P13 — hook overhead on the hot path", () => {
  const apps: FastifyInstance[] = [];
  afterAll(async () => {
    await Promise.all(apps.map((a) => a.close()));
  });

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: a property/soak workload is one flat loop nest by nature; splitting it would hide the invariant
  it("realistic Cookie: p95 per-request latency with the hook ≤ 1.2× the hook-disabled baseline (100k requests each, interleaved)", async () => {
    const cookie = realisticCookie();
    expect(cookie.length).toBeGreaterThan(2500);
    expect(cookie.length).toBeLessThan(4000);
    expect(findDuplicateDashboardCookie(cookie)).toBeNull(); // the realistic jar is NOT a duplicate: the full-scan path

    const base = await mkApp(false);
    const hooked = await mkApp(true);
    apps.push(base, hooked);
    const clients = new Map<FastifyInstance, ReturnType<typeof client>>([
      [base, client(base)],
      [hooked, client(hooked)],
    ]);
    const fire = (app: FastifyInstance) => clients.get(app)!.get(cookie);

    // warm both (JIT, route cache)
    for (let i = 0; i < 3000; i++) {
      await fire(base);
      await fire(hooked);
    }

    const N = 100_000;
    const BATCH = 500;
    const tBase: number[] = [];
    const tHook: number[] = [];
    // alternate batches (and alternate which goes first) so drift, GC and thermal state hit both equally
    for (let done = 0, flip = false; done < N; done += BATCH, flip = !flip) {
      for (const [app, sink] of (flip ? [[hooked, tHook], [base, tBase]] : [[base, tBase], [hooked, tHook]]) as Array<[FastifyInstance, number[]]>) {
        for (let i = 0; i < BATCH; i++) {
          const t0 = process.hrtime.bigint();
          const status = await fire(app);
          sink.push(Number(process.hrtime.bigint() - t0) / 1000);
          if (status !== 200) throw new Error(`unexpected ${status}`);
        }
      }
    }
    const b95 = p95(tBase);
    const h95 = p95(tHook);
    // the metric: ratio in the same run (Q48); absolute µs are recorded, not asserted
    process.stderr.write(`[P13] n=${N} baseline p50=${median(tBase).toFixed(1)}µs p95=${b95.toFixed(1)}µs | hook p50=${median(tHook).toFixed(1)}µs p95=${h95.toFixed(1)}µs | p95 ratio=${(h95 / b95).toFixed(3)}\n`);
    expect(tBase).toHaveLength(N);
    expect(tHook).toHaveLength(N);
    for (const c of clients.values()) c.agent.destroy();
    expect(h95).toBeLessThanOrEqual(b95 * 1.2);
  }, 300_000);

  it("no backtracking: parsing adversarial `pi_dash_` repeats is linear in the header size (16 KB → 4 MB)", () => {
    // three adversarial shapes: one huge name, many empty-valued duplicates, many distinct near-names
    const shapes: Record<string, (bytes: number) => string> = {
      "one long pi_dash_ run": (n) => "pi_dash_".repeat(Math.ceil(n / 8)),
      "pi_dash_;pi_dash_; repeats": (n) => "pi_dash_;".repeat(Math.ceil(n / 9)),
      "pi_dash_a=; pi_dash_b=; …": (n) => Array.from({ length: Math.ceil(n / 14) }, (_, i) => `pi_dash_${i.toString(36)}=;`).join(" "),
    };
    const nsPerByte = (header: string): number => {
      // enough repetitions that each measurement is ≥ ~30 ms
      const reps = Math.max(3, Math.ceil(4_000_000 / header.length));
      let best = Number.POSITIVE_INFINITY;
      for (let round = 0; round < 5; round++) {
        const t0 = process.hrtime.bigint();
        for (let i = 0; i < reps; i++) findDuplicateDashboardCookie(header);
        best = Math.min(best, Number(process.hrtime.bigint() - t0) / (reps * header.length));
      }
      return best;
    };
    for (const [label, make] of Object.entries(shapes)) {
      const small = nsPerByte(make(16 * 1024));
      const large = nsPerByte(make(4 * 1024 * 1024));
      // 256× the input: linear ⇒ per-byte cost ~flat; quadratic/backtracking ⇒ ~256× worse. Cache effects allow a few ×.
      expect(large / small, `${label}: ${small.toFixed(2)} → ${large.toFixed(2)} ns/byte`).toBeLessThan(8);
    }
  }, 60_000);
});
