/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Forge sync latency budget (add-kb-git-forge-scope test-plan #P1): a slow forge (real 5 s delay, fake
 * adapter, no process) never blocks a search past the wait budget (searchWaitMs 2000 -> < 2500 ms). The
 * "forge syncing" outcome stays in the blocking case of `git-scope-sync.test.ts`.
 * See change: migrate-budget-assertions (B-kb-10).
 */
import { describe, expect, it } from "vitest";
import { FakeForge, fakeItem, GH_REMOTE, scopeFor, searchItems, useGitFixture } from "./helpers/git-fixture.js";

const fx = useGitFixture();

describe("sync budget and latency", () => {
  it("P1: a slow forge never blocks a search past the wait budget", async () => {
    const dir = fx.repo({ remote: GH_REMOTE });
    const forge = new FakeForge();
    forge.delayMs = 5000;
    forge.items = [fakeItem("pr", 1, "item 1")];
    const scope = scopeFor(fx, { adapterFor: () => forge, gitConfig: { searchWaitMs: 2000 } });
    const t0 = Date.now();
    const r = await searchItems(scope, dir);
    expect(Date.now() - t0).toBeLessThan(2500);
    expect(r.text).toContain("forge syncing");
    await scope.shutdown(); // aborts the background request
  });
});
