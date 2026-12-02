/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed copies of the page-load burst (25 DISTINCT worktrees of one pinned repo requested at once):
 *   P2 — p99 event-loop delay, before vs after. "Before" is the legacy synchronous guard (`isAllowedCwd`, up to
 *        10 `spawnSync` probes per request) behind the same route shape; "after" is the shipped async, capped
 *        `admitCwd`. Real worktrees, real git behind a ~30 ms/probe shim, so the sync arm's loop blocking is
 *        deterministic. The measured numbers are printed.
 *   P1 — with git slowed to ~900 ms per probe, `/api/health` p99 stays under 250 ms while the 25 admissions
 *        are pending.
 * The functional outcomes (every worktree admitted, health served) stay in `admission-burst.test.ts`.
 *
 * See change: harden-plugin-cwd-admission (test-plan #P1, #P2); migrate-budget-assertions (B-mcpc-01, M-mcpc-01).
 */
import { makeSlowGitShim, resolveRealGit, useGitPath } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-shim.js";
import { describe, expect, it } from "vitest";
import { burst, newServer, p99, useBurstFixture } from "./helpers/admission-burst-harness.js";

const fx = useBurstFixture();

describe("25-worktree page-load burst (budgets)", () => {
  it("P2: p99 event-loop delay is lower with async admission than with the legacy sync guard (git ~30 ms/probe)", async () => {
    const restore = useGitPath(makeSlowGitShim(30, resolveRealGit()));
    let a: Awaited<ReturnType<typeof burst>>;
    let b: Awaited<ReturnType<typeof burst>>;
    try {
      const before = await newServer("before", fx.main());
      b = await burst(before.base, fx.worktrees());
      await before.app.close();
      const after = await newServer("after", fx.main());
      a = await burst(after.base, fx.worktrees());
      await after.app.close();
    } finally {
      restore();
    }

    // eslint-disable-next-line no-console
    console.log(`[P2] p99 event-loop delay: before=${b.p99Ms.toFixed(1)} ms, after=${a.p99Ms.toFixed(1)} ms`);
    expect(b.statuses.every((s) => s === 200)).toBe(true);
    expect(a.statuses.every((s) => s === 200)).toBe(true); // every worktree admitted, none a false 403/503
    expect(a.p99Ms).toBeLessThan(b.p99Ms);
  }, 120_000);

  it.skipIf(process.platform === "win32")(
    "P1: /api/health p99 stays under 250 ms while 25 admissions run with git at ~900 ms per probe",
    async () => {
      const shim = makeSlowGitShim(900, resolveRealGit());
      const restore = useGitPath(shim);
      const { app, base } = await newServer("after", fx.main());
      try {
        const r = await burst(base, fx.worktrees());
        // eslint-disable-next-line no-console
        console.log(`[P1] /api/health p99=${p99(r.healthMs).toFixed(1)} ms over ${r.healthMs.length} polls`);
        expect(r.healthMs.length).toBeGreaterThan(5);
        expect(p99(r.healthMs)).toBeLessThan(250);
        // Nothing is mis-reported as a refusal: each is 200 (fast enough) or a transient 503.
        expect(r.statuses.every((s) => s === 200 || s === 503)).toBe(true);
      } finally {
        restore();
        await app.close();
      }
    },
    60_000,
  );
});
