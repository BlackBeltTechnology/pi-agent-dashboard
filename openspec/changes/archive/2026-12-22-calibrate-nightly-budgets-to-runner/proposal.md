# Proposal

## Why

The nightly `budget` job (`nightly-tests.yml`, `ubuntu-latest`) has failed every night since 9 Dec on two spec-stated bounds that were calibrated on a GPU-equipped dev Mac, not on the runner that enforces them:

- `deck3d-render` build budget: the runner has no GPU, so chromium renders WebGL in software (SwiftShader): ~13 s boot per viewport and ~1 s per 1080p frame. The 7-slide fixture's in-build `check` hit the 120 s viewport timeout (build exit 0, no `check: clean`). Even with the check fix below the build takes 85 s against a 20 s bound. A GPU-free runner cannot measure a GPU budget, and a GPU runner is too expensive for one nightly assertion.
- `context-retrieval-tools` warm latency: the nightly p95 over 9 runs was 200–343 ms (median 274) against a bound of `< 250 ms`, set where the bare engine measures ~150 ms on a dev machine. It passed 2 of 9 nights, so it reports runner variance, not regressions.

## What Changes

- `deck3d check` parks the viewer's free-running `requestAnimationFrame` loop once the deck is ready. Every measured pose is already drawn explicitly; on software GL the idle loop made every `page.evaluate` wait behind a full frame. This halves a viewport on Linux (~75 s → ~35 s, container A/B) with byte-identical reports.
- The deck3d build budget becomes a GPU-host bound. It is asserted by an opt-in `DECK3D_GPU_MEASURE=1` measurement test (outside the nightly budget lane, like `KB_MEASURE`), and the nightly runner no longer runs it.
- The `context_search` warm-latency bound is recalibrated to the nightly runner: p95 `< 400 ms`, which leaves ~17 % headroom over the observed maximum of 343 ms.

## Capabilities

### New Capabilities

### Modified Capabilities
- `deck3d-render`: Build budget — stated for a GPU host and asserted by the opt-in `DECK3D_GPU_MEASURE=1` gate instead of "the CI runner".
- `context-retrieval-tools`: the warm latency scenario's p95 bound is 400 ms on the nightly runner.

## Impact

- `packages/deck3d/src/check/index.ts` (`parkFrameLoop`).
- `packages/deck3d/src/render/__tests__/p1-build-budget.budget.test.ts` → `p1-build-budget.gpu.test.ts`, gated on `DECK3D_GPU_MEASURE`.
- `scripts/check-budget-assertions.mjs` (`MEASUREMENT_GATES` gains `DECK3D_GPU_MEASURE`) and its test.
- `packages/context-manager/src/__tests__/search.perf.budget.test.ts` (250 → 400).
- Nightly `budget` job: two fewer deck3d files and ~4 min shorter. No production behaviour changes, except that `check` is faster on GPU-less hosts.
- `deck3d-render` spec: the written bounds now match what the existing tests enforce (4.5 s per slide, 2,883,584 bytes for strategy-lab, 40 business slides instead of 23). No test threshold changes; user decision after PR review.
- `docs/context-manager.md`: the stated warm `context_search` bound follows the spec (400 ms).
- `codeql-baseline.json`: 18 alerts already present on `develop` are triaged at ship time by the user (17 entries accepted with typed reasons, 17 stale entries pruned). No code changes; the local ratchet blocked the ship until they were triaged.
- Rollback: revert the commit. The specs return to their previous text.

## Discipline Skills

- `performance-optimization`: the `check` latency fix on software GL (measured A/B in a Linux container; reports compared byte-for-byte).
- `security-hardening`: each of the 18 CodeQL alerts was traced from source to sink before its reason was recorded.
- `doubt-driven-review`: relaxing two spec-stated bounds is a deliberate policy step. Both decisions were taken by the user with runner measurements in hand (no GPU runner; recalibrate P3).
