// Budget lane: spec-collateral CLI over 700 specs × 8 requirements with 60 identifiers completes
// in < 10 s (test-plan P2). Named `*.budget.test.*`, so `BUDGET_TEST_EXCLUDE` keeps it out of every
// blocking run; the nightly `budget` job sets RUN_BUDGET_TESTS=1. No env gate. Moved whole from
// `spec-collateral.test.mjs` (B-scripts-14): exit 0 is asserted by every CLI case there.
// Shared fixtures: helpers/spec-collateral-fixtures.mjs. See change: migrate-budget-assertions.
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createFixtureStore, run, spec } from "./helpers/spec-collateral-fixtures.mjs";

const store = createFixtureStore();
beforeAll(store.setup);
afterAll(store.teardown);

describe("CLI budget", () => {
  it("P2 700 specs × 8 requirements with 60 identifiers completes in < 10 s", () => {
    const ids = Array.from({ length: 60 }, (_, i) => `perfIdent${i}x`);
    const specs = {};
    for (let s = 0; s < 700; s++) {
      specs[`perf-cap-${s}`] = spec(...Array.from({ length: 8 }, (_, r) => [`Req ${r}`, `mentions ${ids[(s * 8 + r) % 60]} and more prose here`]));
    }
    const dir = store.fixture("perf", { specs, change: { "proposal.md": ids.map((i) => `\`${i}\``).join(" ") } });
    const t0 = Date.now();
    const r = run(dir, "--change", "the-change", "--json");
    expect(r.status).toBe(0);
    expect(Date.now() - t0).toBeLessThan(10_000);
  });
});
