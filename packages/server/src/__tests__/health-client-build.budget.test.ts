/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — 200 `/api/health` reads add no measurable cost over a server without a client dir (median diff < 1 ms).
 * Timed half of `health-client-build.test.ts`, which keeps the zero-declaration-reads outcome.
 * See change: add-served-build-coherence-and-hash-parity; migrate-budget-assertions.
 */
import type { FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, declaration, getHealth, makeApp, makeBuild, median } from "./helpers/health-client-build-kit.js";

afterEach(cleanup);

describe("GET /api/health.clientBuild — latency", () => {
  it("P1 200 health reads add no measurable cost (median diff < 1 ms)", async () => {
    const withClient = await makeApp({ clientDir: makeBuild(declaration()) });
    const withoutClient = await makeApp({ clientDir: null });

    // The timing half uses a median, because a mean is dominated by GC outliers when the full
    // suite runs in parallel on a loaded host.
    async function measure(app: FastifyInstance, n: number): Promise<number> {
      await getHealth(app); // warm the lazy 30s caches so the comparison isolates clientBuild
      const durations: number[] = [];
      for (let i = 0; i < n; i += 1) {
        const start = performance.now();
        const res = await app.inject({ method: "GET", url: "/api/health" });
        durations.push(performance.now() - start);
        if (res.statusCode !== 200) throw new Error(`health ${res.statusCode}`);
      }
      return median(durations);
    }

    const withClientMedian = await measure(withClient, 200);
    const withoutClientMedian = await measure(withoutClient, 200);
    expect(withClientMedian - withoutClientMedian).toBeLessThan(1);
  });
});
