# parallel-test-execution Specification

## Purpose

This capability covers running the vitest suite in parallel across worker forks for materially faster wall-clock time, while isolating per-file shared-state hazards (filesystem HOME, server ports, localStorage) so the run stays green and non-flaky.

## Requirements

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

### Requirement: Each test file gets an isolated HOME
A per-file setup hook (`setupFiles`, executed inside each worker fork before the test file's imports) SHALL assign `process.env.HOME` to a unique temporary directory and pre-create `.pi/agent/sessions` and `.pi/dashboard` within it. The existing `globalSetup` tripwire (throws when `HOME` equals the real user home) SHALL remain as a second-line guard.

#### Scenario: Parallel files do not share HOME state
- **WHEN** two server test files that read/write `$HOME/.pi` run in parallel forks
- **THEN** each SHALL operate on its own temporary HOME
- **AND** neither SHALL observe or corrupt the other's `.pi/dashboard` files or locks

#### Scenario: Real user home still protected
- **WHEN** any test runs
- **THEN** `process.env.HOME` SHALL NOT equal the real user home
- **AND** the tripwire SHALL abort the run if it does

### Requirement: Server-boot tests use OS-assigned ports
Tests that boot a real server SHALL bind `port: 0` (OS-assigned) via `createTestServer()` or the `httpPort()`/`piPort()` getters, NOT hardcoded port numbers. No server-boot test SHALL rely on a fixed port literal.

#### Scenario: No port collisions under parallelism
- **WHEN** multiple server-boot test files run in parallel forks
- **THEN** each SHALL bind an OS-assigned port
- **AND** no test SHALL fail with `EADDRINUSE`

#### Scenario: Hardcoded ports rejected
- **WHEN** a server-boot test is added or modified
- **THEN** a guard test SHALL fail if it binds a hardcoded port instead of `port: 0`/`createTestServer()`

### Requirement: localStorage is isolated per fork
Parallel forks SHALL NOT share a single `--localstorage-file`. The per-file setup hook SHALL assign a unique localStorage file per fork (or the suite SHALL otherwise guarantee no two parallel forks write the same localStorage file).

#### Scenario: Parallel forks do not corrupt localStorage
- **WHEN** tests in parallel forks write to localStorage
- **THEN** each fork SHALL use its own localStorage backing
- **AND** no test SHALL observe another fork's localStorage writes

### Requirement: Timeouts and async waits tolerate fork contention
The suite SHALL set test timeouts and async-wait budgets that absorb CPU
oversubscription under parallel forks, so healthy tests do not fail on timing
alone. The server project SHALL set a package-level `testTimeout` well above the
5s default (30s) to cover full-server boots (`vi.resetModules()` + fresh
`import` cold-transforms under `pool:"forks"`), git worktree spawns, and
subprocess probes. The client project SHALL set a package-level `testTimeout`
(15s) and SHALL raise the Testing-Library global `asyncUtilTimeout` (10s) so
`waitFor`/`findBy*` polls do not expire before an effect, mock call, or state
update lands; the 10s poll ceiling leaves a 5s margin under the 15s package
`testTimeout`. Projects whose tests scan the whole tree or shell out (the
`shared` tree-scan lint suite, `bus-client` codegen, `extension` session/agent
commands, the root `scripts` harness tests) SHALL set a package-level
`testTimeout` with the same contention headroom (30s) rather than inherit the
5s default. Tests SHALL assert on polled DOM/mock state (`waitFor`) rather
than a fixed number of macrotask ticks, and SHALL NOT depend on shared
module-level fixtures restored only at a test's end (skipped on throw, which
cascades into unrelated tests).

The prohibition on fixed-tick waits SHALL be machine-enforced by a guard test rather than left to review, and the client suite SHALL contain no violations when the guard lands. A client test file SHALL NOT await a bare `setTimeout` used as an async barrier before a one-shot assertion. A test that genuinely exercises timer behaviour, or that yields inside a mock implementation rather than gating an assertion, MAY opt out with an explicit inline comment naming the reason. The opt-out SHALL apply to the annotated occurrence only, never to the whole file, so a barrier added to that file later is still flagged.

The prohibition extends to REAL-PROCESS outcomes: a test that spawns a process
(keeper, mock-pi, wrapper, server) SHALL assert its observable outcomes by
polling a bounded condition, never by a one-shot read taken a fixed interval
after an event, and SHALL NOT gate on a wall-clock budget tighter than the
fork-count-scaled contention the suite itself creates.

A wall-clock or process-memory assertion that measures performance (an operation's
speed or memory) SHALL NOT run in a blocking lane and SHALL NOT be loosened or
scaled in place to absorb fork contention. It SHALL move to a `*.budget.test.*` file
of the nightly budget lane, threshold unchanged. A deadline inside a functional case
SHALL be replaced by awaiting or polling the outcome under the package
`testTimeout`, as "A REWRITE keeps the case blocking without a duration bound"
states, and a real-process liveness deadline MAY instead be allow-listed in the budget
guard as "Every budget assertion has one disposition" states.

#### Scenario: Boot-heavy server test survives contention
- **WHEN** a server test that boots a full server runs concurrently with the
  rest of the suite across `"50%"` worker forks
- **THEN** it SHALL complete within the package `testTimeout`
- **AND** it SHALL NOT fail with "Test timed out in 5000ms"

#### Scenario: Client async assertion polls instead of guessing ticks
- **WHEN** a jsdom test triggers an async effect (FileReader decode, post-mount
  scroll, fetch-driven render) under fork contention
- **THEN** the assertion SHALL poll via `waitFor`/`findBy*` within
  `asyncUtilTimeout`
- **AND** it SHALL NOT fail with a one-shot `expected … got 0` / "Mock not
  called" race

#### Scenario: Shared fixture cannot cascade a failure
- **WHEN** a test mutates a shared module-level fixture and a sibling test in the
  same file depends on its canonical state
- **THEN** the fixture SHALL be reset in `beforeEach`
- **AND** a throw in one test SHALL NOT leave the fixture dirty for the next

#### Scenario: Fixed-tick barrier is rejected
- **GIVEN** a client test file that awaits a bare `setTimeout` as a barrier before a one-shot assertion
- **WHEN** the guard test runs
- **THEN** it SHALL fail and name the offending file

#### Scenario: Client suite is compliant when the guard lands
- **WHEN** the guard runs against the client suite at the moment this change lands
- **THEN** it SHALL report zero violations
- **AND** it SHALL hard-fail rather than warn

#### Scenario: Mock-internal yield is preserved, not converted
- **GIVEN** `PairLanding.test.tsx`, whose awaited timer sits inside a `postJson` mock so React can commit a render and gates no assertion
- **WHEN** this change lands
- **THEN** that timer SHALL remain in place
- **AND** the test's assertions and coverage SHALL be unchanged

#### Scenario: Deliberate timer use opts out per occurrence
- **GIVEN** a client test that awaits a timer to exercise debounce or throttle behaviour, or that yields inside a mock implementation rather than gating an assertion, and carries an inline opt-out comment naming the reason directly above it
- **WHEN** the guard test runs
- **THEN** it SHALL NOT flag that occurrence

#### Scenario: A file-level opt-out does not waive later violations
- **GIVEN** a client test file containing one annotated opt-out occurrence
- **WHEN** an un-annotated awaited-timer barrier is added elsewhere in the same file
- **THEN** the guard SHALL flag the new occurrence

#### Scenario: FileReader-backed paste assertions poll
- **WHEN** `useImagePaste.test.ts` decodes pasted images through `FileReader`
- **THEN** every assertion on `pendingImages` SHALL poll via `waitFor`
- **AND** the file SHALL pass in the full parallel run across 3 consecutive runs

#### Scenario: Real-process outcome is polled, not one-shot read

- **WHEN** a test spawns a real process and asserts on the process's recorded
  state after an event (rotation, signal, exit)
- **THEN** the assertion SHALL poll a bounded observable condition
- **AND** SHALL NOT fail because the process had not yet written the state at
  the moment of a single read

#### Scenario: Wall-clock budgets carry contention headroom

- **WHEN** a functional test awaits an outcome under a timeout or a poll ceiling
- **THEN** the timeout SHALL tolerate the parallel suite's fork contention
- **AND** a timeout that fails under a loaded 8-fork run while passing in
  isolation SHALL be treated as a defect in the timeout, not the machine

#### Scenario: A performance budget moves to the budget lane instead of scaling in place
- **WHEN** a test asserts an operation completes inside a wall-clock budget, or stays under a process-memory ceiling, and the case exists to measure that speed or memory
- **THEN** the assertion SHALL be in a `*.budget.test.*` file with its threshold unchanged
- **AND** a budget that fails under a loaded 8-fork run while passing in isolation SHALL NOT be widened in a blocking lane

### Requirement: Real-process tests run in a dedicated low-concurrency phase
Server tests that spawn a real operating-system process under test SHALL be collected by a dedicated vitest project that is NOT part of the parallel unit run. Such processes include a keeper, a mock-pi, a wrapper, a signal-forwarding CLI, or a full server process whose outcome is observed through the process table, a socket, or a log file.

That project SHALL NEVER run concurrently with the parallel projects on the same machine. Locally it SHALL run after the parallel projects complete. In CI it MAY instead run on its own runner. It SHALL use at most two concurrent forks and a per-test and per-hook budget of 60 s.

The main server project SHALL exclude exactly the files the real-process project includes, plus `*.budget.test.*` files. A repo-lint test SHALL fail when a file is in both, when a server test file that is not a `*.budget.test.*` file is in neither, or when a test that spawns a process is added to the main project. A server `*.budget.test.*` file is in neither phase by design; the blocking budget lane check, not this lint, refuses one that the budget lane would not run. A server budget file that spawns only through `execFile`, `execFileSync` or `execSync` matches no spawn predicate and needs no marker. A server budget file that matches the spawn predicate (a value import of `spawn`, `spawnSync` or `fork` from `node:child_process`, or a call of a listed helper) SHALL carry a `// real-process-exempt: <reason>` marker, a `//` line comment whose reason holds at least one non-whitespace character, because the budget lane runs files one at a time and needs no real-process phase. The single command `npm test` SHALL run both phases in sequence; its parallel phase skips slow-tier files unless `RUN_SLOW_TESTS=1` (requirement "The default local lane runs no slow-tier file").

#### Scenario: Keeper rotation test is not starved
- **WHEN** `npm test` runs on a loaded runner
- **THEN** `rpc-keeper/__tests__/keeper.test.ts` SHALL execute only after the parallel projects have finished
- **AND** at most one other real-process test file SHALL run concurrently with it

#### Scenario: CI runs the phase on its own runner
- **WHEN** CI selects any real-process test file
- **THEN** those files SHALL run in a job that executes no parallel-project tests
- **AND** that job SHALL use at most two concurrent forks

#### Scenario: A real-process test added to the main project is refused
- **WHEN** a new `packages/server/src/**/__tests__/*.test.ts` spawns a keeper or a mock-pi and is not listed in the real-process project
- **THEN** the repo-lint test SHALL fail naming the file

#### Scenario: A server budget file is in neither phase
- **WHEN** `packages/server/src/access/__tests__/ladder-perf.budget.test.ts` exists and is not listed in the real-process project
- **THEN** the repo-lint test SHALL pass
- **AND** neither phase SHALL collect it, and the blocking budget lane check SHALL count it as in the budget lane

#### Scenario: A budget file that only shells out needs no marker
- **WHEN** a server `*.budget.test.ts` file runs git through `execFileSync` and imports no `spawn`, `spawnSync` or `fork`
- **THEN** the repo-lint test SHALL pass without a `real-process-exempt` marker
- **AND** neither phase SHALL collect it

#### Scenario: A type-only import of a spawner is not a spawn
- **WHEN** a server `*.budget.test.ts` file holds `import type { spawn } from "node:child_process"` and no other spawn form
- **THEN** the repo-lint test SHALL pass without a `real-process-exempt` marker

#### Scenario: A marker without a reason or outside a line comment does not exempt
- **WHEN** a server `*.budget.test.ts` file value-imports `spawn` and carries `// real-process-exempt:` with a blank reason, or the text `real-process-exempt: x` only inside a string or block comment
- **THEN** the repo-lint test SHALL fail naming the file

#### Scenario: A spawning budget file carries the exemption marker
- **WHEN** a server `*.budget.test.ts` file value-imports `spawn` from `node:child_process`
- **THEN** the repo-lint test SHALL fail unless the file carries `// real-process-exempt: <reason>` with a non-empty reason
- **AND** with the marker the file SHALL be in neither phase and SHALL run in the budget lane

#### Scenario: Single command still covers everything
- **WHEN** a developer runs `npm test`
- **THEN** every test collected by either phase SHALL have executed exactly once (absent a CI retry), except `*.budget.test.*` files, which neither phase SHALL collect, and slow-tier files, which the parallel phase skips unless `RUN_SLOW_TESTS=1`

### Requirement: CI-only single retry for the real-process phase is reported, never silent
Under `CI`, the real-process project — and only that project — SHALL retry a failed test once. A test that passed on retry SHALL be distinguishable from a clean pass in the vitest JSON report uploaded by CI. Console output SHALL NOT be relied on for this: vitest's default reporter marks a retry only for tests it lists, so a retried PASS leaves no console trace. No other project SHALL configure retries. Outside `CI` the retry count SHALL be zero.

Separately, a failed scheduled `nightly-tests.yml` run SHALL have its failed jobs rerun once, as a whole job, as the `nightly-verification` capability defines. This is not a vitest retry and SHALL NOT add `retry` to any vitest config. `ci.yml` SHALL NOT rerun a failed job automatically. On pull requests only, a unit shard of `ci.yml` SHALL rerun its failed test files once, as "A pull request unit shard reruns failed files once, within limits" and "Limits of the pull request rerun" define.

#### Scenario: Retried test is attributable
- **WHEN** a real-process test fails once and passes on retry in CI
- **THEN** the job SHALL succeed
- **AND** the uploaded report SHALL list that test as passed while retaining the failed attempt's failure message, so the retry is distinguishable from a clean pass

#### Scenario: Locally there is no retry
- **WHEN** the same test fails on a developer machine
- **THEN** the run SHALL fail on the first failure

#### Scenario: A job rerun is not a vitest retry
- **WHEN** the nightly reruns a failed unit shard
- **THEN** no vitest config other than the real-process one SHALL set `retry`

#### Scenario: PR CI gets no rerun
- **WHEN** a unit shard is red after its file rerun was refused or failed
- **THEN** no job SHALL be rerun automatically, and `ci-result` SHALL fail

### Requirement: Named jsdom races are closed by polling
The following client tests SHALL assert on polled DOM/mock state and SHALL NOT issue a `fireEvent` before the state it depends on has been observed: `SettingsPanel` "buffers 'Initialize on worktree' and persists it only on Save"; `EditorSearchPanel` "keyboard: ArrowDown + Enter opens the selected result; Esc closes"; `FilePreviewContext` "Esc dismisses the hoisted overlay".

#### Scenario: Toggle is issued after the baseline landed
- **WHEN** the SettingsPanel test toggles "Initialize on worktree"
- **THEN** the click SHALL be issued only after the fetched config baseline is rendered
- **AND** the Save button SHALL be awaited via a polling query before it is clicked

### Requirement: Pure client tests run under the node environment
Client test files that exercise no DOM, browser global or React rendering SHALL run in a dedicated vitest project with `environment: "node"`, declared alongside the jsdom client project. No test file SHALL be included by both projects. The node project SHALL import the shared worker-target module and SHALL NOT restate the parallel target as a literal.

#### Scenario: Pure test runs without jsdom
- **WHEN** the suite runs a client util or reducer test that touches no DOM API
- **THEN** it SHALL execute in the node project
- **AND** the jsdom project SHALL NOT also execute it

#### Scenario: DOM test stays in jsdom
- **WHEN** a client test renders a component or reads `window`/`document`
- **THEN** it SHALL remain in the jsdom project and pass unchanged

### Requirement: Test files leave no shared state behind
Each client test file SHALL restore, before it finishes, every global it replaced or stubbed (`localStorage`, `getBoundingClientRect`, `matchMedia`, timers) and every module mock it registered, so that its pass/fail result does not depend on which file ran before it in the same worker.

#### Scenario: Order-independent result
- **WHEN** the jsdom client project runs with `--sequence.shuffle` under its current isolation setting
- **THEN** every test SHALL produce the same result as in the default order

### Requirement: Disabling per-file isolation is gated on measured safety
The jsdom client project SHALL run with `isolate: false` only if all of the following hold on the same commit: three consecutive full runs are green; a run with `--sequence.shuffle` is green; each test file still observes its own temporary `HOME`; no two parallel forks write the same localStorage file; and the median wall-clock time of the three green runs is no greater than the isolated baseline measured before the hygiene work. If any condition fails, the project SHALL keep `isolate: true` and the reason SHALL be recorded in the change's design notes.

#### Scenario: Gate passes
- **WHEN** all five conditions are verified on the candidate commit
- **THEN** `isolate: false` MAY be set on the jsdom client project
- **AND** the measured wall-clock time before and after SHALL be recorded

#### Scenario: Gate fails
- **WHEN** any condition fails
- **THEN** `isolate` SHALL remain `true`
- **AND** the hygiene and node-environment changes SHALL still land

#### Scenario: Correct but slower
- **WHEN** the four correctness conditions hold but the shared-state runs are slower than the isolated baseline
- **THEN** `isolate` SHALL remain `true`
- **AND** both wall-clock times SHALL be recorded in the change's design notes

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

### Requirement: A blocking lane check refuses a budget file outside the budget lane
A blocking check SHALL fail the `ci` job of PR CI and `npm test` when a vitest command of `npm test`, run without `RUN_BUDGET_TESTS`, collects a budget file, or when a tracked budget file is in no project of the root vitest config (the projects `npm run test:budget` runs) that excludes it with the budget entry, judged from the resolved project configs without setting `RUN_BUDGET_TESTS`. The check SHALL be separate from the blocking budget-assertion guard.

#### Scenario: A budget file a blocking run would collect fails the check
- **WHEN** a pull request adds `packages/x/src/__tests__/a.budget.test.ts` to a package whose vitest config does not exclude `*.budget.test.*` files
- **THEN** the blocking lane check SHALL fail the `ci` job, naming the file
- **AND** `npm test` SHALL fail through the same check

#### Scenario: A static judgement that drifts from vitest fails the check
- **WHEN** the lane check's include/exclude test, applied to the tracked non-budget test files, selects a set that differs from what `vitest list --filesOnly` collects for the root config
- **THEN** the blocking lane check SHALL fail, naming the differing files

#### Scenario: A budget file no project collects fails the check
- **WHEN** a tracked budget file sits where no vitest project collects it
- **THEN** the blocking lane check SHALL fail, naming the file

#### Scenario: A snapshot named like a budget file is not a budget file
- **WHEN** a tracked `packages/kb-plugin/src/server/__tests__/__snapshots__/kb-search-perf.budget.test.ts.snap` exists
- **THEN** the blocking lane check SHALL NOT report it
- **AND** the selector SHALL NOT list it in the budget-lane files

### Requirement: The budget cases observed failing in CI are in budget files
The budget cases observed failing in CI before the lane existed SHALL be in budget files: `kb-search-perf` P1 and its S61 tail bound, `browser-gateway-broadcast-serialize-once` P2, `ladder-perf` #P4, `graph-layout` #P1, `knip-scan` #P1, blender `real-binary` P1–P3, `provisioning` #P1 and `dependency-declarations` P1/P2. Moving a case SHALL leave in a blocking lane every functional assertion of that case that no blocking case already asserts.

#### Scenario: The blender budget cases leave the mixed file
- **WHEN** the lane is in place
- **THEN** blender P1–P3 SHALL be in `real-binary.budget.test.ts`
- **AND** the functional cases E10–E51 SHALL stay in `real-binary.test.ts` and run in their blocking job

#### Scenario: A moved case keeps its functional half blocking
- **WHEN** a moved budget case also asserts a functional outcome that no blocking case asserts, as `ladder-perf` #P4 asserts `reg.size` 0 beside its RSS bound
- **THEN** a blocking copy of the case without the bound SHALL stay in the original file

### Requirement: A budget-assertion guard reports budget assertions in blocking lanes
A guard SHALL report each upper-bound assertion outside `*.budget.test.*` files whose measured side holds a same-file clock or process-memory reading or a listed helper call, and each relative bound. It SHALL read a multi-line assertion as one statement, trace readings through assignments, `push`/`set` collections and same-file functions within the case, and ignore a clock faked for the case. A bare reading as bound side SHALL NOT be reported.

The guard SHALL NOT report these shapes, which are not budgets:

- a reading or tainted identifier held only in an object-literal property value, when its taint is neither a duration nor memory, including in a same-file function's `return` expression: `{ timestamp: Date.now() }` does not make the object a reading; `return { times }` with `times` holding durations still taints;
- a same-file function as a reading source, unless any `return` expression at its own level holds a reading or a value derived from one;
- a comparison where neither side is derived, which is an ordering check: each side is one bare instant reading, one identifier or member chain carrying only an instant taint, or an expression holding no reading. A taint is derived when arithmetic with a reading built it, or when it holds a duration reading or a memory reading;
- `Math.abs(a - b)` where both operands carry an instant-class taint (a bare instant reading or a name holding only instants); an operand that holds a duration or memory reading, or is derived by arithmetic over a reading, keeps the assertion reported;
- `expect(X).toBeGreaterThan(M)` or `toBeGreaterThanOrEqual(M)` as an upper bound on `M`, when `X` may itself be a clock value. `X` counts as a constant limit only when it is a numeric-literal expression (numeric literals joined by `+ - * / %` and parentheses, optionally followed by `as const`), a `const` bound to one, or a bare identifier that is a named or default value-import (not `import type`, not a namespace member); a property or call result, such as an expiry timestamp, is treated as a possible clock value.

The guard SHALL also report a reading taken from a `monitorEventLoopDelay` histogram (`.max`, `.percentile(`, `.mean`), a reading reached through a destructured `.entries()` or a `for…of` over a tainted collection, and a reading pushed into an indexed collection (`times[k].push(`). `process.cpuUsage()` SHALL NOT count as a reading. `process.hrtime(<arg>)`, `process.uptime()`, `startLagMonitor()` and the listed helper `withEventLoopLag()` SHALL be duration readings.

The guard SHALL NOT report an assertion inside a `describe`, `it` or `test` declared, directly or on an enclosing `describe` at any depth, with exactly `runIf(process.env.<NAME>)`, `runIf(process.env.<NAME> === "1")`, `skipIf(!process.env.<NAME>)` or `skipIf(process.env.<NAME> !== "1")` (`process.env["<NAME>"]` equivalent) when `<NAME>` is in the guard's exported list of declared opt-in measurement gates. That list SHALL hold `KB_MEASURE` only. `PI_BENCH`, `RUN_CI_SCENARIOS`, `CI_SCENARIOS`, `RUN_CONTENTION_SOAK` and an adoption flag SHALL NOT be measurement gates. Any other condition, a reversed polarity included, SHALL NOT be a gate.

#### Scenario: A memory ceiling is reported
- **WHEN** a non-budget test file asserts `expect(process.memoryUsage().rss - rss0).toBeLessThan(limit)`
- **THEN** the guard SHALL report the file and line

#### Scenario: A relative budget is reported
- **WHEN** a non-budget test file asserts `expect(nonStatusMs).toBeLessThan(statusMs * 1.25)`, where both values are medians of `performance.now()` differences
- **THEN** the guard SHALL report the file and line

#### Scenario: A split-line assertion is reported
- **WHEN** a non-budget test file asserts `expect(` on one line, `elapsed,` on the next, and `).toBeLessThan(1000)` on a third, where `elapsed` is a `performance.now()` difference
- **THEN** the guard SHALL report the assertion

#### Scenario: A duration returned by a same-file function is reported
- **WHEN** a non-budget test file defines `async function run()` that times a loop with `performance.now()` and returns the samples, and a case asserts `expect(Math.max(...(await run()).times)).toBeLessThan(50)`
- **THEN** the guard SHALL report the file and line

#### Scenario: A file-level fake clock hides arithmetic on it
- **WHEN** a file's top-level `beforeEach` calls `vi.useFakeTimers()` with no argument and a case asserts an upper bound on a `performance.now()` difference
- **THEN** the guard SHALL NOT report that assertion

#### Scenario: Fake timers without a fake Date do not hide a real-clock bound
- **WHEN** a file calls `vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })` in one case, and another case asserts `expect(Date.now() - t0).toBeLessThan(2000)` on the real clock
- **THEN** the guard SHALL report the second case's line

#### Scenario: An ordering check is not reported
- **WHEN** a test asserts `expect(record.createdAt).toBeLessThanOrEqual(Date.now())`
- **THEN** the guard SHALL NOT report it

#### Scenario: A timestamp stored in an object literal is not a reading
- **WHEN** a test builds `{ timestamp: Date.now(), id: "a" }` and asserts `expect(Object.keys(record)).toHaveLength(2)` or `expect(list.length).toBeLessThan(5)` on it
- **THEN** the guard SHALL NOT report the assertion

#### Scenario: A function is a reading source only through its return value
- **WHEN** a same-file helper calls `Date.now()` to stamp a log line and returns an unrelated value, and a case asserts an upper bound on that value
- **THEN** the guard SHALL NOT report the assertion
- **AND** a helper whose `return` expression holds `performance.now() - t0` SHALL still taint its callers

#### Scenario: A comparison with neither side derived is an ordering check
- **WHEN** a test asserts `expect(Date.now()).toBeLessThanOrEqual(record.expiresAt)`, or `expect(a).toBeLessThan(b)` where `a` and `b` are bare identifiers holding instants
- **THEN** the guard SHALL NOT report the assertion

#### Scenario: An instant-only count side is an ordering check
- **WHEN** a test asserts `expect(w.probe.mock.calls.length).toBeLessThanOrEqual(2)` where `w` is tainted only by `w.starts.set(P, NOW)` and `NOW = Date.now()`
- **THEN** the guard SHALL NOT report the assertion

#### Scenario: A duration reading is derived
- **WHEN** a test asserts `expect(elapsedMs).toBeLessThan(LIMIT)` after `const { elapsedMs } = await withEventLoopLag(fn)`, or `expect(process.hrtime(t)[0]).toBeLessThan(1)`
- **THEN** the guard SHALL report the assertion

#### Scenario: A duration in an object literal still taints
- **WHEN** a same-file function returns `{ p99Ms: h.percentile(99) / 1e6 }`, or `{ times }` with `times` holding `performance.now() - t0` samples, and a case asserts an upper bound on the returned member
- **THEN** the guard SHALL report the assertion

#### Scenario: An elapsed value is not an ordering check
- **WHEN** a test asserts `expect(elapsed).toBeLessThan(100)` where `const elapsed = performance.now() - t0`
- **THEN** the guard SHALL report the assertion

#### Scenario: A deadline form is not an ordering check
- **WHEN** a test asserts `expect(Date.now()).toBeLessThan(t0 + 1000)`, or `expect(end).toBeLessThan(start + 50)` where `end` and `start` hold `performance.now()` instants
- **THEN** the guard SHALL report the assertion, because one side is derived by arithmetic over a reading

#### Scenario: An absolute difference of two instants is not a budget
- **WHEN** a test asserts `expect(Math.abs(t1 - t2)).toBeLessThan(5)` where `t1` and `t2` are `Date.now()` readings
- **THEN** the guard SHALL NOT report the assertion

#### Scenario: An absolute difference of two durations is still reported
- **WHEN** a test asserts `expect(Math.abs(d1 - d2)).toBeLessThan(5)` where `d1 = performance.now() - t0` and `d2 = performance.now() - t1`
- **THEN** the guard SHALL report the assertion

#### Scenario: A lower bound on a clock value is not an upper bound on the limit
- **WHEN** a test asserts `expect(entry.expiresAt).toBeGreaterThan(Date.now() + 1000)`, where `entry.expiresAt` is a property result
- **THEN** the guard SHALL NOT report the assertion
- **AND** `expect(LIMIT_MS).toBeGreaterThan(performance.now() - t0)`, where `LIMIT_MS` is a `const` bound to a numeric literal, SHALL be reported as an upper bound on the measured difference
- **AND** `expect(L).toBeGreaterThan(performance.now() - t0)` with `const L = 10_000 + 20_000` SHALL be reported

#### Scenario: An event-loop-delay histogram is reported
- **WHEN** a non-budget test asserts `expect(histogram.max / 1e6).toBeLessThan(200)` on a `monitorEventLoopDelay()` histogram, or `expect(histogram.percentile(99)).toBeLessThan(limit)`
- **THEN** the guard SHALL report the file and line

#### Scenario: A destructured entry of a tainted collection is reported
- **WHEN** a non-budget test pushes `performance.now() - t0` into a `Map`, reads it back with `for (const [key, ms] of times.entries())` and asserts `expect(ms).toBeLessThan(100)`, or pushes into `times[k]` and asserts on `times[k]`
- **THEN** the guard SHALL report the assertion

#### Scenario: A CPU-time sample is not a reading
- **WHEN** a test asserts an upper bound on a value computed from `process.cpuUsage()`
- **THEN** the guard SHALL NOT report it

#### Scenario: A case under a declared measurement gate is not reported
- **WHEN** a test file declares `describe.skipIf(!process.env.KB_MEASURE)` and asserts an upper bound on an event-loop-delay reading (`withEventLoopLag(…).maxDelayMs`) inside it
- **THEN** the guard SHALL NOT report the assertion

#### Scenario: Another environment gate is not a measurement gate
- **WHEN** a non-budget test asserts an upper bound on a `performance.now()` difference inside `describe.skipIf(!process.env.PI_BENCH)`, or inside `it.runIf(process.env.RUN_CONTENTION_SOAK)`, or inside the reversed `describe.skipIf(process.env.KB_MEASURE)`
- **THEN** the guard SHALL report the assertion

#### Scenario: A measurement taken in another module is out of reach
- **WHEN** the clock or memory reading happens only inside an imported helper module that is not on the guard's helper list, inside a spawned child process, or the comparison happens inside a predicate function such as `withinBudget`
- **THEN** the guard is not required to report the assertion

### Requirement: The guard's liveness allow-list holds real-process liveness deadlines with a written reason
The guard SHALL hold a liveness allow-list for real-process liveness deadlines. Each entry SHALL name a file, the title of the enclosing test case, the normalized first line of one assertion in that case, and a written reason. The case title SHALL be the raw source text of the innermost `it`/`test` title (string or template literal, escapes and `${…}` verbatim), whitespace runs collapsed to one space and trimmed; a non-literal title, or an assertion outside any case, SHALL use the empty title. Review SHALL admit an entry only when its reason names the spawned process or binary, or its spawn site, and the process event or the production, spec or case timeout the bound is built from, plus the slack and the outer deadline it stays below. The four entries carried from `stabilize-blocking-test-lanes` SHALL be kept with their reasons as rewritten under the new key, even when no outer deadline lies below the case timeout. An entry SHALL exempt exactly the assertion whose file, enclosing case title and normalized first line all match. The guard SHALL report an entry with an empty reason, no match, or more than one match. The guard SHALL NOT check what kind of file holds the assertion, and SHALL NOT check the content of the reason beyond its being non-empty; admission under the rule of "Every budget assertion has one disposition" is owned by review.

#### Scenario: An allow-listed liveness deadline is not reported
- **WHEN** `packages/server/src/rpc-keeper/__tests__/keeper.test.ts` asserts `expect(maxLatencyMs).toBeLessThan(1050)` inside its P1 case, and the allow-list holds that file, that case title, that text and a reason naming the keeper process and the case's own per-line write budget
- **THEN** the guard SHALL NOT report that occurrence
- **AND** its `--list` output SHALL show it as allow-listed with the entry's file, case title and text

#### Scenario: A trailing comment does not break a match
- **WHEN** `packages/server/src/__tests__/cli-foreground-real.test.ts` holds `expect(Date.now() - t0).toBeLessThan(10_000 + 20_000); // classify budget + boot slack` and the allow-list entry's text is `expect(Date.now() - t0).toBeLessThan(10_000 + 20_000)`
- **THEN** the entry SHALL match that one assertion

#### Scenario: Two identical lines in different cases are told apart by the case title
- **WHEN** `packages/flows-plugin/src/bridge/__tests__/flow-tool-registry.test.ts` holds `expect(Date.now() - t0).toBeLessThan(2_500)` in the case `E13: output over the cap is cut off and the child killed within 2 s` and again in the case `X1: timeout kills the child and its grandchild within 2 s`, and the allow-list holds one entry per case title
- **THEN** each entry SHALL match exactly one assertion
- **AND** the guard SHALL NOT report either entry as ambiguous

#### Scenario: Admission needs no file-level check
- **WHEN** an allow-list entry names a file outside `packages/server/vitest.real-process-files.ts`, such as a `flows-plugin` or `mockup-loop` test, and holds a non-empty reason
- **THEN** the guard SHALL accept the entry

#### Scenario: An entry without a reason is reported
- **WHEN** an allow-list entry has an empty reason
- **THEN** the guard SHALL report the entry

#### Scenario: A stale allow-list entry is reported
- **WHEN** an allow-list entry matches no assertion in its file and case
- **THEN** the guard SHALL report the entry

#### Scenario: An ambiguous allow-list entry is reported
- **WHEN** an allow-list entry's text begins two assertions in its case
- **THEN** the guard SHALL report the entry
- **AND** it SHALL NOT exempt either assertion

### Requirement: The budget guard blocks PR CI and the ship gate
The guard SHALL run with no flag in the `ci` job of PR CI and in step 4.4 of the ship-it skill (an entry of `gates.enforcers` in `.pi/openspec-pipeline.json`), over the whole tree. It SHALL exit non-zero on any finding and on its own internal error, and SHALL write each finding and internal error as an error annotation. An unknown option and a failed job-summary write are internal errors. No baseline or ignore file SHALL exist. It SHALL NOT analyse `*.budget.test.*` files.

#### Scenario: A new elapsed-time ceiling fails the job
- **WHEN** a pull request adds `const t0 = performance.now(); …; expect(performance.now() - t0).toBeLessThan(50)` to `packages/x/src/__tests__/a.test.ts`
- **THEN** the guard step SHALL write an error annotation naming the file and line and list it in the job summary
- **AND** the `ci` job SHALL fail

#### Scenario: The guard's own error fails the job
- **WHEN** the guard cannot read a file or its analyzer throws
- **THEN** the guard step SHALL write an error annotation naming the cause and SHALL exit non-zero

#### Scenario: An unknown option fails the job
- **WHEN** the guard runs with no mode flag and an option it does not know, such as `--wran`
- **THEN** it SHALL write `::error::budget guard error: unknown option --wran` and SHALL exit 1
- **AND** it SHALL NOT run the scan with the option ignored

#### Scenario: A job summary that cannot be written fails the job
- **WHEN** the guard runs over a clean tree with `GITHUB_STEP_SUMMARY` set to a path it cannot write
- **THEN** it SHALL write an `::error::budget guard error:` annotation naming the cause and SHALL exit 1

#### Scenario: The job summary lists the findings
- **WHEN** the guard reports findings and a job summary is available
- **THEN** it SHALL append a findings table to the job summary

#### Scenario: A clean run still writes the summary heading
- **WHEN** the guard runs with no flag over a tree with no finding and `GITHUB_STEP_SUMMARY` names a writable file
- **THEN** it SHALL append the same heading as in `--warn` mode with a count of 0
- **AND** it SHALL exit 0

#### Scenario: `npm test` runs the guard
- **WHEN** `npm test` runs over a tree holding a guard finding
- **THEN** the wrapper test of the `scripts` project SHALL run the guard over the tree and fail

#### Scenario: No step passes the warn flag
- **WHEN** `ci.yml` and `.pi/openspec-pipeline.json` are read
- **THEN** none of them SHALL pass `--warn` to the guard

#### Scenario: The ship gate runs the guard
- **WHEN** an agent runs step 4.4 of the ship-it skill (`cli exec gates.enforcers.<i>`)
- **THEN** `gates.enforcers` SHALL include the guard command without `--warn`
- **AND** a guard finding SHALL block the ship

#### Scenario: The tree is clean and no baseline exists
- **WHEN** the guard runs over the whole repository at the commit that turns it blocking
- **THEN** it SHALL report no finding and exit 0
- **AND** the repository SHALL hold no baseline file listing tolerated findings

#### Scenario: Budget files are not analysed
- **WHEN** a `*.budget.test.ts` file asserts an upper bound on a `performance.now()` difference
- **THEN** the guard SHALL NOT report it

### Requirement: A budget-exempt marker excuses one non-budget occurrence
A test MAY mark a flagged non-budget assertion with `// budget-exempt: <reason>`, trailing on the first line of the flagged statement or alone on the line above it; each form attaches to that one line only. The marker SHALL exempt that occurrence only. The guard SHALL report a marker with an empty reason (which exempts nothing) or no flagged assertion, and SHALL refuse one on a duration (any clock difference not shifted by a constant) or memory reading, directly or through taint.

#### Scenario: A marker excuses a count over a tainted object
- **WHEN** a test runs `const at = Date.now() + 1_000; reg.set(id, at);` and asserts `expect(reg.size).toBeLessThanOrEqual(2)` with `// budget-exempt: entry count — the map holds a shifted instant`
- **THEN** the guard SHALL NOT report the assertion
- **AND** the same assertion without the marker SHALL be reported

#### Scenario: A marker excuses a delay from an injected clock
- **WHEN** a recorder `clock = fakeClock(Date.now() - 1_000)` (an instant shifted by a constant, not a duration) is injected and a test asserts `expect(clock.sleeps[0]).toBeLessThan(cap)` with a marker carrying a non-empty reason
- **THEN** the guard SHALL NOT report the assertion

#### Scenario: A marker on a duration is refused
- **WHEN** an assertion `expect(elapsed).toBeLessThan(limit)` has a measured side `elapsed` holding `Date.now() - t0`, and carries a `budget-exempt` marker with a reason
- **THEN** the guard SHALL report the assertion as a finding
- **AND** it SHALL report that the marker is refused

#### Scenario: A marker on a direct memory reading is refused
- **WHEN** an assertion `expect(process.memoryUsage().rss).toBeLessThan(limit)` carries a `budget-exempt` marker with a reason
- **THEN** the guard SHALL report the assertion as a finding

#### Scenario: A marker with an empty reason is a finding
- **WHEN** a test carries `// budget-exempt:` with nothing after the colon, trailing or above a flagged statement
- **THEN** the guard SHALL report the marker
- **AND** it SHALL report the flagged statement too, because an empty-reason marker exempts nothing

#### Scenario: A marker away from its statement attaches to nothing
- **WHEN** a `// budget-exempt: reason` comment sits on a continuation line of the flagged statement, two lines above its first line, or trails a code line above the statement
- **THEN** the guard SHALL report the marker as attaching to nothing
- **AND** it SHALL report the flagged assertion

#### Scenario: A marker that flags nothing is a finding
- **WHEN** a `// budget-exempt: stale` marker sits above an assertion the guard does not flag
- **THEN** the guard SHALL report the marker

#### Scenario: A marker on an allow-listed assertion is reported
- **WHEN** a marker sits on an assertion that the liveness allow-list exempts, or on an assertion under a declared measurement gate
- **THEN** the guard SHALL apply the allow-list first, so the marker's attached assertion is not flagged
- **AND** the guard SHALL report the marker

#### Scenario: A duration is a difference of two clock values
- **WHEN** an assertion's measured side holds `Date.now() + 5` or `Date.now() - DAY` (`const DAY = 86_400_000`) and carries a marker with a reason
- **THEN** the guard SHALL NOT treat it as a duration: a clock value minus a constant (a numeric literal, a `const` bound to one, or a value import), or plus an operand with no reading, SHALL NOT be a duration
- **AND** `Date.now() - t0` with `t0 = Date.now()`, or `h.max` of an event-loop-delay histogram, SHALL make the marker refused
- **AND** `Date.now() - x` where `x` is not such a constant (a `let`, a parameter, a member chain, a call) SHALL make the marker refused
- **AND** a duration reading (`process.uptime()`, `process.hrtime(<arg>)`, `startLagMonitor()`, `withEventLoopLag()`, or an event-loop-delay histogram's `.max`/`.mean`/`.percentile(`), and any memory-class reading or taint, SHALL make the marker refused

#### Scenario: A marker inside a string literal is ignored
- **WHEN** a test file holds the string `'x // budget-exempt: y'` above a flagged assertion
- **THEN** the guard SHALL NOT count the string as a marker
- **AND** it SHALL report the flagged assertion

#### Scenario: A marker does not waive a second occurrence
- **WHEN** a case holds two flagged assertions and a marker on only the first
- **THEN** the guard SHALL report the second

### Requirement: Every budget assertion has one disposition
Every upper-bound wall-clock or process-memory assertion found outside a budget file, by the guard or by a hand pass over cases the guard cannot see, SHALL end in exactly one of NOT-A-BUDGET (guard-fixed, marked or edited), EXEMPT (a gated case only), ALLOW-LIST, MOVE or REWRITE, chosen by the first matching rule R0–R8. The four entries carried from `stabilize-blocking-test-lanes` SHALL stay ALLOW-LIST. MOVE keeps no duration bound in a blocking lane.

#### Scenario: R0 — not a budget
- **WHEN** a flagged assertion is a deterministic byte size or count, a lower bound, a clock faked for the case, an injected clock, a value not derived from a real reading (for example a model threshold), an ordering check (including an overlap check asserted from start and end instants), a poll ceiling whose case title or comment states no time as a promise, or a case under a declared opt-in measurement gate
- **THEN** the disposition SHALL be NOT-A-BUDGET, or EXEMPT for the gated case
- **AND** a flagged one SHALL be cleared by a general guard rule, a `budget-exempt` marker, or a test edit that removes the reading from the bound

#### Scenario: R1 — a real-process liveness deadline is allow-listed
- **WHEN** the assertion is the liveness deadline of a real OS process (a `child_process` child, a real server binary or a real browser), its bound is a production, spec or case timeout plus a slack the reason states, below the outer deadline it tells apart, and it is the only thing in the case that tells the own deadline from an outer one
- **THEN** the disposition SHALL be ALLOW-LIST

#### Scenario: R2 and R3 — a memory amount and a relative bound move
- **WHEN** the bound is a process-memory amount, or one measurement compared with another
- **THEN** the disposition SHALL be MOVE

#### Scenario: R4 — a performance measurement moves, with a functional split
- **WHEN** a case is named as a performance measurement (a P-id, perf, bench, latency, throughput, overhead, p95, p99, a percentile, or a "budget" in a time or memory unit)
- **THEN** the disposition SHALL be MOVE
- **AND** a blocking copy without the bound SHALL stay when the case also asserts a functional outcome that no blocking case asserts

#### Scenario: R5 — a timeout path with an asserted outcome is rewritten
- **WHEN** the assertion bounds a timeout, abort, kill or hang path and the case asserts the outcome
- **THEN** the disposition SHALL be REWRITE

#### Scenario: R6 and R7 — complexity words and a lone bound move
- **WHEN** the assertion bounds complexity or speed by its own words (linear, quadratic, fast, slow, "ms per", or "within N ms" as the point of the case), or is the only assertion of its case
- **THEN** the disposition SHALL be MOVE

#### Scenario: R8 — the remainder
- **WHEN** no earlier rule matches
- **THEN** the disposition SHALL be REWRITE if a fake clock or an overlap check can replace the bound
- **AND** otherwise MOVE

#### Scenario: A performance measurement of a spawned process moves
- **WHEN** a case spawns a real child and asserts a per-operation latency of it, such as `P2: per-request spawn latency`, with other assertions that the requests were served
- **THEN** R1 SHALL NOT match, because a per-operation latency is a performance measurement, not a liveness deadline
- **AND** R4 SHALL apply
- **AND** the bound SHALL move to a budget file, and a blocking copy SHALL keep the assertion that the requests were served

#### Scenario: A real-process deadline whose outcome tells the timeouts apart is rewritten
- **WHEN** a case waits for a spawned child under its own timeout, asserts `exited`, and also bounds the wait by a 5 s ceiling, in a case not named as performance (no rule R2–R4 matches)
- **THEN** the disposition SHALL be REWRITE, not ALLOW-LIST
- **AND** the ceiling SHALL be removed while `exited` stays asserted

#### Scenario: A kill deadline that nothing else tells apart is allow-listed
- **WHEN** a case runs `sh -c "cat payload; sleep 30"` through the flow tool shell, and `expect(Date.now() - t0).toBeLessThan(2_500)` is the only assertion that distinguishes a kill at the output cap from the 30 s sleep ending
- **THEN** the disposition SHALL be ALLOW-LIST with a reason naming the child, the 2 s kill timeout, the 500 ms slack, and the 30 s sleep it stays below

#### Scenario: A carried seed entry stays allow-listed
- **WHEN** `keeper.test.ts` P1 asserts `expect(maxLatencyMs).toBeLessThan(1050)` and that assertion is one of the four carried entries
- **THEN** its disposition SHALL be ALLOW-LIST

#### Scenario: A worker thread is not a real process
- **WHEN** a case bounds the shutdown of a `worker_threads` Worker with a duration assertion
- **THEN** R1 SHALL NOT match
- **AND** the case SHALL be rewritten or moved by a later rule

#### Scenario: A production-policy budget is rewritten, not moved
- **WHEN** a case asserts that a batch is admitted within the production whole-batch admission budget of 10 seconds, and asserts the admission outcome
- **THEN** R4 SHALL NOT match, because the budget is a production policy and not a performance measurement
- **AND** R5 SHALL apply and the case SHALL be rewritten

#### Scenario: A complexity-only case moves whole
- **WHEN** a case runs a ReDoS input and asserts only that it finishes within 100 ms
- **THEN** the whole case SHALL move to a budget file
- **AND** no blocking copy SHALL remain

#### Scenario: An anti-vacuity partner moves with its performance case
- **WHEN** a performance case is protected from vacuity by sibling cases in the same file that fail if the measured work is skipped, as `display-fit-perf` X1, E1, E2 and X2 do
- **THEN** the partners SHALL move to the budget file with it

#### Scenario: A poll ceiling that states no promise is not a budget
- **WHEN** a hand-rolled `waitFor(pred, 3000)` helper polls a condition and the case title states no time
- **THEN** the ceiling SHALL be classified NOT-A-BUDGET

### Requirement: A REWRITE keeps the case blocking without a duration bound
A REWRITE SHALL remove the duration assertion of a liveness deadline inside a functional case and keep the case in its blocking lane, where it still fails on a hang. The case SHALL await or poll the outcome under the package `testTimeout`, and SHALL NOT replace the bound with a fixed sleep or a shortened per-test timeout.

#### Scenario: A deadline becomes an awaited outcome
- **WHEN** a case asserts `expect(Date.now() - t0).toBeLessThan(1000)` after awaiting a shutdown and `ok: false` is the outcome of a timeout
- **THEN** the rewritten case SHALL await the shutdown under the package `testTimeout` and assert `ok: false` and the reason that tells the own timeout from an outer one
- **AND** it SHALL hold no duration assertion

#### Scenario: Elapsed time under test is faked and overlap is asserted by events
- **WHEN** the behaviour under test is the elapsed time itself, or two operations must overlap
- **THEN** the case SHALL fake the clock, or assert the overlap from start and end events
- **AND** it SHALL NOT assert a real duration

#### Scenario: A rewritten case still fails on a hang
- **WHEN** the code under test never settles
- **THEN** the rewritten case SHALL fail with the package `testTimeout` error

#### Scenario: A real window comes from a larger production option
- **WHEN** a case needs the code under test to wait a real window before it decides
- **THEN** the blocking copy SHALL pass a larger production option such as `staleMs`
- **AND** it SHALL NOT shorten the test's own timeout or insert a fixed sleep

#### Scenario: A spec-stated bound gets a timed copy in the budget lane
- **WHEN** a capability spec states that a plugin WebSocket closes with code 1001 within 1 s, and the test asserts the close code and the 1 s bound
- **THEN** the blocking case SHALL assert the close code without the bound
- **AND** a copy asserting the 1 s bound SHALL be in a budget file

#### Scenario: A MOVE keeps its functional half blocking
- **WHEN** a moved case also asserts a functional outcome that no blocking case asserts
- **THEN** a blocking copy of the case without the bound SHALL stay outside the budget file
- **AND** a blocking copy SHALL NOT shrink the load of the original

### Requirement: A time or memory bound stated in a capability spec is verified by the nightly budget lane
A time or memory bound that a capability spec states as a performance requirement SHALL be verified by a case in a `*.budget.test.*` file of the nightly budget lane, not by a blocking lane, with the threshold unchanged. A production timeout that a spec states as behaviour SHALL stay verified by its outcome in a blocking case. A spec that names the suite, lane or gate enforcing its bound SHALL be amended by the change that moves that case.

#### Scenario: A p95 bound lands in the budget lane
- **WHEN** a capability spec states `p95 < 300 ms` for an endpoint and the enforcing assertion sits in a blocking test
- **THEN** the case SHALL be in a `*.budget.test.*` file with the threshold `300` unchanged
- **AND** a blocking copy without the bound SHALL remain if the case asserts a functional outcome no blocking case asserts

#### Scenario: A spec-stated behavioural timeout stays blocking by its outcome
- **WHEN** a capability spec states that a worktree batch is admitted within a 10 s production policy budget
- **THEN** the blocking case SHALL assert the admission outcome without a duration bound
- **AND** the spec SHALL NOT be amended

#### Scenario: An opt-in measurement gate named by a spec stays true
- **WHEN** `kb-plugin-index-jobs` states that the main-thread delay is asserted by an opt-in `KB_MEASURE=1` measurement test, not by the default test suite
- **THEN** the `KB_MEASURE` cases SHALL stay outside a budget file under the declared gate
- **AND** the spec text SHALL stay unchanged

#### Scenario: A mismatch between a spec number and a test number is not re-tuned
- **WHEN** a capability spec states 20 s and a test asserts 31.5 s for the same operation
- **THEN** the case SHALL move with its existing threshold
- **AND** the mismatch SHALL be recorded as a follow-up, not corrected in the move

### Requirement: The default local lane runs no slow-tier file
`test:parallel` SHALL pass every entry of `scripts/test-selection/slow-tier.json` to vitest as a command-line `--exclude`, relative to the entry's owning project directory, unless `RUN_SLOW_TESTS === "1"`. The argument list SHALL come from `scripts/slow-tier-args.mjs`, which SHALL validate the manifest before reading the switch and SHALL exit non-zero on a missing or invalid manifest; `test:parallel` SHALL then fail without running vitest. Vitest configs SHALL NOT exclude slow-tier files.

#### Scenario: Coverage and watch keep the tier
- **WHEN** a developer runs `npm run test:coverage` or `npm run test:watch` with `RUN_SLOW_TESTS` unset
- **THEN** slow-tier files SHALL be collected, because neither script goes through `test:parallel`

#### Scenario: Local npm test skips the mutation harness
- **WHEN** a developer runs `npm test` with `RUN_SLOW_TESTS` unset and `slow-tier.json` lists `scripts/__tests__/async-semantics-mutation.test.mjs`
- **THEN** that file SHALL NOT execute

#### Scenario: Only "1" switches
- **WHEN** `scripts/slow-tier-args.mjs` runs with `RUN_SLOW_TESTS` set to `"true"`, `"0"` or `" 1"`
- **THEN** it SHALL print one `--exclude` per manifest entry

#### Scenario: A broken manifest fails closed
- **WHEN** `slow-tier.json` is absent, not an array of strings, names a path that does not exist, or names a path holding whitespace or a glob character, whatever the value of `RUN_SLOW_TESTS`
- **THEN** `pnpm run test:parallel` SHALL exit non-zero before vitest starts

#### Scenario: An empty manifest does not run the whole suite
- **WHEN** `slow-tier.json` is `[]` and a developer runs `pnpm run test:slow`
- **THEN** it SHALL exit non-zero without starting vitest

#### Scenario: The selector still sees slow-tier files
- **WHEN** the selector builds its test index from the root vitest config
- **THEN** every slow-tier file SHALL be in the index

### Requirement: Only CI shards, the release gate and `test:slow` set `RUN_SLOW_TESTS`
The `ci.yml` and `nightly-tests.yml` unit-shard vitest steps (both the enumerated and the `--shard` fallback branch), the test step of the `publish.yml` `ci-checks` job, the `test:slow` script and the enumeration children of `scripts/check-slow-tier-lane.mjs` SHALL set `RUN_SLOW_TESTS=1`. No other script, config or workflow step SHALL set it; `npm test`, `test:real-process`, `test:ci-scenarios` and `test:budget` SHALL NOT.

#### Scenario: An edited slow-tier file runs on its PR
- **WHEN** a pull request edits a slow-tier file and the selector assigns it to a unit shard
- **THEN** the shard SHALL execute it and `verify-executed` SHALL find it in the report

#### Scenario: The unenumerated fallback fails open
- **WHEN** PR selection is not enumerated and a shard runs `test:parallel --shard=N/4`
- **THEN** that shard SHALL collect slow-tier files like any other file

#### Scenario: The release gate runs every slow-tier file
- **WHEN** the `publish.yml` `ci-checks` job runs `pnpm test`, including its failed-test retry
- **THEN** every slow-tier file SHALL be collected

### Requirement: A blocking check proves the slow-tier exclusion
`scripts/check-slow-tier-lane.mjs` SHALL run without flags in the `ci` job of `ci.yml`. It SHALL exit 1, naming each path, when the set of files `vitest list --filesOnly` collects without the `slow-tier-args.mjs` arguments minus the set it collects with them differs from the manifest. It SHALL accept `--root <dir>` to check a fixture workspace.

#### Scenario: Path collision across projects
- **WHEN** the manifest lists `packages/a/src/__tests__/x.test.ts` and `packages/b/src/__tests__/x.test.ts` also exists outside the manifest
- **THEN** the check SHALL exit 1 naming `packages/b/src/__tests__/x.test.ts`

#### Scenario: Entry collected nowhere
- **WHEN** the manifest lists a tracked test file that no project collects
- **THEN** the check SHALL exit 1 naming the entry

#### Scenario: Clean tree passes
- **WHEN** the check runs on the repository
- **THEN** it SHALL exit 0

### Requirement: Slow-tier manifest entries satisfy the entry constraints
`scripts/check-slow-tier-lane.mjs` SHALL exit 1, naming the entry, when a `slow-tier.json` entry is not a tracked test file, is a `*.budget.test.*` file, is listed in `packages/server/vitest.real-process-files.ts`, or its source reads `RUN_CI_SCENARIOS`.

#### Scenario: A budget entry is refused
- **WHEN** the manifest lists a `*.budget.test.*` file
- **THEN** the check SHALL exit 1 naming the entry

#### Scenario: A gated entry is refused
- **WHEN** a manifest entry's source reads `process.env.RUN_CI_SCENARIOS`
- **THEN** the check SHALL exit 1 naming the entry

### Requirement: A pull request unit shard reruns failed files once, within limits
On a pull request, a `ci.yml` unit shard with failed test files SHALL rerun those whole files once, unless a rerun limit applies. It SHALL succeed only if every requested file passed, every test that ran at first passed, and no error was raised outside a test. A push to `develop` SHALL NOT cause a rerun.

#### Scenario: File fails twice
- **WHEN** a rerun file fails again
- **THEN** the shard SHALL fail

#### Scenario: Test disappears on the rerun
- **WHEN** a test that ran at first is skipped or missing in the rerun, and the rerun exits with code 0
- **THEN** the shard SHALL fail

#### Scenario: Push to develop
- **WHEN** a unit shard fails on a push to `develop`
- **THEN** no file SHALL be rerun

### Requirement: Limits of the pull request rerun
A shard SHALL rerun nothing and stay red when any of these applies:
- more than 3 files failed in the shard;
- a failed file was changed by the pull request, or the changed files are unknown;
- a failed file is on the environment-gated list;
- an error was raised outside a test, or the number of such errors is unknown;
- no failed file can be read from the report.

`ci-result` SHALL fail when more than 3 files were excused across all shards.

#### Scenario: Failed file was changed by the pull request
- **WHEN** one of the failed files was added or changed in the pull request
- **THEN** no file SHALL be rerun and the shard SHALL fail with that reason

#### Scenario: Base of the pull request cannot be resolved
- **WHEN** the selection lists tests but has no resolved base
- **THEN** no file SHALL be rerun and the shard SHALL fail

#### Scenario: Pytest wrapper fails
- **WHEN** a file on the environment-gated list fails
- **THEN** no file SHALL be rerun and the shard SHALL fail

#### Scenario: Limit per shard
- **WHEN** 3 files fail in a shard
- **THEN** they SHALL be rerun
- **AND** when 4 files fail, none SHALL be rerun

#### Scenario: Limit across shards
- **WHEN** two shards each excuse 2 files
- **THEN** both shards SHALL succeed and `ci-result` SHALL fail, naming all 4 files

#### Scenario: Error outside a test
- **WHEN** the run reports an unhandled error outside any test
- **THEN** no file SHALL be rerun and the shard SHALL fail

### Requirement: An excused failure stays visible
Every file excused by a rerun SHALL be shown as a warning and in the job summary, and stored for 90 days with its first failure message and load record. The first test report SHALL be kept unchanged. On a pull request, every unit shard that ran tests SHALL store a record, also when it excused nothing, and `ci-result` SHALL fail when one is missing, unreadable or incomplete. Records of earlier workflow attempts SHALL be kept. Missing load data SHALL NOT make a record unreadable.

#### Scenario: Flaky file passes on rerun
- **WHEN** one unchanged test file fails and passes on the rerun
- **THEN** the shard SHALL succeed with a warning that names the file
- **AND** the stored record SHALL contain the first failure message

#### Scenario: Record is unreadable
- **WHEN** the record of a shard that ran tests is missing, incomplete or cannot be read
- **THEN** `ci-result` SHALL fail and name the shard

#### Scenario: Workflow is re-run
- **WHEN** a shard excused a file in attempt 1 and runs clean in attempt 2
- **THEN** the record of attempt 1 SHALL still be available
- **AND** `ci-result` SHALL count the record of attempt 2 for that shard

#### Scenario: Record of a re-run is lost
- **GIVEN** a shard stored a complete record in attempt 1
- **WHEN** it runs again in attempt 2 and its final record is lost
- **THEN** `ci-result` SHALL fail and SHALL NOT use the record of attempt 1

#### Scenario: No load data
- **WHEN** a shard could not record machine load
- **THEN** its record SHALL say so and `ci-result` SHALL NOT fail because of it
