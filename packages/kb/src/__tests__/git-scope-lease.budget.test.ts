/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Lease latency (add-kb-git-forge-scope test-plan #X8): with two real node processes searching at once,
 * nobody waits out the 1 s sync + start-up (< 2500 ms). The single-sync and owner/loser outcomes stay in
 * the blocking case of `git-scope-lease.test.ts`. Spawns real node children.
 * See change: migrate-budget-assertions (M-kb-02).
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { useGitFixture } from "./helpers/git-fixture.js";
import { runLeaseWorker, syncLog } from "./helpers/lease-runner.js";

const fx = useGitFixture();

describe("lease", () => {
  it("X8: two processes searching at once trigger exactly one forge sync; the loser is not blocked", async () => {
    const dir = fx.repo({ remote: "https://github.com/a/r.git" });
    const log = join(fx.tmp, "sync.log");
    const a = runLeaseWorker(fx, "sync", dir, log, 60);
    const b = runLeaseWorker(fx, "sync", dir, log, 60);
    const [ra, rb] = await Promise.all([a.line(), b.line()]);
    await Promise.all([a.exited, b.exited]);
    expect(syncLog(log)).toHaveLength(1);
    expect(Math.max(ra.ms, rb.ms)).toBeLessThan(2500); // nobody waited out the 1 s sync + start-up
  }, 60_000);
});
