/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Commit indexing latency (add-kb-git-forge-scope test-plan #P2, #P3): the first search of a 5 000-commit
 * repository returns within 1000 ms (searchWaitMs 50) and every write transaction stays under 1000 ms.
 * The functional outcomes ("commits indexing" -> "commits fresh", all commits stored) stay in the blocking
 * case of `git-scope-commits.test.ts`. Spawns real git (`fastImport`).
 * See change: migrate-budget-assertions (B-kb-08, M-kb-01).
 */
import { describe, expect, it } from "vitest";
import { fastImport, instrumentedStore, newStoreStats, queryScope, scopeFor, useGitFixture } from "./helpers/git-fixture.js";

const fx = useGitFixture();

describe("bounded latency (commits)", () => {
  it("P2/P3: 5 000-commit first index returns within budget; transactions stay short; completes later", async () => {
    const dir = fx.repo();
    fastImport(dir, 5000);
    const st = newStoreStats();
    const scope = scopeFor(fx, { openStore: instrumentedStore(st), gitConfig: { searchWaitMs: 50 } });
    const t0 = Date.now();
    const first = await queryScope(scope, dir, "marker42");
    expect(Date.now() - t0).toBeLessThan(1000);
    expect(first.text).toContain("commits indexing");
    await scope.idle();
    expect(Math.max(...st.txMs)).toBeLessThan(1000);
  }, 120_000);
});
