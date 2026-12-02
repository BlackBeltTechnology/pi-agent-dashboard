/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). #X9 a hanging webhook receiver is aborted at 5 000 ms (spec push-notifications: "SHALL abort after 5 000 ms"):
 * `4_750 <= elapsed <= 5_750`. The blocking `push-webhook-transport.test.ts` keeps `res.ok === false`, the lower
 * bound and the dispatcher failure log. In-process `receiver` (http server), not a real process.
 * Split from `push-webhook-transport.test.ts`. See change: add-server-push-notifications, migrate-budget-assertions.
 */

import { afterEach, describe, expect, it } from "vitest";
import { createWebhookTransport } from "../push/push-transports/webhook.js";
import { payload, type Receiver, receiver, token } from "./helpers/push-webhook-kit.js";

describe("webhook transport", () => {
  const receivers: Receiver[] = [];

  afterEach(async () => {
    await Promise.all(receivers.splice(0).map((r) => r.close()));
  });

  it("aborts a hanging receiver at 5 000 ms (test-plan #X9)", async () => {
    const r = await receiver(() => {
      /* never respond */
    });
    receivers.push(r);
    const t = createWebhookTransport({ selfPort: () => null });
    const started = Date.now();
    const res = await t.send(token(`http://127.0.0.1:${r.port}/h`), payload);
    const elapsed = Date.now() - started;
    expect(res.ok).toBe(false);
    expect(elapsed).toBeGreaterThanOrEqual(4_750);
    expect(elapsed).toBeLessThanOrEqual(5_250 + 500);
  }, 15_000);
});
