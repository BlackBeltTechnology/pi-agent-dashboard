# Spec Delta

## MODIFIED Requirements

### Requirement: Test files execute in parallel across worker forks
The vitest suite SHALL run test files concurrently across multiple workers (`maxWorkers > 1`) rather than one serial worker per project: worker forks (`pool: "forks"`) for server, extension, node, and `setup-home-perfile.ts` projects, and worker threads (`pool: "threads"`, `isolate: true`) for `packages/client` jsdom tests after isolating `process.env`-mutating and process-spawning tests. Parallelism SHALL be enabled per project only after that project's shared-state hazards (filesystem HOME, ports, localStorage, and for threads `process.env`) are isolated. The full run SHALL remain green and non-flaky (verified by 3 consecutive passing runs) at each enabled step.

The parallel worker target SHALL be declared in exactly one dependency-free module (`vitest.workers.ts`) and imported by every vitest config that runs in parallel AND declares a worker setting, rather than duplicated as a literal per package. The target SHALL default to `"50%"` of logical cores and SHALL accept a validated `PI_VITEST_MAX_WORKERS` override (positive integer or `"1%"`–`"100%"`), falling back safely to the default when unset, empty, or malformed. A project that deliberately runs serially SHALL state `maxWorkers: 1` explicitly and SHALL NOT import the module; the module carries the parallel default, not a mandate on every config. A config that declares NO worker setting (`dashboard-plugin-skill` at adoption) is exempt from the import mandate — vitest's unset default (`numCpus-1`) differs from the target, so adopting there would change its effective count. The module SHALL be positioned so that adopting it introduces no new `package.json` dependency edge for any package. The target value SHALL NOT be derived from observed machine load: a vitest config is evaluated before workers fork, so a load reading taken there cannot observe run-induced contention.

#### Scenario: Pure projects run parallel
- **WHEN** `npm test` runs the `shared`, `extension`, `client-utils`, plugin, and `scripts` projects
- **THEN** their test files SHALL execute across multiple forks
- **AND** the run SHALL pass with no flakes across 3 consecutive runs

#### Scenario: Faster than serial baseline
- **WHEN** the full suite runs with parallelism enabled
- **THEN** wall-clock time SHALL be materially lower than the `maxWorkers: 1` baseline
- **AND** no test SHALL fail due to the change in concurrency

#### Scenario: Worker target has a single source of truth
- **WHEN** a package's vitest config sets a parallel worker target
- **THEN** it SHALL import that value from the shared module
- **AND** no package config SHALL restate the parallel target as a literal

#### Scenario: Adopting the module adds no dependency edge
- **WHEN** a vitest config imports the shared worker module
- **THEN** its package SHALL NOT gain a new entry in its `package.json` dependencies or devDependencies
- **AND** no workspace dependency cycle SHALL be introduced

#### Scenario: Deliberately serial projects stay serial
- **GIVEN** the 7 projects that run serially by design — `electron`, `image-fit-extension`, `kb-extension`, `mockup-loop`, `nano-banana`, `video-production`, `video-transcription`
- **WHEN** the shared module is adopted
- **THEN** each SHALL continue to declare `maxWorkers: 1` explicitly
- **AND** each SHALL NOT import the shared module
- **AND** its effective worker count SHALL be unchanged

#### Scenario: Consolidation changes no effective worker count
- **WHEN** the suite runs before and after the shared module is adopted
- **THEN** every project's effective worker count SHALL be identical
- **AND** CI's worker count SHALL be unchanged

#### Scenario: Client jsdom project passes deterministically under worker threads
- **WHEN** `packages/client` runs with `pool: "threads"` and `isolate: true`
- **THEN** all client jsdom tests SHALL pass across 3 consecutive runs with zero `process.env` race or thread-safety failures
- **AND** `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, and `setup-home-perfile.ts` projects SHALL retain `pool: "forks"`

#### Scenario: Worker target defaults to 50% and validates env override
- **WHEN** `resolveParallelMaxWorkers(env)` is evaluated
- **THEN** with `{}` or `{ CI: "true" }` it SHALL return `"50%"`
- **AND** with `{ PI_VITEST_MAX_WORKERS: "100%" }` or `{ PI_VITEST_MAX_WORKERS: "8" }` it SHALL return `"100%"` or `8`
- **AND** with invalid values (`""`, `"0"`, `"-1"`, `"150%"`, `"abc"`) it SHALL fall back to `"50%"` without throwing
