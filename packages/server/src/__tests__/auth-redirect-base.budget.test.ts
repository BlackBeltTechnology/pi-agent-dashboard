/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * P1 — 100k `buildRedirectUri` builds stay inside the budget. Moved from `auth-redirect-base.test.ts`.
 * See change: migrate-budget-assertions.
 */
import { describe, expect, it, vi } from "vitest";

const tunnelUrl = { value: null as string | null };
vi.mock("../tunnel/tunnel.js", () => ({
  getTunnelUrl: () => tunnelUrl.value,
  liveTunnelOrigins: () => (tunnelUrl.value ? [tunnelUrl.value] : []),
}));

import { buildRedirectUri } from "../auth/auth.js";

const TUNNEL = "https://abc.share.zrok.io";
const OVERRIDE = "https://pi.example.com";
const PORT = 8000;

describe("buildRedirectUri — cost", () => {
  it("P1: 100k builds with an override stay well inside the budget", () => {
    tunnelUrl.value = TUNNEL;
    const started = performance.now();
    for (let i = 0; i < 100_000; i++) buildRedirectUri("github", PORT, OVERRIDE);
    const elapsed = performance.now() - started;
    // Contention budget, not a machine-speed encoding. Measured: ~10 ms
    // isolated, 22 ms with every core saturated by an unrelated load, and
    // 101 ms inside the fully saturated 8-fork full-suite run — the old 100 ms
    // ceiling sat exactly on that boundary and flaked. 1000 ms is ~10x the
    // worst observed contention and ~100x the isolated cost, while still
    // failing on a regression that moves real work into the builder: I/O or
    // per-op allocation would push 100k builds into whole seconds. The failure
    // message names the observed value so the next tuning step is measured.
    // See change: contention-harden-real-process-tests (poll-or-budget rule).
    expect(
      elapsed,
      `100k buildRedirectUri calls took ${elapsed.toFixed(1)}ms (budget 1000ms)`,
    ).toBeLessThan(1000);
  });
});
