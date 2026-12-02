/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 (200 uncontended registers < 5 s, < 5 ms each) and P2 (a contended register resolves inside 3x the probe window).
 * Moved from `contention-performance.test.ts`; the refusal/promptness outcomes are asserted by
 * `pi-gateway-duplicate-register.test.ts` (E5/E7).
 * See change: migrate-budget-assertions.
 */
import { afterEach, describe, expect, it } from "vitest";
import { createContentionRig, delay } from "../test-support/contention-rig.js";

describe("contention performance", () => {
  const rig = createContentionRig();
  const { start, client, reg } = rig;

  afterEach(() => rig.cleanup());

  // ── P1 ────────────────────────────────────────────────────────────────────
  it("P1: 200 sequential uncontended registers stay on the fast path", async () => {
    const { sessionManager, port } = await start();
    const ws = await client(port);

    const N = 200;
    const started = Date.now();
    for (let i = 0; i < N; i++) {
      reg(ws, `perf-${i}`, { pid: 1000 + i });
    }
    // Every id lands.
    for (let i = 0; i < 600; i++) {
      if (sessionManager.get(`perf-${N - 1}`)) break;
      await delay(10);
    }
    const elapsed = Date.now() - started;

    expect(sessionManager.get(`perf-${N - 1}`)).toBeDefined();
    // The uncontended path issues NO probe, so 200 registers must complete far
    // inside a single probe window. A regression that probed the fast path
    // would need 200 x 5 s here.
    expect(elapsed).toBeLessThan(5_000);
    // Per-register added latency budget (< 5 ms) at the aggregate level.
    expect(elapsed / N).toBeLessThan(5);
  }, 30000);

  // ── P2 ────────────────────────────────────────────────────────────────────
  it("P2: a contended register against a silent-but-writable incumbent resolves in one window", async () => {
    const probeWindow = 1_000;
    const { port } = await start({ contentionProbeWindow: probeWindow });

    const a = await client(port);
    reg(a, "S", { pid: 1111 });
    await delay(200);
    // Silent but writable — the busy-bridge case, which must consume the whole
    // window and then refuse.
    (a as any)._socket?.pause();

    const b = await client(port);
    const closed = new Promise<void>((r) => b.on("close", () => r()));
    const started = Date.now();
    reg(b, "S", { pid: 2222 });
    await closed;
    const elapsed = Date.now() - started;

    // Bounded below by the window (it really waited) and above by a small
    // multiple of it (it never hung).
    expect(elapsed).toBeGreaterThanOrEqual(probeWindow * 0.9);
    expect(elapsed).toBeLessThan(probeWindow * 3);

    // The connection handler was never blocked: another socket registers a
    // different id promptly while the probe is in flight.
    const c = await client(port);
    const t0 = Date.now();
    reg(c, "OTHER");
    for (let i = 0; i < 200; i++) {
      if (rig.gateway.isSessionConnected("OTHER")) break;
      await delay(10);
    }
    expect(rig.gateway.isSessionConnected("OTHER")).toBe(true);
    expect(Date.now() - t0).toBeLessThan(probeWindow);
  }, 30000);
});
