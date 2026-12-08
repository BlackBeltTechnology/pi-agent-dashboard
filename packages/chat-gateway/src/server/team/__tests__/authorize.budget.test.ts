/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Tier authorization latency (add-chat-gateway-team-controls test-plan #P4). The `authorize` outcomes stay
 * covered by the E-cases of the blocking `authorize.test.ts`.
 * See change: migrate-budget-assertions (B-chatgw-01).
 */
import type { Tier } from "@blackbelt-technology/pi-dashboard-shared/tiers.js";
import { describe, expect, it } from "vitest";
import { authorize } from "../authorize.js";
import { binding } from "./helpers/binding.js";

describe("authorize budget", () => {
  it("P4: 10k sequential authorizations over 50 principals × 20 roles, p95 < 1ms", () => {
    const principals: Record<string, Tier> = {};
    for (let i = 0; i < 50; i++) principals[`u${i}`] = "control";
    const roles: Record<string, "observe" | "control"> = {};
    for (let i = 0; i < 20; i++) roles[`r${i}`] = "control";
    const b = binding({ principals, roles });
    const authors = Array.from({ length: 50 }, (_, i) => ({
      id: `u${i}`,
      roleIds: Array.from({ length: 20 }, (_, j) => `r${j}`),
    }));

    const times: number[] = [];
    for (let n = 0; n < 10_000; n++) {
      const t0 = performance.now();
      authorize({ author: authors[n % 50], channelId: "c", binding: b, verb: "send_prompt" });
      times.push(performance.now() - t0);
    }
    times.sort((a, b2) => a - b2);
    const p95 = times[Math.floor(0.95 * times.length)];
    expect(p95).toBeLessThan(1);
  });
});
