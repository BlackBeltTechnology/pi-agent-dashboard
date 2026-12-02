import { configDefaults, defineConfig } from "vitest/config";
import { BUDGET_TEST_EXCLUDE, PARALLEL_MAX_WORKERS } from "../../vitest.workers";

/**
 * Third vitest project for packages/electron, scoped to the BUDGET files only
 * (`src/**\/*.budget.test.ts`).
 *
 * Why it exists: `packages/electron` as a whole is not in the root
 * `test.projects` list (orphaned tests that need ambient PATH/mocks), and the
 * build-contract config lists its files by name. A budget file there would
 * therefore run in no lane. This project is the nightly budget lane's door
 * into electron: `test:budget` (`RUN_BUDGET_TESTS=1`) lifts the exclusion and
 * collects `*.budget.test.ts`; every blocking run keeps `BUDGET_TEST_EXCLUDE`
 * in place, so the project collects nothing (the root runner tolerates an
 * empty project, and `test:budget` passes `--passWithNoTests`).
 *
 * The include is deliberately narrow: widening it to `src/**\/*.test.ts` would
 * pull the orphaned electron tests into every root run. The worker target and
 * `globalSetup` mirror the build-contract project: the root runner refuses to
 * group two projects that disagree on `maxWorkers` under the same
 * `sequence.groupOrder`.
 *
 * See change: migrate-budget-assertions (design D9, O7).
 */
export default defineConfig({
	test: {
		name: "electron-budget",
		include: ["src/**/*.budget.test.ts"],
		exclude: [...configDefaults.exclude, ...BUDGET_TEST_EXCLUDE],
		environment: "node",
		pool: "forks",
		maxWorkers: PARALLEL_MAX_WORKERS,
		globalSetup: ["@blackbelt-technology/pi-dashboard-shared/test-support/setup-home.ts"],
	},
});
