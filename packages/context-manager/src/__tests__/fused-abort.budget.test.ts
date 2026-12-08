/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Stop on the real worker: aborting the tool `signal` while docs is blocked in the worker resolves the fused
 * search within 2000 ms (before the release). Re-runs the setup of its blocking twin in `fused-abort.test.ts`
 * (shared rig `helpers/fused-abort-rig.ts`); the cancelled text/outcomes, signals and the fresh-worker retry
 * stay covered there.
 * See change: context-manager-kernel (test-plan #X5, task 9.9b); migrate-budget-assertions.
 */
import { describe, expect, it, vi } from "vitest";
import { SCOPES, useFusedAbortRig } from "./helpers/fused-abort-rig.js";
import { sleep } from "./helpers/lessons-rig.js";
import { search } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 60_000 });

const { setup, until } = useFusedAbortRig();

describe("X5: Stop during real worker-backed fusion (budgets)", () => {
  it.each(["condensed", "json"])("(%s) abort while docs is blocked resolves the call < 2000 ms, before the release", async (format) => {
    const { fake, rec } = await setup("docs");
    const ac = new AbortController();
    const call = search(fake, { query: "token", scope: SCOPES, kind: "pr", format }, ac.signal);
    await until(() => rec.rec.run.length === 3);
    await sleep(100);

    const t0 = performance.now();
    ac.abort();
    await call; // resolves while the worker is still blocked: nothing was released
    expect(performance.now() - t0).toBeLessThan(2_000);
  });
});
