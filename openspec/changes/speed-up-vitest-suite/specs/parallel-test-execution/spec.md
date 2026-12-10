# Spec Delta

## MODIFIED Requirements

### Requirement: Test files execute in parallel across worker forks
The vitest suite SHALL run test files concurrently across multiple workers (`maxWorkers > 1`) rather than one serial worker per project: worker forks (`pool: "forks"`) for server, extension, node, and `setup-home-perfile.ts` projects, and worker threads (`pool: "threads"`, `isolate: true`) for `packages/client` jsdom tests after isolating `process.env`-mutating and process-spawning tests. Parallelism SHALL be enabled per project only after that project's shared-state hazards (filesystem HOME, ports, localStorage, and for threads `process.env`) are isolated. The full run SHALL remain green and non-flaky (verified by 3 consecutive passing runs) at each enabled step.

The parallel worker target SHALL be declared in exactly one dependency-free module (`vitest.workers.ts`) and imported by every vitest config that runs in parallel AND declares a worker setting, rather than duplicated as a literal per package. The target SHALL default to `"75%"` of logical cores locally and `"50%"` when `process.env.CI` is set, and SHALL accept a validated `PI_VITEST_MAX_WORKERS` override (positive integer or `"1%"`–`"100%"`), falling back safely to the default when unset, empty, or malformed. A project that deliberately runs serially SHALL state `maxWorkers: 1` explicitly and SHALL NOT import the module. The module SHALL be positioned so that adopting it introduces no new `package.json` dependency edge for any package. The target value SHALL NOT be derived from observed machine load.

#### Scenario: Client jsdom project passes deterministically under worker threads
- **WHEN** `packages/client` runs with `pool: "threads"` and `isolate: true`
- **THEN** all client jsdom tests SHALL pass across 3 consecutive runs with zero `process.env` race or thread-safety failures
- **AND** `packages/server`, `packages/extension`, `packages/client/vitest.node.config.ts`, and `setup-home-perfile.ts` projects SHALL retain `pool: "forks"`

#### Scenario: Worker target defaults to 75% locally, 50% in CI, and validates env override
- **WHEN** `resolveParallelMaxWorkers(env)` is evaluated
- **THEN** with `{}` it SHALL return `"75%"`
- **AND** with `{ CI: "true" }` it SHALL return `"50%"`
- **AND** with `{ PI_VITEST_MAX_WORKERS: "100%" }` or `{ PI_VITEST_MAX_WORKERS: "8" }` it SHALL return `"100%"` or `8`
- **AND** with invalid values (`""`, `"0"`, `"-1"`, `"150%"`, `"abc"`) it SHALL fall back to the local/CI default without throwing
