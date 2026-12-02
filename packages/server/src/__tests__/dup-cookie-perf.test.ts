/**
 * Duplicate `pi_dash_*` cookie gate — hot-path overhead and log limiter under a hostile flood.
 *
 *  T.P13  hook overhead on the hot path: 100k requests with a realistic ~3 KB Cookie header vs the hook disabled
 *         (same run, interleaved batches); parsing a 16 KB adversarial `pi_dash_` header is linear
 *  T.P14  log limiter under a hostile name flood: 1M refusals with distinct duplicate `pi_dash_<random>` names
 *
 * See change: serve-live-previews-on-capability-origin (D10; test-plan #P13, #P14; Q28, Q48).
 */
import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { afterAll, describe, expect, it } from "vitest";
import { createDuplicateCookieGate, DuplicateCookieLog } from "../auth/duplicate-cookie-gate.js";
import { client, mkApp } from "./helpers/dup-cookie-fixtures.js";

// T.P13's timed cases (hook-overhead ratio, linear-time parse) live in `dup-cookie-perf.budget.test.ts`.

describe("T.P13 — hook overhead on the hot path", () => {
  const apps: FastifyInstance[] = [];
  afterAll(async () => {
    await Promise.all(apps.map((a) => a.close()));
  });

  it("a 15 KB Cookie header (just under Node's 16 KB head limit) is parsed and answered normally", async () => {
    const hooked = await mkApp(true);
    apps.push(hooked);
    const big = `${Array.from({ length: 140 }, (_, i) => `c${i}=${"z".repeat(95)}`).join("; ")}; pi_dash_token=a`;
    expect(big.length).toBeGreaterThan(14_000);
    expect(big.length).toBeLessThan(15_800);
    const c = client(hooked);
    expect(await c.get(big)).toBe(200);
    expect(await c.get(`${big}; pi_dash_token=b`)).toBe(400);
    c.agent.destroy();
  });
});

// ─── T.P14 ────────────────────────────────────────────────────────────────────────────────────────────

/** A minimal reply that records what the hook did; the gate only calls these. */
function stubReply() {
  const r = { code: () => r, header: () => r, type: () => r, send: () => r };
  return r as never;
}
const stubReq = (name: string) => ({ url: "/api/sessions", headers: { cookie: `${name}=a; ${name}=b`, host: "localhost:8000" } }) as never;

describe("T.P14 — log limiter under a hostile name flood", () => {
  const LOG_MAX_NAMES = 256; // MAX_LOG_HOSTS parity (Q28)

  it("1M refusals with distinct duplicate names: the limiter map stays ≤ 256, ≤ 1 log line per (name, minute), RSS recorded", () => {
    let t = 0;
    const lines: string[] = [];
    // keep only a counter of lines per name, never the flood itself (a leak in the test would mask one in the code)
    const perName = new Map<string, number>();
    let total = 0;
    const log = new DuplicateCookieLog(
      (l) => {
        total++;
        const n = /name=(\S+)/.exec(l)![1];
        perName.set(n, (perName.get(n) ?? 0) + 1);
        if (lines.length < 3) lines.push(l);
      },
      () => t,
    );
    const gate = createDuplicateCookieGate({ tier2: () => false, log });
    const seen = (log as unknown as { seen: Map<string, number> }).seen;

    const rssBefore = process.memoryUsage().rss;
    let maxMap = 0;
    const N = 1_000_000;
    const reply = stubReply();
    const noop = () => {};
    for (let i = 0; i < N; i++) {
      t += 1; // 1 ms per refusal ⇒ the flood spans ~1000 s of simulated time (~16 one-minute windows)
      gate(stubReq(`pi_dash_${crypto.randomBytes(6).toString("hex")}`), reply, noop);
      if ((i & 0xfff) === 0 && seen.size > maxMap) maxMap = seen.size;
    }
    maxMap = Math.max(maxMap, seen.size);
    const rssAfter = process.memoryUsage().rss;
    process.stderr.write(`[P14] ${N} refusals: limiter map max=${maxMap}, log lines=${total}, rss ${(rssBefore / 1048576).toFixed(0)}→${(rssAfter / 1048576).toFixed(0)} MiB (recorded, not asserted)\n`);

    expect(maxMap).toBeLessThanOrEqual(LOG_MAX_NAMES);
    expect(seen.size).toBeLessThanOrEqual(LOG_MAX_NAMES);
    // every name was distinct, so each logs exactly once — never more than once per (name, minute)
    expect([...perName.values()].every((n) => n === 1)).toBe(true);
    expect(total).toBe(perName.size);
    expect(lines[0]).toMatch(/^\[cookie-gate\] refused duplicate cookie name=pi_dash_[0-9a-f]{12} count=2 route=\/api\/sessions$/);
  }, 300_000);

  it("a repeating name set within the limiter's capacity logs once per name per window, then once more after the window", () => {
    let t = 0;
    const perName = new Map<string, number>();
    const log = new DuplicateCookieLog(
      (l) => {
        const n = /name=(\S+)/.exec(l)![1];
        perName.set(n, (perName.get(n) ?? 0) + 1);
      },
      () => t,
    );
    const gate = createDuplicateCookieGate({ tier2: () => false, log });
    const names = Array.from({ length: 200 }, (_, i) => `pi_dash_set${i}`); // ≤ 256: all stay tracked
    const reply = stubReply();
    for (let i = 0; i < 400_000; i++) {
      t = Math.floor(i / 10); // 400k requests over 40 s: inside one 60 s window
      gate(stubReq(names[i % names.length]), reply, () => {});
    }
    expect(perName.size).toBe(200);
    expect([...perName.values()].every((n) => n === 1)).toBe(true);
    t += 61_000; // the window closes
    for (let i = 0; i < 1000; i++) gate(stubReq(names[i % names.length]), reply, () => {});
    expect([...perName.values()].every((n) => n === 2)).toBe(true);
  });
});
