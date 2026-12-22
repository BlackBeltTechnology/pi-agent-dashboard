# Tasks

## 1. deck3d check on software GL

- [x] 1.1 `runCheck` parks the viewer rAF loop once the deck is ready (`parkFrameLoop`). Verify: Linux container A/B, one 1080p viewport ~75 s → ~35 s; `check --out` reports for `strategy-lab` and `business-2031` byte-identical before/after; `vitest run packages/deck3d/src/check` 40/40.

## 2. deck3d build budget becomes an opt-in GPU measurement

- [x] 2.1 `MEASUREMENT_GATES` gains `DECK3D_GPU_MEASURE` (`scripts/check-budget-assertions.mjs`). Verify: `budget-assertions.test.mjs` A-14 (red first, then green).
- [x] 2.2 Move `p1-build-budget.budget.test.ts` → `p1-build-budget.gpu.test.ts` under `describe.runIf(process.env.DECK3D_GPU_MEASURE === "1")`, `MS_PER_SLIDE` unchanged; update pins (A-23, real-process guard L-27) and index rows. Verify: ungated run = 2 skipped; `DECK3D_GPU_MEASURE=1` on a GPU Mac = 2 passed; `node scripts/check-budget-assertions.mjs` and `node scripts/check-budget-lane.mjs` exit 0.

## 3. context_search warm latency on the nightly runner

- [x] 3.1 `search.perf.budget.test.ts` bound 250 → 400 ms with the runner evidence in its header. Verify: next nightly `budget` job P3 green.

## 4. Docs

- [x] 4.1 `docs/ci.md` + `docs/ci.agent.md` name both measurement gates (DocScribe).

## 5. Verification

- [x] 5.1 `openspec validate calibrate-nightly-budgets-to-runner --strict` passes; the nightly `workflow_dispatch` on the branch shows the `budget` job green.

## 6. Ship-time CodeQL triage

- [x] 6.1 Prune 17 stale entries and accept the 18 alerts already on `develop` in `codeql-baseline.json` (user decision per alert group). Verify: `node scripts/codeql-local.mjs --check-baseline-diff origin/develop` exits 0; `codeql-baseline-gates.test.ts` passes.
