# Proposal

## Why

`ci.yml` runs four satellite jobs outside the affected-test pool on every PR and every develop push:

- `music-pytest`, `omni-pytest` and `docker-plugin-load` have no gate at all.
- `blender-real` starts three runners, macOS and Windows included, just to run its own gate script (`scripts/blender-real-gate.mjs`). On develop pushes that gate always answers `run=true`.

The selector (`select`, change speed-up-ci-affected-tests) already knows which tests a diff can affect. These jobs never reached it for two reasons: they are not vitest files, and `check-result.mjs` fails the aggregate whenever a job outside its three known conditional jobs is skipped.

## What Changes

- Python quick-tier behaviour moves into the vitest pool:
  - Each package that owns pytest suites gets one vitest wrapper test inside the package. The wrapper runs that package's quick-tier pytest through `uv`.
  - Packages: `music-production`, `video-production` (footage redaction), `document-converter` (engine), `omni-embed`.
  - The selector's package fallback picks a wrapper whenever its package changes, including `.py` files and the package's own `.pi/skills/`.
- Wrapper behaviour:
  - A wrapper fails when pytest fails or reports a skip. Deep-tier files are deselected through an explicit allow-list.
  - A missing toolchain fails the wrapper only when CI sets a requirement flag. A local `npm test` and the publish gate skip it with a reason.
- A unit shard installs `uv` and ffmpeg only when its assignment names a wrapper, or when the selection is unenumerated.
- The Blender package runs in the pool on all three OSes:
  - On ubuntu it runs inside the existing unit shards, with `BLENDER_WASM_E2E=1`.
  - On macOS and Windows it runs in two new pool jobs, `unit-macos` and `unit-windows`, fed by a selector OS pool. When the diff affects any test of a manifest package (`packages/blender`), or changes `ci.yml`, the pool holds every non-budget test of that package. That keeps today's whole-package coverage.
  - The two jobs start only when the selector's OS-pool flag is true, so an unaffected run starts no macOS or Windows runner. Selector failure or unreadable data sets the flag true.
- The executed-check applies the strict no-skip rule to an environment-gated file list (the wrappers and the Blender real suites) in every lane.
- `check-result.mjs` treats the two OS-pool jobs as conditional.
- **Removed:** the `music-pytest`, `omni-pytest` and `blender-real` jobs, plus these scripts and their tests:
  - `scripts/blender-real-gate.mjs`
  - `scripts/assert-blender-real-executed.mjs`

  The job contract tests are rewritten against the pooled wiring.
- This reverses two earlier separate-job decisions: `music-pytest` (add-music-production-skills D10) and `omni-pytest` (add-omni-embedding-retrieval D10). Blender's three-OS coverage (add-blender-wasm-mcp) is kept; only where it runs changes.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `affected-test-selection`:
  - the OS pool (manifest, unenumerated fill, flag);
  - pytest wrappers as selected pool tests, required only under the CI flag;
  - strict executed-check for environment-gated files in every lane;
  - the aggregate treats the OS-pool jobs as conditional.
- `parallel-test-execution`: `ci-result` needs `unit-macos`, `unit-windows` and `ci-scenarios` instead of `blender-real`.
- `ci-cd-pipeline`: the no-bash-on-Windows scenario names `unit-windows` instead of `blender-real`.
- `blender-mcp-server`: the performance-budget requirement names the pool jobs instead of the `blender-real` legs.

## Non-goals

- `docker-plugin-load` stays as it is, unconditional and outside the pool. The user scoped this change to music, omni and blender.
- The deep Python tier (torch, essentia, demucs, model weights) is never installed in CI. This is unchanged.
- No nightly macOS or Windows lanes. macOS and Windows coverage becomes diff-conditional on develop pushes too; today every push runs it. Nightly only gains what its ubuntu full-mode lanes need to run the pooled wrappers and real suites.
- `publish.yml` gains no Python toolchain. The wrappers skip there.

## Impact

- `.github/workflows/ci.yml`:
  - remove three jobs;
  - add the conditional uv, ffmpeg and Blender-cache steps plus `BLENDER_WASM_E2E` and the pytest flag to `unit`;
  - add `unit-macos` and `unit-windows`;
  - add a `select` output;
  - update `ci-result.needs`.
- Selector: `scripts/select-affected-tests.mjs` (data loading, `unenumeratedFull`, outputs, audit summary) and these files under `scripts/test-selection/`:
  - `decide.mjs`, `assigned.mjs` (unenumerated exemption), `verify-executed.mjs` (`assignedFor`, per-file strict) and `check-result.mjs`;
  - new data files `os-pool.json` and `env-gated.json`;
  - a new helper, `packages/shared/src/test-support/run-pytest.ts`.
- New wrapper tests in `packages/{music-production,video-production,document-converter,omni-embed}`.
- `nightly-tests.yml`: the ubuntu full-mode lanes need uv, ffmpeg, the Blender cache, `BLENDER_WASM_E2E=1` and the pytest flag.
- Contract tests:
  - `ci-affected-selection-contract.test.ts`;
  - `ci-music-pytest.test.ts`;
  - `ci-omni-pytest.test.ts`;
  - `ci-vitest-report-artifact.test.ts`;
  - `nightly-tests-workflow-contract.test.ts`;
  - `select-affected-tests-cli.test.mjs`.
- `scripts/check-budget-assertions.mjs`.
- Docs:
  - `docs/ci.md` and `docs/blender-wasm.md` (via DocScribe);
  - `scripts/AGENTS.md`, `scripts/test-selection/AGENTS.md` and the `.github/workflows` AGENTS rows;
  - `.pi/skills/ci-troubleshoot`.
- Cost: no macOS or Windows runner minutes on runs that do not reach `packages/blender`, and no Python setup on runs that select no wrapper.

## Discipline Skills

- `doubt-driven-review`: removing required CI jobs and changing the `ci-result` aggregate contract is a cross-boundary step; review it before it stands.
- `systematic-debugging`: if a pooled wrapper or OS-pool job goes red during rollout.
