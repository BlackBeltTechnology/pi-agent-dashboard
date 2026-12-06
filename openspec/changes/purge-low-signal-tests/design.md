# Design: purge-low-signal-tests

## Context

- Slow tier exists: `scripts/test-selection/slow-tier.json` = `["scripts/__tests__/async-semantics-mutation.test.mjs"]`; `scripts/test-selection/decide.mjs:235-247` drops a slow-tier file in `affected` mode unless the file itself changed; `full` mode keeps every one. Loaded strictly by `scripts/select-affected-tests.mjs:74`.
- The selector's test index comes from `createVitest(...).globTestSpecifications()` over the root and real-process configs (`scripts/test-selection/graph.mjs:141-168`); that glob honours each project's `test.exclude`. A config-level exclude would therefore hide slow files from the selector (review c1 blocker).
- The main server project's exclude is pinned to "exactly the real-process list plus budget files" (`openspec/specs/parallel-test-execution/spec.md`, "Real-process tests run in a dedicated low-concurrency phase"), a requirement `migrate-budget-assertions` also modifies.
- Vitest 4.1.11 CLI `--exclude <glob>` is pushed into every project's resolved `exclude` (`node_modules/vitest/dist/chunks/cac.uFydS1Z4.js:2326`, `coverage.DM_a_rWm.js:355`), matched against paths relative to the project dir (glob `cwd`, `cli-api.CnMVyzaz.js:10893-10902`). Verified: `vitest list --filesOnly --exclude src/__tests__/recovery-offer.test.ts --exclude __tests__/async-semantics-mutation.test.mjs` drops exactly those two files.
- CI and nightly unit shards run `pnpm run test:parallel <assigned files>` in the enumerated branch and `pnpm run test:parallel --shard=N/4` in the fallback branch (`.github/workflows/ci.yml:305-316`, `nightly-tests.yml:96-104`). `npm test` = boundary checks && `test:parallel` && `test:real-process` (`package.json:71-74`). The release gate `publish.yml` `ci-checks` runs `pnpm test || <retry via test:parallel / test:real-process>` (`publish.yml:120-128`, `scripts/rerun-failed-tests.mjs:49-55`).

## Decisions

### D1 — Manifest-driven tier, excluded on the command line, never in a config

The tier stays `slow-tier.json`. Vitest configs are not edited: the selector index and the real-process "exactly" rule stay as they are. Rejected: (a) `*.slow.test.*` renames — collide with `migrate-budget-assertions` paths, duplicate the manifest; (b) a per-config `slowTierExclude` spread — hides files from the selector and modifies the real-process requirement `migrate-budget-assertions` also modifies.

### D2 — `scripts/slow-tier-args.mjs`

- Always first: load and validate the manifest (array of unique repo-relative posix strings, each an existing `*.test.*`/`*.spec.*` file on disk; no whitespace and none of `* ? [ ] { } ( ) !`, because `$SLOW_ARGS` is unquoted and vitest reads `--exclude` as a glob) — invalid → message on stderr, exit 1. Existence is checked on disk, not in git, so a tree without `.git` still runs; the tracked check lives in D6. Then: `RUN_SLOW_TESTS === "1"` → print nothing, exit 0. Else, for each entry, find its owning project: the longest directory prefix holding a `vitest.config.{ts,mts,mjs,js}` listed in the root `vitest.config.ts` projects; print `--exclude <entry relative to that dir>`.
- `--list` mode: prints the manifest entries (repo-relative), ignores the switch, exits 1 on an empty or invalid manifest.
- `test:parallel` becomes `SLOW_ARGS=$(node scripts/slow-tier-args.mjs) && HOME=… NODE_OPTIONS=… vitest run $SLOW_ARGS` — an exit 1 stops the script (fail closed); extra args pnpm appends (assigned files, `--shard`) land after.
- `test:slow`: `FILES=$(node scripts/slow-tier-args.mjs --list) && RUN_SLOW_TESTS=1 <wrapper> vitest run $FILES` — an empty manifest fails instead of running the whole suite.

### D3 — Admission rule

An entry is admitted only when `pnpm exec vitest run <file>` alone, under the `test:parallel` HOME/localstorage wrapper, (a) takes a median ≥ 10 s over three warm runs, (b) executes at least one assertion with no file-level skip, and (c) its project-relative path matches no test file of another vitest project (a CLI `--exclude` applies to every project; S07 collides with `packages/blender/src/__tests__/provision.test.ts` and is dropped). The median and executed-case count are recorded per row in `inventory.md`. Below the bar → `dropped`. Entry constraints: tracked, exists, not `*.budget.test.*`, not in `packages/server/vitest.real-process-files.ts`, source does not read `RUN_CI_SCENARIOS`.

### D4 — Selector: `--include-slow-tier`, diff under `--full`, fail open

`decide()` gains `includeSlowTier` (default `false`); `select-affected-tests.mjs` gains `--include-slow-tier`. Slow-tier removal (last step, after every layer incl. always-run) applies in BOTH modes: a slow-tier file is kept only when (a) the file itself is in the diff, (b) `includeSlowTier`, or (c) the selection is a failure-forced `full` (fail open: a broken selector never runs fewer tests). Audit output keeps listing deselections.

`--full` today builds `{ full: reason }` without resolving the diff (`scripts/select-affected-tests.mjs:188`; reviews/c2-same.md #2, c3-same.md #1). New: when `--full` comes with `--base`, the selector resolves the diff like the affected path; a resolution failure turns the selection into failure-forced `full` (rule c).

`ci.yml` select step (`.github/workflows/ci.yml:72-79`):
| path | args after change | slow tier |
|---|---|---|
| affected PR | unchanged (`--base … --merge-base`) | edited files only |
| global-input full on PR | unchanged | edited files only |
| `ci:full` label | `--full --base "origin/$BASE_REF" --merge-base --reason …` | edited files only |
| `workflow_dispatch` | `--full --include-slow-tier --reason …` | all |
| selector failure | — | all (fail open) |
`nightly-tests.yml` select step: `--full --include-slow-tier`. Owner decision: PR runs only slow-tier files it edits; nightly and dispatch run all.

### D5 — Where `RUN_SLOW_TESTS=1` is set

| site | when | why |
|---|---|---|
| `ci.yml` unit shard vitest step | both branches (step `env`) | the selector decides the enumerated branch; the `--shard` fallback (enumeration failed) fails open and runs the tier |
| `nightly-tests.yml` unit shard vitest step | both branches (step `env`) | nightly runs the whole tier |
| `publish.yml` `ci-checks` test step | step `env` (covers the `test:parallel` retry) | `ci-cd-pipeline` release-gate requirement: full suite except the budget lane |
| `test:slow` | always | local opt-in |
| `scripts/check-slow-tier-lane.mjs` child processes | its own enumeration | the check compares both states |

Nowhere else: local `npm test`, `test:parallel` callers outside these steps, `test:real-process`, `test:ci-scenarios`, `test:budget` leave it unset. `test:coverage`/`test:watch` do not use `test:parallel` and keep collecting the tier (unchanged).

### D6 — `scripts/check-slow-tier-lane.mjs` (blocking, `ci.yml` `ci` job after `check-budget-lane`)

1. Run `node scripts/slow-tier-args.mjs` (env without the switch); exit 1 on its failure.
2. `vitest list --filesOnly` (root config) with and without those args; the set difference SHALL equal the manifest exactly — a missing entry (not collected anywhere) or an extra file (path collision across projects) fails.
3. Entry constraints (D3) checked statically.
`--root <dir>` for fixture workspaces (same shape as `check-budget-lane.mjs`).

### D7 — Deletion procedure

Delete inventory rows with status `delete` (53) via `git rm`. Explicit cleanup targets (review c1):
- `packages/client/vitest.node-tests.ts` (`NODE_ENV_TESTS`, consumed as node include + jsdom exclude) — remove deleted entries.
- `scripts/test-selection/timings.json` — remove deleted keys.
- `scripts/commit-windows-parity.sh:119,136` — remove the two deleted pathspecs (D14, D66) so `git add -A --` does not fail.
- Comment-only pointers in surviving tests (e.g. `spawn-correlation.test.ts:3`, `bridge-no-queue-mutation.test.ts:40`, `adoc-dispatch.test.ts:5`; the list is recomputed in task 4.1 because rows changed status): edit the comment to the nearest surviving exemplar; never change assertions.
- `.pi/skills/ci-troubleshoot/SKILL.md:47` (shard repro via `test:parallel <files>`): add `RUN_SLOW_TESTS=1` for slow-tier files.
- Directory `AGENTS.md` rows and `<file>.AGENTS.md` sidecars of deleted files; `docs/` mentions via DocScribe.
Stop rules: a `TYPES` row needs a named production consumer that `tsc` checks for the same assignability, and a behaviour/copy row needs a named surviving test asserting the same property — else keep; a deleted path that another tracked file imports, reads, or builds by path → keep the row (`KEPT: live consumer`); a row that is the only automated verifier of a main-spec (`openspec/specs/**`) requirement or scenario → keep (`KEPT: sole spec verifier`). After deletion run `node scripts/knip-ratchet.mjs`; an export orphaned by a deletion → keep that row.

## Risks / Trade-offs

- Slow-tier regressions surface at the nightly, dispatch or release gate, not on PRs that only reach them (owner decision). Edited slow files still run on their PR; selector failure fails open.
- `parallel-test-execution` "Real-process tests run in a dedicated low-concurrency phase" is MODIFIED here and by `migrate-budget-assertions`. Whichever archives second SHALL rebase its MODIFIED block onto the main text the first produced (task 6.1; `dependencies.yaml` `related`).
- Classifier precision: ~78% at high confidence; two independent verification passes cut 152 → 66. Residual risk handled by D7 stop rules.
- `test:parallel` gains a node pre-step (~100 ms) and a shell dependency on `$( )` (already POSIX-only: it uses `$(mktemp …)`).
- The check costs two `vitest list` runs in the `ci` job (~1–2 min), like the budget check.

## Migration / Rollback

No runtime/data change. Rollback = revert. Removing a manifest entry returns the file to `npm test` and PR selection.
