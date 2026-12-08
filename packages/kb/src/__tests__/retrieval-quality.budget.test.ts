/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Gross-regression guard: mean search over the ~40-chunk fixture corpus stays under 50 ms. (The spec's
 * 50 ms median budget, kb-fts5-search-store, is over a ~22 000-chunk corpus; this only guards gross
 * regressions.) Split from `retrieval-quality.test.ts`. See change: migrate-budget-assertions (B-kb-14).
 */
import { rmSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SqliteFtsStore } from "../sqlite-store.js";
import { makeRetrievalFixture, RQ_QUERY } from "./helpers/retrieval-quality-fixture.js";

describe("store: search speed on the fixture corpus", () => {
  let dir: string;
  let store: SqliteFtsStore;
  beforeAll(async () => {
    ({ dir, store } = await makeRetrievalFixture());
  });
  afterAll(() => {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("does not become pathologically slow on the fixture corpus", () => {
    store.search(RQ_QUERY, { limit: 10 }); // warm the prepared statement
    const t = performance.now();
    for (let i = 0; i < 10; i++) store.search(RQ_QUERY, { limit: 10 });
    expect((performance.now() - t) / 10).toBeLessThan(50);
  });
});
