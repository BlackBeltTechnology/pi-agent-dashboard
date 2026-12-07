# Proposal: migrate-budget-assertions

## Planning status

Planned (plan-proposal 2026-11-24): inventory rebuilt from the guard's `--list` output at `b23e74256` plus a hand pass (449 rows over 262 files, every row read by hand; `inventory.md`), owner decisions O1–O8, O2a, O3a, O3b in design.md.

## Why

`stabilize-blocking-test-lanes` adds the nightly budget lane, moves only the budget tests already observed failing in CI, and ships `scripts/check-budget-assertions.mjs` in warn-only mode. 412 other (449 rows − 33 NOT-A-BUDGET − 4 EXEMPT; 391 to move or rewrite + 21 allow-listed that stay blocking) upper-bound wall-clock and process-memory assertions still run in blocking lanes (`inventory.md`: 449 rows over 262 files). Each one can turn a PR, `npm test` or the tag gate red on a slow shared runner, and until this change lands a NEW budget assertion can still enter a blocking lane, because the guard only warns.

## What Changes

End state: the guard is blocking in the `ci.yml` `ci` job and in the ship-it step 4.4 check list, and in `npm test` through the `scripts` wrapper test (so also the tag gate); it exits 0 over the whole tree, and there is no baseline or grandfather file. So no upper-bound wall-clock or process-memory assertion remains in a blocking lane except an allow-listed real-process liveness deadline, and every file that mixed functional and budget cases is split. These universal rules belong to this change's spec deltas; the core states only that its lane exists, that budget files run only there, and that its named cases moved.

- **Every existing budget assertion gets exactly one disposition**, chosen by a stated first-match rule so two implementers decide alike:
  - MOVE: the case exists to measure speed or memory. It goes to a `*.budget.test.*` file of the core's lane, threshold unchanged.
  - REWRITE: a liveness deadline inside a functional case. The duration assertion is removed, the case awaits or polls its outcome under its own test timeout, stays blocking, and still fails on a hang.
  - ALLOW-LIST: a real-process liveness deadline (A6), entered in the guard's `LIVENESS_ALLOW` with a written reason under owner decisions O1/O2: no file check; the reason names the spawned process or binary (or spawn site) and the own timeout the bound is built from, plus a stated slack below the outer deadline it tells apart (O2a); worker threads and spawned-process performance measurements do not qualify; the four carried seeds stay (O8).
  - NOT-A-BUDGET: an exit for a flagged row that is not a budget under A1/A5 (byte size, count, fake clock, model threshold). The pre-split rule had no such exit (inventory header).
- **Turn the guard blocking**: drop `--warn` from the `ci.yml` step and add the command to `.pi/skills/ship-it/SKILL.md` step 4.4 and `SKILL.agent.md`.
- **Per-occurrence escape routes** (design D6, D8): the guard ships the `// budget-exempt: <reason>` marker for residue false positives (O3; refused on durations (any clock difference not shifted by a constant, and duration readings) and memory readings, direct or through taint; two occurrences need one (B-srv-49/50, a probe-call count over a collection tainted by shifted instants); an empty reason or a marker flagging nothing is a finding) and exempts cases under the declared opt-in measurement gate `KB_MEASURE` only (O5). `PI_BENCH` is not a gate: its two files drop it and move to `*.budget.test.*`.

### Inputs carried over

- Owner decisions A1 (assertion type decides; deterministic byte/count budgets stay), A5 (upper bounds only), A6 (real-process liveness deadlines stay blocking, on the allow-list with a reason, admission rule stated) and A8 (no baseline at the end).
- The pre-split disposition rule R1–R8: R1 real-process liveness deadline → ALLOW-LIST (narrowed by O2, design D1); R2 memory amount → MOVE; R3 relative bound → MOVE; R4 named as performance (P-id, perf/budget/bench/latency/throughput/overhead/p95/p99, percentile) → MOVE; R5 timeout/abort/kill/hang path whose outcome is asserted → REWRITE; R6 complexity/speed words → MOVE; R7 bound is the only assertion → MOVE; R8 otherwise REWRITE when a fake clock or an overlap check replaces the bound, else MOVE.
- The pre-split REWRITE recipe: (a) delete the bound, await or `vi.waitFor` the outcome under the package `testTimeout`; (b) assert the outcome that tells an own timeout from an outer one; (c) fake the clock when elapsed time is the behaviour; (d) assert overlap with start/end events; (e) never a fixed sleep or a shortened per-test timeout. When a spec states the bound, the functional case stays blocking and a timed copy goes to the budget lane.
- The core's case-level split rule (`stabilize-blocking-test-lanes` design D6): a moved case whose other assertions check a functional outcome that no blocking case asserts keeps a blocking copy without the bound.

### Facts the cycle-3 reviews found (the rebuild must handle them)

- At the pre-split review (historical; superseded by the rebuilt inventory: MOVE 155 + MOVE+SPLIT 107): the R1–R8 word lists misfire: a MOVE takes the whole case, and 128 of 195 MOVE cases hold another `expect(`. A case-level split rule is needed (the core states one).
- R1 admitted only files of `packages/server/vitest.real-process-files.ts`. Real-process liveness deadlines elsewhere (`mockup-loop` `mock-site-serve.test.ts:145,181`, blender `real-lifecycle.test.ts:294`) fell through. Decided by O1: no mechanical file check (resolves core T-A12). `mock-site-serve.test.ts:145,181` are now MOVE+SPLIT / REWRITE (design D1).
- Files gated by a second opt-in variable (`PI_BENCH`: `route-admission.bench.test.ts`, `provider-auth-fallback.bench.test.ts`; `client-isolate-gate.test.mjs` under `!adopted || !CI_SCENARIOS`) collide with the budget job's strict no-skip rule if moved as they are.
- `openspec/specs/untrusted-content-guard/spec.md:181` ("within 25 ms per 100 KB on the CI reference runner") and `openspec/specs/flows-plugin/spec.md:470` ("within 2 s of the timeout") state bounds: `untrusted-content-guard/spec.md:181` is enforced by a MOVE row and covered by the O6 general requirement; `flows-plugin/spec.md:470` is enforced by ALLOW-LIST rows B-flows-02..04; neither needs a delta (design D13).
- Guard blind spots that need a hand pass over perf-named files: measurements in a spawned child (`kb/proximity-perf.test.ts`), unlisted helpers, predicate functions (`withinBudget`; the core moved `dependency-declarations` P1/P2 although its guard never flagged them). So the guard's `--list` output is a starting input, not a complete inventory. The core's guard closes split-line assertions, `Map.set` flows and `startLagMonitor`.
- The full list of wrong and missing rows is at the top of `inventory.md`. They came from two adversarial reviews run during planning; the rows listed there are the record.

## Capabilities

### New Capabilities

None expected.

### Modified Capabilities

- `parallel-test-execution` (design D13):
  - ADDED "The budget guard blocks PR CI and the ship gate" (no baseline); "A budget-exempt marker excuses one non-budget occurrence"; "Every budget assertion has one disposition"; "A REWRITE keeps the case blocking without a duration bound"; "A time or memory bound stated in a capability spec is verified by the nightly budget lane" (O6).
  - MODIFIED "Timeouts and async waits tolerate fork contention" (a performance budget moves instead of scaling in place, reversing `2026-09-12-contention-harden-real-process-tests`); "Real-process tests run in a dedicated low-concurrency phase" (a spawning server budget file may stay in the main project with `// real-process-exempt:`); "Budget test files run only in the nightly budget lane"; "A blocking lane check refuses a budget file outside the budget lane"; "A budget-assertion guard reports budget assertions in blocking lanes" (false-positive fixes, blind-spot extensions, marker, measurement gate); "The guard's liveness allow-list …" (O4 key, O1/O2a reason rule).
  - REMOVED "The budget guard runs warn-only in PR CI" (replaced by the ADDED blocking requirement).
- `ship-it-orchestrator` — MODIFIED "Steps 4.4 and 4.5 sit between the harness gate and the inline ship-change drive" (step 4.4 runs the budget guard; design D13).

No other capability gets a delta (spec-stated bounds are covered by the O6 general requirement): bounds stated in other specs (`untrusted-content-guard`, `flows-plugin` and the rest) are covered by the general O6 requirement, because none of those specs names a suite, lane or gate this change moves (design D13).

## Impact

- **Lane plumbing:** a MOVE into a package whose vitest config does not spread `BUDGET_TEST_EXCLUDE` must add it there; the core's blocking lane check (`scripts/check-budget-lane.mjs`) fails until it does.
- **Code:** the test files of every rebuilt inventory row (262 test files across 36 package sections, 164 new budget files), a new root module `vitest.budget-exclude.ts` (re-exported by `vitest.workers.ts`), `scripts/check-budget-assertions.mjs` (G1–G5 fixes, P5 readings, marker, gate, O4 key, error annotations and job summary in strict mode), `.github/workflows/ci.yml` (drop `--warn`), `.pi/skills/ship-it/SKILL.md`, `SKILL.agent.md`, `packages/electron/vitest.budget.config.ts` + the root `vitest.config.ts` project entry, `packages/client/vitest.node.config.ts` / `vitest.node-tests.ts` (client budget files stay in the `node` project), `test-collection-completeness.test.ts` (`EXCLUDED.electron`), the E11/E58 contract tests, `nightly-tests.yml` + `docs/ci.md` (D11).
- **Nightly:** the `budget` job's runtime grows with every MOVE; its `timeout-minutes` and the watchdog timing inequality of the core must be re-checked.
- **Related active change:** `purge-low-signal-tests` also MODIFIES `parallel-test-execution` "Real-process tests run in a dedicated low-concurrency phase" (`npm test` skips slow-tier files). Whichever change archives second rebases its MODIFIED block onto the main text the first produced. No file overlap.
- **Related changes (archived):** `harden-agent-tool-guards` (archived 2026-11-22) landed its tail-latency tests T.93, T.95, T.96 as blocking tests; they are inventory rows B-ext-20, B-ext-04, B-srv-09 here. `add-skill-atlas-forest-aura` (archived 2026-11-17) edited `graph-layout.test.ts`, which the core already split. No active change conflicts.

## Non-Goals

- No change to the lane mechanism, the selector, the nightly rerun or CodeQL: the core owns them.
- No re-tuning of thresholds. No trend store.
- No re-move of the cases the core already moved (the `*.budget.test.*` files at `b23e74256`).
- No dataflow analysis across modules in the guard.

## Discipline Skills

- `doubt-driven-review`: every REWRITE deletes an asserted duration, and turning the guard blocking with no baseline is a policy step; review the rebuilt inventory before any group applies it.
- `systematic-debugging`: not expected. `security-hardening`, `observability-instrumentation`, `performance-optimization`: not expected; the change moves tests and adds no endpoint, job or secret.
