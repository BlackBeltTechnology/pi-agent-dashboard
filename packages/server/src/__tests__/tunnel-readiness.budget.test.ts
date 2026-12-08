/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs, collected by the nightly `budget` job; no env
 * gate of its own). X9/P2 a HUNG predicate is bounded (`timeoutMs: 40`) and answers within 1 s. The blocking
 * `tunnel-readiness.test.ts` keeps `state === "not-set"`, `stale === true` and the `timed out` reason.
 * Split from `tunnel-readiness.test.ts`. See change: add-zrok-custom-reserved-name, migrate-budget-assertions.
 */
import { describe, expect, it } from "vitest";
import { evaluateProvider } from "../tunnel/tunnel-readiness.js";
import { stub } from "./helpers/tunnel-readiness-kit.js";

describe("a failing predicate degrades only its own provider", () => {
  it("X9/P2: a HUNG predicate is bounded and marked stale, not awaited to its exec timeout", async () => {
    const start = Date.now();
    const r = await evaluateProvider(
      stub({ id: "zerotier", isEnrolled: () => new Promise<boolean>(() => {}) as unknown as boolean }),
      { timeoutMs: 40 },
    );
    expect(r.state).toBe("not-set");
    expect(r.stale).toBe(true);
    expect(r.reason).toMatch(/timed out/);
    expect(Date.now() - start).toBeLessThan(1000);
  });
});
