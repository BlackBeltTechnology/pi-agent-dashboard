/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * #P1 — hanging push transports add < 10 ms p95 to the `session_updated` broadcast. Timed copy of the case in
 * `event-wiring-push.test.ts`, which keeps the every-broadcast-fires outcome (200 per run) without timing.
 * See change: migrate-budget-assertions.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PushDispatcher } from "../push/push-dispatcher.js";
import { makeRig } from "./helpers/event-wiring-push-rig.js";

describe("event-wiring → push fan-out — latency", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("hanging transports do not delay the session_updated broadcast (test-plan #P1)", async () => {
    const { createPushDispatcher } = await import("../push/push-dispatcher.js");
    const { createPushTokenRegistry } = await import("../push/push-token-registry.js");
    const os = await import("node:os");
    const path = await import("node:path");
    const fs = await import("node:fs");
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "push-p1-"));

    function run(withPush: boolean): number[] {
      let pushDispatcher: PushDispatcher | undefined;
      if (withPush) {
        const registry = createPushTokenRegistry({ path: path.join(dir, `tokens-${Math.random()}.json`) });
        for (let i = 0; i < 50; i++) registry.add({ deviceToken: `https://h${i}.example/x`, transport: "webhook" });
        pushDispatcher = createPushDispatcher({
          registry,
          transports: { webhook: { kind: "webhook", send: () => new Promise(() => {}) } },
          coalesceWindowMs: 5_000,
          getSession: () => undefined,
          logger: { info() {}, warn() {}, error() {} },
        });
      }
      const rig = makeRig({ withPush, pushDispatcher });
      const latencies: number[] = [];
      let sentAt = 0;
      const orig = rig.browserGateway.broadcastSessionUpdated.bind(rig.browserGateway);
      vi.spyOn(rig.browserGateway, "broadcastSessionUpdated").mockImplementation((id: string, u: any) => {
        if (u?.unread === true) latencies.push(performance.now() - sentAt);
        return orig(id, u);
      });
      for (let i = 0; i < 200; i++) {
        const sid = `p1-${withPush}-${i}`;
        rig.register(sid);
        rig.event(sid, "agent_start");
        sentAt = performance.now();
        rig.event(sid, "agent_end");
      }
      return latencies.sort((x, y) => x - y);
    }

    const p95 = (xs: number[]) => xs[Math.floor(xs.length * 0.95)];
    const base = run(false);
    const withPush = run(true);
    expect(base).toHaveLength(200);
    expect(withPush).toHaveLength(200);
    expect(p95(withPush) - p95(base)).toBeLessThan(10);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
