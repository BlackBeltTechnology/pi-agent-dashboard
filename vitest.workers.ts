/**
 * Single source of truth for the vitest worker target.
 *
 * Every parallel vitest project imports this value instead of restating
 * the target inline, so the suite's concurrency policy has one grep point and a
 * future tuning change is one edit instead of ~27. Deliberately serial
 * projects (`maxWorkers: 1`) do NOT import this module — it carries the
 * parallel default only, it is not a mandate.
 *
 * Imported by RELATIVE path from each `vitest.config.ts` on purpose: hosting
 * it in a workspace package would force a new dependency edge onto every
 * importing package (including leaf publishable ones) purely to read a
 * number. A path import adds no edge and cannot create a cycle.
 *
 * See change: make-test-suite-deterministic (design D3).
 */
/** A positive integer (`"8"`) or a percentage `"1%"`–`"100%"`; anything else is malformed. */
const VALID_OVERRIDE = /^(?:[1-9]\d*|(?:[1-9]\d?|100)%)$/;

/**
 * Resolve the parallel worker target from the environment (pure, dependency-free).
 *
 * Default `"50%"`. `PI_VITEST_MAX_WORKERS` (positive integer or `"1%"`–`"100%"`) overrides it so an
 * operator can opt up (e.g. `"75%"`); an unset, empty or malformed value falls back to the default
 * without throwing. `"75%"` is NOT the default: measured on 18 cores it saves ~14% of full-suite
 * wall-clock but made timing-sensitive server/kb tests flaky. Never derived from observed load.
 *
 * See change: speed-up-vitest-suite (design D2).
 */
export function resolveParallelMaxWorkers(
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | number {
  const override = env.PI_VITEST_MAX_WORKERS;
  if (override !== undefined && VALID_OVERRIDE.test(override)) {
    return override.endsWith("%") ? override : Number(override);
  }
  return "50%";
}

export const PARALLEL_MAX_WORKERS = resolveParallelMaxWorkers();

/**
 * Budget-lane switch (change: stabilize-blocking-test-lanes, design.md D1).
 *
 * The list lives in the dependency-free `vitest.budget-exclude.ts` so the
 * serial projects, which never import this module, can spread it too
 * (change: migrate-budget-assertions, design.md D9). Re-exported here so every
 * parallel config keeps importing it from one place.
 */
export { BUDGET_TEST_EXCLUDE } from "./vitest.budget-exclude";
