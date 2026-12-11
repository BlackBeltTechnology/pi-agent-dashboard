# Spec Delta

## MODIFIED Requirements

### Requirement: Budget test files run only in the nightly budget lane
A budget test bounds a wall-clock duration or process-memory amount from above, or one by another. A budget file is named `<name>.budget.test.<ext>`. Each vitest config collecting one SHALL exclude `*.budget.test.*` unless `RUN_BUDGET_TESTS=1`. No budget case SHALL execute in `npm test`, a PR CI lane or the publish tag gate. Of the repo's scripts, configs and workflows, only `test:budget` SHALL set `RUN_BUDGET_TESTS`. In CI only the nightly `ubuntu-latest` budget job SHALL run them.

A budget file SHALL carry no opt-in environment gate of its own (`PI_BENCH`, `RUN_CI_SCENARIOS`, `CI_SCENARIOS`, an adoption flag): the lane is the opt-in, and a case a gate would skip there reads as passing without running. A condition that only selects which case registers, where every registered case executes, is not a gate. A case moved into a budget file SHALL drop such a gate. A case that stays outside the lane under a declared opt-in measurement gate is governed by "A budget-assertion guard reports budget assertions in blocking lanes".

Every package with a budget file SHALL be collected by a project of the root vitest config that excludes `*.budget.test.*` unless `RUN_BUDGET_TESTS=1`. The `electron` package is not a root project, so `packages/electron/vitest.budget.config.ts` SHALL be a hand-listed root project, as `packages/electron/vitest.build-contract.config.ts` is. It SHALL include `src/**/*.budget.test.ts` and apply the budget exclusion, so it collects a file only under `RUN_BUDGET_TESTS=1`.

#### Scenario: The local suite does not collect budget files
- **WHEN** a developer runs `npm test` without `RUN_BUDGET_TESTS` set
- **THEN** no `*.budget.test.*` file SHALL be collected, and none of its code SHALL run

#### Scenario: Blocking runs never set the lane variable
- **WHEN** `npm test`, a PR CI job or the publish tag gate runs, including the test selector and the blocking lane check
- **THEN** no config, test, script or workflow step they run SHALL set `RUN_BUDGET_TESTS`
- **AND** the blocking lane check SHALL remove it from its own and every child's environment

#### Scenario: One command runs only the budget lane
- **WHEN** a developer runs `npm run test:budget`
- **THEN** only `*.budget.test.*` files SHALL execute, one file at a time
- **AND** a case SHALL be skipped only by a runtime gate of its own, such as the blender real-runtime gate on a machine without that runtime

#### Scenario: An electron budget file is collected by a root project
- **WHEN** `packages/electron/src/lib/browser-host/__tests__/tee.budget.test.ts` exists and `npm run test:budget` runs
- **THEN** the root project `packages/electron/vitest.budget.config.ts` SHALL collect it
- **AND** without `RUN_BUDGET_TESTS` that project SHALL collect no file, and the blocking lane check SHALL pass

#### Scenario: A moved opt-in benchmark drops its gate
- **WHEN** `route-admission.bench.test.ts`, which is skipped unless `PI_BENCH` is set, becomes `route-admission.budget.test.ts`
- **THEN** the budget file SHALL hold no `PI_BENCH` gate
- **AND** every case in it SHALL run in the nightly budget job

#### Scenario: A deterministic byte budget stays blocking
- **WHEN** a test asserts a bundle's byte size, as `mdi-chunk-size` does
- **THEN** it SHALL NOT be classified as a budget test and SHALL stay in the PR lanes

#### Scenario: A lower-bound wait stays blocking
- **WHEN** a test asserts `expect(Date.now() - start).toBeGreaterThanOrEqual(delayMs)`
- **THEN** it SHALL NOT be classified as a budget test and SHALL stay in its blocking lane

#### Scenario: A count under fake timers stays blocking
- **WHEN** a test runs under `vi.useFakeTimers()` and asserts a render count, as `SessionList.actions-menu.test.tsx` P1 does
- **THEN** it SHALL NOT be classified as a budget test and SHALL stay in its blocking lane

#### Scenario: Blocking jobs keep blocking
- **WHEN** PR CI computes `ci-result`
- **THEN** `ci-result` SHALL still need `unit-macos`, `unit-windows` and `ci-scenarios`, and none of these jobs SHALL be `continue-on-error`

