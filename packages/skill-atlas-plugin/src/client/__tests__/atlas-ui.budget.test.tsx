/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed copy of the pathological-slashes case of `atlas-ui.test.tsx` (CodeQL js/polynomial-redos): a broadcast
 * whose cwd is a 30,000-slash run is handled in linear time (< 50 ms). The no-refetch outcome stays in the blocking copy.
 * See change: add-skill-atlas-screen; migrate-budget-assertions (B-atlas-01).
 */
import { render, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { broadcast, okGraph, Probe, star, useAtlasHarness } from "./helpers/atlas-ui-harness.js";

const { Shell, ws } = useAtlasHarness();

describe("useSkillGraph cwd matching (budgets)", () => {
  it("a pathological run of slashes is handled in linear time and does not match", async () => {
    const f = okGraph(star());
    render(<Shell><Probe cwd="/repo" /></Shell>);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    const t0 = performance.now();
    broadcast(ws(), `${"/".repeat(30_000)}x`);
    expect(performance.now() - t0).toBeLessThan(50);
    expect(f).toHaveBeenCalledTimes(1);
  });
});
