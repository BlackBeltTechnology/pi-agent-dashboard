/**
 * Page-load burst: 25 DISTINCT worktrees of one pinned repo requested at once.
 *
 *   P2 — real worktrees, real git behind a ~30 ms/probe shim: every worktree is admitted by the shipped
 *        async, capped `admitCwd` (none a false 403/503). The event-loop-delay comparison against the
 *        legacy synchronous guard (`isAllowedCwd`) is timed and lives in `admission-burst.budget.test.ts`.
 *   P1 — with git slowed to ~900 ms per probe, `/api/health` on the same server keeps being served
 *        while the 25 admissions are pending; the `/api/health` p99 < 250 ms bound is timed and lives
 *        in `admission-burst.budget.test.ts`.
 *
 * See change: harden-plugin-cwd-admission (test-plan #P1, #P2); migrate-budget-assertions (B-mcpc-01, M-mcpc-01).
 */
import { makeSlowGitShim, resolveRealGit, useGitPath } from "@blackbelt-technology/pi-dashboard-shared/test-support/git-shim.js";
import { describe, expect, it } from "vitest";
import { burst, newServer, useBurstFixture } from "./helpers/admission-burst-harness.js";

const fx = useBurstFixture();

describe("25-worktree page-load burst", () => {
  it("P2: every worktree is admitted with async admission (git ~30 ms/probe), none a false 403/503", async () => {
    const restore = useGitPath(makeSlowGitShim(30, resolveRealGit()));
    let a: Awaited<ReturnType<typeof burst>>;
    try {
      const after = await newServer("after", fx.main());
      a = await burst(after.base, fx.worktrees());
      await after.app.close();
    } finally {
      restore();
    }
    expect(a.statuses.every((s) => s === 200)).toBe(true); // every worktree admitted, none a false 403/503
  }, 120_000);

  it.skipIf(process.platform === "win32")(
    "P1: /api/health keeps being served while 25 admissions run with git at ~900 ms per probe",
    async () => {
      const shim = makeSlowGitShim(900, resolveRealGit());
      const restore = useGitPath(shim);
      const { app, base } = await newServer("after", fx.main());
      try {
        const r = await burst(base, fx.worktrees());
        expect(r.healthMs.length).toBeGreaterThan(5);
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
