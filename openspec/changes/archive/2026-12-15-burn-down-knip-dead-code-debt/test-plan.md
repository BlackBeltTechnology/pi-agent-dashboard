# Test Plan — burn-down-knip-dead-code-debt

Stage: proposal   Generated: 2026-10-12

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | dead-code-detection: Per-class baseline ratchet (zero-debt ceiling) | BVA | L1 | automated | `baseline.counts = {files:0, exports:0, types:0, duplicates:0, enumMembers:0}` and `current = {files:0, exports:0, types:0, duplicates:0, enumMembers:0}` | `ratchetDecision(baseline, current)` | returns `{ ok: true, missingBaseline: false, missingClasses: [], violations: [] }` |
| E2 | dead-code-detection: Per-class baseline ratchet (zero-debt boundary +1) | BVA | L1 | automated | `baseline.counts` all `0`, `current` has `1` in one gated class (each of `files`, `exports`, `types`, `duplicates`, `enumMembers` tested individually) | `ratchetDecision(baseline, current)` | returns `{ ok: false, violations: [{ class, baseline: 0, current: 1, delta: 1 }] }` for every gated class |
| E3 | dead-code-detection: Per-class baseline ratchet (raise from 0 rejected) | BVA | L1 | automated | `previous.counts` all `0`; `next.counts` raises one class to `1` or deletes one class key | `baselineIncreases(previous, next)` | returns a single raised/removed entry naming that class; `--check-baseline-diff` exits non-zero |
| E4 | dead-code-detection: Entry points are derived from project manifests (skill asset exclusion) | EP | ci | automated | `knip.json` with `**/.pi/skills/**/assets/**` in `ignore` and workspace containing JS/TS files under `.pi/skills/**/assets/**` and `packages/*/.pi/skills/**/assets/**` | `RUN_CI_SCENARIOS=1 npx vitest run scripts/__tests__/knip-scan.test.mjs` | zero `files` findings match `**/.pi/skills/**/assets/**`; `.pi/skills/**/scripts/**` is not matched by the asset ignore glob |
| E5 | dead-code-detection: Single-export plugin server entries | decision-table | L1 | automated | All workspace packages declaring `pi-dashboard-plugin.server` in `package.json` (including all 12 converted plugins, notably `packages/agent-teams-plugin/src/server/index.ts`) | static export-shape contract test + `loadServerEntries` unit test | every server entry has a default export function, zero server entries emit a named `export [async] function registerPlugin` or `/** @alias */ export default registerPlugin`, and `loadServerEntries` loads via `mod.default(ctx)` |
| E6 | dead-code-detection: Single-export plugin server entries (`FlowInputWiringClaim` dedup) | EP | L1 | automated | `packages/flows-plugin/src/client/FlowInputWiring.tsx` exporting `FlowInputWiringClaim` only (no duplicate `FlowInputWiring` export) | `FlowInputWiring.test.tsx` + `node scripts/tsc7.mjs --noEmit` | `FlowInputWiring.test.tsx` passes importing `FlowInputWiringClaim`, `packages/client/src/generated/plugin-registry.tsx` type-checks cleanly, and Knip reports 0 `duplicates` in `FlowInputWiring.tsx` |
| E7 | dead-code-detection: Per-class baseline ratchet (live workspace at 0/0/0/0/0) | BVA | ci | automated | Full workspace after Phase 3C with `knip-baseline.json` counts all `0` | `npm run knip:ratchet` and `RUN_CI_SCENARIOS=1 npx vitest run scripts/__tests__/knip-scan.test.mjs` | exits 0 printing `files 0/0, exports 0/0, types 0/0, duplicates 0/0, enumMembers 0/0` and 0 dependency-class findings |
| E8 | dead-code-detection: Entry points are derived from project manifests (config check) | EP | L1 | automated | Updated `knip.json` after Phase 1 ignore addition | `node scripts/knip-config.mjs` and `scripts/__tests__/knip-config.test.mjs` | exits 0 with zero missing manifest entries |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | dead-code-detection: Whole-graph Knip scan | threshold | ci | automated | Full workspace scan via `scripts/__tests__/knip-scan.budget.test.mjs` after adding `**/.pi/skills/**/assets/**` ignore and zeroing debt | elapsed wall time `< 30_000 ms` | single full scan (nightly budget lane) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | ci-cd-pipeline: Docker harness parity at `files: 0` | fault-injection (empty set) | L1 | automated | Host and container Knip JSON reports both return `{"issues":[]}` (`unusedFiles` size 0) | `scripts/__tests__/knip-harness.test.mjs` `#H1` assertion logic | passes when `Array.isArray(report?.issues)` holds for both and `[...container].sort()` equals `[...host].sort()` (`[] === []`) |
| X2 | ci-cd-pipeline: Docker harness rejects malformed empty JSON | fault-injection (abort) | L1 | automated | Container scan stdout is `{}` (missing `issues` array, as when a masked `|| true` command fails) | `scripts/__tests__/knip-harness.test.mjs` `#H1` report-shape guard | assertion fails loudly on `Array.isArray(report?.issues)` instead of silently treating `{}` as `[]` |

---

## Coverage summary

- Requirements covered: 4/4 (`Per-class baseline ratchet`, `Entry points are derived from project manifests`, `Single-export plugin server entries`, `Whole-graph Knip scan` + `ci-cd-pipeline` harness parity)
- Scenarios by class: edge 8 · perf 1 · frontend 0 · error 2
- Scenarios by level: L1 8 · ci 3
- Scenarios by disposition: automated 11 · manual-only 0

## New infra needed

- none (extends existing `scripts/__tests__/knip-ratchet.test.mjs`, `scripts/__tests__/knip-config.test.mjs`, `scripts/__tests__/knip-scan.test.mjs`, `scripts/__tests__/knip-harness.test.mjs`, `packages/flows-plugin/src/__tests__/FlowInputWiring.test.tsx`, and `packages/shared/src/__tests__/knip-workflow-contract.test.ts`).
