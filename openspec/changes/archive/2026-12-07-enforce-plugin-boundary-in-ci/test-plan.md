# Test Plan — enforce-plugin-boundary-in-ci

Stage: design   Generated: 2026-12-06

Gate CLI scenarios run `node scripts/check-plugin-boundary.mjs --root <tmp>` over a tmp `packages/*` tree. Exit codes: 0 ok, 1 violations, 2 script error. Plugin fixture: `packages/kb-plugin` (id `kb`), `packages/goal-plugin` (id `goal`), `packages/gmail-plugin` (id `gmail`, package name `@x/gmail-plugin`, claim `customType: "web-search-results"`), and core `packages/server/src/a.ts`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Core sources SHALL NOT name plugins (bare id) | EP | L1 | automated | `a.ts`: `const s = "kb";`, no allowlist | gate run | exit 1; stdout names `packages/server/src/a.ts:1` and `"kb"` as NEW |
| E2 | … (namespaced forms) | EP | L1 | automated | `a.ts`: `"kb.title"`, `"kb:open"`, `"kb-panel"`, `"kb_x"`, `"plugin.kb.title"` | gate run | exit 1; five NEW lines, one per literal |
| E3 | … (route anywhere, template parts) | EP | L1 | automated | `a.ts`: `"/api/plugins/gmail/accounts/:sub"`, `` `${o}/api/plugins/gmail` ``, `` `${p}kb.title` `` | gate run | exit 1; all three reported (template head, tail and middle text) |
| E4 | … (route boundary) | BVA | L1 | automated | `a.ts`: `"/api/plugins/goal"`, `"/api/plugins/goal/x"`, `"/api/plugins/goal?x=1"`, `"/api/plugins/goalkeeper"`, `"goals-panel"` | gate run | the first three are reported; `goalkeeper` and `goals-panel` are not |
| E5 | … (case-sensitive) | EP | L1 | automated | `a.ts`: `"KB"`, `"Kb.title"` | gate run | exit 0; nothing reported |
| E6 | … (customType + package name) | EP | L1 | automated | `a.ts`: `"web-search-results"`, `"@x/gmail-plugin"` | gate run | exit 1; both reported |
| E7 | … (manifest-derived ids) | EP | L1 | automated | add `packages/zeta-plugin` (manifest id `zeta`); `a.ts`: `"zeta.title"` | gate run, no script change | exit 1; `"zeta.title"` reported |
| E8 | … (exclusions) | EP | L1 | automated | `"kb"` only in a `// comment` in `a.ts`, in `packages/server/src/__tests__/x.test.ts`, in `packages/server/src/env.d.ts`, in `packages/client/src/generated/plugin-registry.tsx` | gate run | exit 0; nothing reported |
| E9 | Plugin ids SHALL be unique | decision-table | L1 | automated | `packages/a-plugin` and `packages/b-plugin` both manifest id `notes` | gate run; then gate `--write-baseline`; then `--strict` | each run exits 1 naming `packages/a-plugin`, `packages/b-plugin` and `notes`; `--write-baseline` writes no allowlist |
| E10 | Plugin-literal allowlist ratchets with a count | BVA | L1 | automated | row `{file: a.ts, literal: "kb", count: 1, disposition: "fix", reason: "r"}`; `a.ts` holds `"kb"` 0, 1, then 2 times | gate run per variant | 0 occurrences → exit 1 STALE; 1 → exit 0; 2 → exit 1 NEW naming `"kb"` |
| E11 | … (row validation) | EP | L1 | automated | rows with: empty `reason`; `reason: "TODO"`; no `count`; `disposition: "maybe"` | gate run per variant | exit 2; stderr names the offending row |
| E12 | … (`--write-baseline` seeding) | state-transition | L1 | automated | `a.ts`: `"kb"` twice + existing `keep` row for `"goal"` (reason `"catalog"`); no row for `"kb"` | gate `--write-baseline`, then gate run | allowlist gains `{literal: "kb", count: 2, disposition: "fix", reason: <seed reason>}`, the `"goal"` row keeps `keep`/`"catalog"`; second run exits 0 |
| E13 | … (empty list written) | BVA | L1 | automated | tree with no plugin-literal hits | gate `--write-baseline` | allowlist JSON contains `"pluginLiteralRows": []` |
| E14 | Strict mode fails on remaining fix debt | decision-table | L1 | automated | one matching row per disposition `fix` / `keep`, and an edge row `integration-keep` on a test edge | gate run with and without `--strict` | default: exit 0; `--strict`: exit 1 listing only the `fix` row as remaining debt |
| E15 | … (fix edge row) | EP | L1 | automated | core prod import of `kb-plugin` with edge row `disposition: "fix"` | gate `--strict` | exit 1 naming the edge row as remaining debt; default mode exit 0 |
| E16 | Ratcheting allowlist (edge dispositions) | decision-table | L1 | automated | edge rows `integration-keep` on: `test` edge; `devDependencies` pkg edge; `prod` edge; `css` edge; `dependencies` pkg edge; plugin listed in both `dependencies` and `devDependencies` | gate run per variant | first two exit 0; the rest exit 1 naming the row |
| E17 | … (unknown edge disposition) | EP | L1 | automated | edge row `disposition: "keep"` | gate run | exit 2 naming the row |
| E18 | Allowlist debt SHALL only shrink | decision-table | L1 | automated | base allowlist B (with `pluginLiteralRows`); head variants: (a) new `fix` row `"kb"` in `b.ts`; (b) `fix` count 1→2; (c) remove one `"browser"` from `a.ts` + new `fix` row in `b.ts`; (d) rename `a.ts`→`c.ts` with its rows; (e) new edge row `fix`; (f) new `keep` literal row; (g) new valid `integration-keep` test edge; (h) row deleted with its literal; (i) new `literalRows` row; (j) base `fix` row flipped to `keep` | gate `--debt-base B` per variant | (a)(b)(c)(d)(e) exit 1 naming the row/literal; (f)(g)(h)(i)(j) report no debt violation |
| E19 | … (bootstrap) | state-transition | L1 | automated | base allowlist with only `rows` + `literalRows`; head seeds 3 `fix` `pluginLiteralRows` and adds a `fix` edge row | gate `--debt-base` | literal comparison skipped; exit 1 only for the edge row; without the edge row exit 0 |
| E20 | … (real bootstrap) | state-transition | L1 | automated | `git show origin/develop:scripts/plugin-boundary-allowlist.json` (pre-change base) vs the seeded head allowlist | real-tree wrapper with `PLUGIN_BOUNDARY_BASE=origin/develop` | wrapper passes (exit-0 assertion) |
| E21 | Gate runs … (real tree) | EP | L1 | automated | repo tree after seeding; `PLUGIN_BOUNDARY_STRICT` and `PLUGIN_BOUNDARY_BASE` unset | run `plugin-boundary-real-tree.test.mjs` | gate exit 0; edge rows = 21 and every `pluginLiteralRows` row has `disposition: "fix"` or `"keep"`; E46/X6 assertions pass |
| E22 | … (strict wiring) | state-transition | L1 | automated | `PLUGIN_BOUNDARY_STRICT=1` | wrapper's env→gate-args mapping | args include `--strict`; with env unset they do not |
| E23 | Trigger-only tests are excluded from always-run | decision-table | L1 | automated | `decide()` injected data: test `t` with no deps listed trigger-only, trigger `packages/**`→`t`; changed variants: (a) `docs/x.md`; (b) `packages/goal-plugin/src/index.tsx`; (c) `t` itself; (d) `--full` | `decide()` | (a) `t` absent and listed in `triggerOnlySkipped`; (b) `t` layer `trigger-map`, not skipped; (c) `t` selected; (d) `t` selected |
| E24 | … (other always-run unaffected) | EP | L1 | automated | no-dep test `u` not on the list; changed `openspec/changes/x/proposal.md` | `decide()` | `u` selected with layer `always`; mode `affected` |
| E25 | … (data contract) | EP | L1 | automated | `trigger-only.json` naming `scripts/__tests__/nope.test.mjs`; separately naming a file also on `slow-tier.json` | `dataProblems` in `test-selection-data.test.mjs` | each returns a problem naming the entry |
| E26 | … (real data files) | EP | L1 | automated | real `triggers.json`, `trigger-only.json`, `slow-tier.json` and graph; changed `["docs/architecture.md"]` vs `["packages/server/src/server.ts"]` | `decide()` | docs diff: none of the 4 boundary wrappers selected; server diff: all 4 selected |
| E27 | Every selection is auditable | EP | L1 | automated | selection with 2 trigger-only skips | CLI writes job summary to `$GITHUB_STEP_SUMMARY` tmp file | summary row "trigger-only skips" shows `2`; selection JSON lists both |
| E28 | Gate runs … (CI wiring) | EP | ci | automated | `.github/workflows/ci.yml`, `.github/workflows/nightly-tests.yml` | static YAML read | `ci.yml` unit vitest step sets `PLUGIN_BOUNDARY_STRICT` only under `github.event_name == 'push'`; the base fetch + `PLUGIN_BOUNDARY_BASE` step is guarded by `pull_request` and the wrapper-assigned / not-enumerated condition; `nightly-tests.yml` unit step sets `PLUGIN_BOUNDARY_STRICT: "1"` |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | design D7 (wrapper cost) | threshold | — | manual-only | `plugin-boundary-real-tree.test.mjs` on the repo tree | median of 3 warm runs < 15 s | at implementation |
| P2 | design D7 (scenario file cost) | threshold | — | manual-only | `check-plugin-boundary-literals.test.mjs` | median of 3 warm runs < 10 s | at implementation |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Allowlist debt SHALL only shrink (fail closed) | fault-injection (abort) | L1 | automated | `PLUGIN_BOUNDARY_BASE=origin/does-not-exist` | wrapper's base read (`git show`) | throws/fails with a message naming the ref; the gate is not run without `--debt-base` |
| X2 | … (bad base file) | fault-injection (abort) | L1 | automated | `--debt-base /tmp/missing.json`; and a file containing `{` | gate run | exit 2 naming the file |
| X3 | Trigger-only data (missing file) | fault-injection (abort) | L1 | automated | data dir without `trigger-only.json` | `loadData()` | throws naming `trigger-only.json`; CLI falls back to `full` (fail open) |

---

## Coverage summary

- Requirements covered: 10/10 (plugin-core-boundary: names-plugins, unique ids, literal ratchet, strict, debt-only-shrinks, Ratcheting allowlist, Gate runs; affected-test-selection: trigger-only, always-run, auditable)
- Scenarios by class: edge 28 · perf 2 · frontend 0 · error 3
- Scenarios by level: L1 30 · ci 1 · — 2
- Scenarios by disposition: automated 31 · manual-only 2

## New infra needed

- none (gate CLI tmp-tree, `decide()` injected-data, `dataProblems` and workflow-YAML read patterns all exist)
