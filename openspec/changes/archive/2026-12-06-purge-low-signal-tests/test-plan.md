# Test Plan — purge-low-signal-tests

Stage: design   Generated: 2026-12-05

Requirement keys:
- PTE-1 "The default local lane runs no slow-tier file" (ADDED)
- PTE-2 "Only CI shards, the release gate and `test:slow` set `RUN_SLOW_TESTS`" (ADDED)
- PTE-3 "A blocking check proves the slow-tier exclusion" (ADDED)
- PTE-4 "Slow-tier manifest entries satisfy the entry constraints" (ADDED)
- PTE-5 "Real-process tests run in a dedicated low-concurrency phase" (MODIFIED)
- ATS-1 "Slow-tier tests are a deliberate, visible deselection" (MODIFIED)
- ATS-2 "Maintainers can force a full run" (MODIFIED)
- CCP-1 "Release-gate runs lint+test+build and smoke before publish" (MODIFIED)
- DEL design D7 (deletions; no spec requirement)

No spec gaps: every slot below is filled from the spec/design text.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | PTE-1 | EP | L1 | automated | fixture manifest `["scripts/__tests__/a.test.mjs"]`; `RUN_SLOW_TESTS` ∈ {unset, `"0"`, `"true"`, `" 1"`} | run `scripts/slow-tier-args.mjs` | stdout = `--exclude` / `__tests__/a.test.mjs`, exit 0 |
| E2 | PTE-1 | EP | L1 | automated | same manifest; `RUN_SLOW_TESTS="1"` | run `slow-tier-args.mjs` | stdout empty, exit 0 |
| E3 | PTE-1 | decision table | L1 | automated | manifest ∈ {file absent, `{}`, `[1]`, duplicate entry, non-existent path, `"a b.test.ts"`, `"a*.test.ts"`, `"a?.test.ts"`, `"a[1].test.ts"`, `"(a).test.ts"`, `"!a.test.ts"`}, each with `RUN_SLOW_TESTS` unset and `"1"` | run `slow-tier-args.mjs` | exit 1, stderr names the manifest or entry, stdout empty — in both switch states |
| E4 | PTE-1 | EP | L1 | automated | fixture workspace: root config projects `packages/a`, `packages/a/sub` (nested config), `scripts`; entries `packages/a/src/__tests__/x.test.ts`, `packages/a/sub/src/__tests__/y.test.ts`, `scripts/__tests__/z.test.mjs` | run `slow-tier-args.mjs` | `--exclude src/__tests__/x.test.ts`, `--exclude src/__tests__/y.test.ts` (longest prefix `packages/a/sub`), `--exclude __tests__/z.test.mjs` |
| E5 | PTE-1 | EP | L1 | automated | entry under a directory no root project owns (`docs/x.test.ts`) | run `slow-tier-args.mjs` | exit 1 naming the entry |
| E6 | PTE-1 | BVA | L1 | automated | manifest `[]` vs one entry | run `slow-tier-args.mjs --list` | `[]` → exit 1, nothing printed; one entry → prints the repo-relative path, exit 0 (regardless of `RUN_SLOW_TESTS`) |
| E7 | PTE-1 | static scan | L1 | automated | root `package.json` | read `test:parallel` and `test:slow` scripts | `test:parallel` starts `SLOW_ARGS=$(node scripts/slow-tier-args.mjs) &&` and ends `vitest run $SLOW_ARGS`; `test:slow` starts `FILES=$(node scripts/slow-tier-args.mjs --list) &&` and sets `RUN_SLOW_TESTS=1` |
| E8 | PTE-1 | EP | L1 | automated | real repo, manifest holding `scripts/__tests__/async-semantics-mutation.test.mjs`; `RUN_SLOW_TESTS` unset | `vitest list --filesOnly $(node scripts/slow-tier-args.mjs)` | output lacks that file; output equals the plain list minus exactly that file |
| E9 | PTE-1 | EP | L1 | automated | same; `RUN_SLOW_TESTS=1` | same command | output includes the file |
| E10 | PTE-1 | EP | L1 | automated | selector over the real repo with the grown manifest | `buildTestIndex` (graph.mjs) | every manifest entry is a key of `index.tests` |
| E11 | PTE-1 | static scan | L1 | automated | every tracked `vitest*.config.*` | grep for `slow-tier` / `slowTier` | no config references the manifest |
| E12 | PTE-2 | static scan | L1 | automated | `package.json` scripts, all vitest configs, `.github/workflows/*.yml`, `scripts/**/*.mjs` | scan for `RUN_SLOW_TESTS` set to `1` (shell assignment, YAML env, `process.env.RUN_SLOW_TESTS =`, child env object) | set only in: `ci.yml` unit-shard step env, `nightly-tests.yml` unit-shard step env, `publish.yml` `ci-checks` test step env, `test:slow`, `scripts/check-slow-tier-lane.mjs`; any other hit fails naming file:line |
| E13 | PTE-2 | static scan | ci | automated | parsed `ci.yml` and `nightly-tests.yml` | locate the unit-shard "vitest (assigned files)" step | step `env.RUN_SLOW_TESTS == "1"`; the run body still has both the `"${FILES[@]}"` and `--shard=${{ matrix.shard }}/4` branches |
| E14 | ATS-1 | decision table | L1 | automated | `decide()` inputs: mode ∈ {affected, full-global, full-label, full-failure}; slow file edited ∈ {no, yes}; `includeSlowTier` ∈ {false, true} | call `decide` | kept iff edited ∨ includeSlowTier ∨ mode = full-failure; every dropped file listed in `slowTierDeselected` |
| E15 | ATS-1 | EP | L1 | automated | slow-tier test with no local imports (always-run layer would select it); diff touches an unrelated file | `decide` affected | not selected; listed in `slowTierDeselected` |
| E16 | ATS-1 | EP | L1 | automated | existing E19 "selected in full mode" in `select-affected-tests.test.mjs` | rewrite | asserts `full` without `includeSlowTier` and no edit → NOT selected; with `includeSlowTier` → selected |
| E17 | ATS-1 | static scan | ci | automated | parsed `nightly-tests.yml` select step; `ci.yml` select step | read args | nightly has `--full --include-slow-tier`; ci.yml has `--include-slow-tier` only on the `workflow_dispatch` path; no other workflow passes it |
| E18 | ATS-2 | EP | L1 | automated | git fixture repo: base commit, PR head edits a manifest slow-tier file | `select-affected-tests.mjs --full --base <base> --merge-base --reason label` | mode `full`; edited slow file selected; other slow files deselected |
| E19 | ATS-2 | EP | L1 | automated | same fixture, PR head edits no slow file | same | mode `full`; no slow-tier file selected; audit lists every slow-tier file |
| E20 | ATS-2 | static scan | ci | automated | parsed `ci.yml` select step | read the `ci:full` label path | args include `--full`, `--base "origin/$BASE_REF"` and `--merge-base` |
| E21 | ATS-2 | EP | L1 | automated | `select-affected-tests.mjs --full --include-slow-tier --reason workflow_dispatch` | run | every slow-tier file selected |
| E22 | PTE-3 | decision table | L1 | automated | fixture workspace (`--root`): manifest `packages/a/src/__tests__/x.test.ts`; `packages/b/src/__tests__/x.test.ts` exists, not in manifest | `node scripts/check-slow-tier-lane.mjs --root <fixture>` | exit 1 naming `packages/b/src/__tests__/x.test.ts` |
| E23 | PTE-3 | decision table | L1 | automated | fixture: manifest names a tracked `tools/__tests__/q.test.ts` that no project includes | run the check | exit 1 naming the entry |
| E24 | PTE-3 | decision table | L1 | automated | clean fixture (one entry, unique path) and the real repository | run the check | exit 0 |
| E25 | PTE-3 | static scan | ci | automated | parsed `ci.yml` `ci` job | read steps | a step runs `node scripts/check-slow-tier-lane.mjs` with no flags, after the `check-budget-lane` step, with no `continue-on-error` |
| E26 | PTE-4 | decision table | L1 | automated | fixture manifest entries: `a.budget.test.ts`; a path listed in `packages/server/vitest.real-process-files.ts`; a file reading `process.env.RUN_CI_SCENARIOS`; an untracked existing file | run the check | exit 1 naming each entry with its reason |
| E27 | PTE-5 | static scan | L1 | automated | `packages/server/vitest.config.ts`, `vitest.real-process.config.ts`, `vitest.real-process-files.ts` after the change | existing `real-process-project-guard.test.ts` | still passes; server exclude is exactly real-process list + budget entries (no slow-tier paths) |
| E28 | CCP-1 | static scan | ci | automated | parsed `publish.yml` | locate the `ci-checks` step running `pnpm test` | step `env.RUN_SLOW_TESTS == "1"`; run line unchanged (`pnpm test \|\| …`); no `RUN_BUDGET_TESTS`/`test:budget` outside comments |
| E29 | CCP-1 | EP | L1 | automated | `scripts/rerun-failed-tests.mjs` invoked with `RUN_SLOW_TESTS=1` in its env and a stubbed spawn | run the retry path | the spawned `test:parallel` child env has `RUN_SLOW_TESTS=1` |
| E30 | DEL | static scan | L1 | automated | tree after deletions | `git grep -F <basename>` for each deleted row outside `openspec/changes/archive/` and `openspec/changes/purge-low-signal-tests/` | zero hits |
| E31 | DEL | static scan | L1 | automated | `packages/client/vitest.node-tests.ts`, `scripts/test-selection/timings.json`, `scripts/commit-windows-parity.sh` | check every listed path exists | no listed path is missing |
| E32 | DEL | EP | L1 | automated | tree after deletions | `node scripts/knip-ratchet.mjs` | no new unused export versus baseline |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | D3 admission | threshold | L1 | automated | each S candidate alone under the `test:parallel` wrapper, `RUN_SLOW_TESTS=1`, three warm runs | median ≥ 10 s AND ≥ 1 executed assertion → admitted; else dropped; values recorded in `inventory.md` | 3 runs per file |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | PTE-1 | fault-injection (abort) | L1 | automated | `slow-tier-args.mjs` exits 1 (broken manifest fixture) | `pnpm run test:parallel` in the fixture | non-zero exit; vitest never starts (no vitest output, no report file) |
| X2 | ATS-1 | fault-injection (abort) | L1 | automated | base ref unresolvable (`--base origin/missing`) with `--full` | run the selector | mode `full`, reason names the ref, every slow-tier file selected (fail open) |
| X3 | ATS-1 | fault-injection (abort) | L1 | automated | `buildTestIndex` throws (vitest startup error stub) | run the selector | failure-forced `full`; every slow-tier file in the selection |
| X4 | PTE-3 | fault-injection (abort) | L1 | automated | `vitest list` child exits non-zero in the fixture | run the check | exit 1 with the child's error, never exit 0 |

---

## Coverage summary

- Requirements covered: 9/9 (PTE-1..5, ATS-1..2, CCP-1, DEL)
- Scenarios by class: edge 32 · perf 1 · frontend 0 · error 4
- Scenarios by level: L1 32 · ci 5 · L2 0 · L3 0
- Scenarios by disposition: automated 37 · manual-only 0

## New infra needed

- none (fixture workspaces follow `scripts/__tests__/budget-lane.test.mjs`; workflow parsing follows `packages/shared/src/__tests__/nightly-tests-workflow-contract.test.ts`)
