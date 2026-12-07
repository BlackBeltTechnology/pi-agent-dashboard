# Design

## Context

See proposal.md (Why). Current state the approach builds on:

- Gate `scripts/check-plugin-boundary.mjs` already: derives the plugin set from manifests (`package.json#pi-dashboard-plugin` or `dashboard-plugin.json`), scans core import edges, collects literal text via `stringLiterals` (all template parts, `:349-353`), and runs the D8 flow-literal check (`FLOW_LITERAL`, `:341`) over `packages/{extension,server,shared,client}/src` (non-test, non-`.d.ts`, `:364-371`) via `findFlowLiterals` + `reconcileLiterals` (`:372-400`, `:498-502`). It supports `--write-baseline` / `--no-allowlist`, but has no `--strict`. `rebaseline()` writes annotation placeholders `"TODO"` (`:428-437`). `literalRows` are re-emitted, not re-baselined, and empty lists are omitted (`:478-487`). Edges are stored as `{from,to,kind}` without the dependency `field`, deduplicated per `(from,to)` (`:187`, `:231-237`). Edge-row disposition is only checked as non-empty and not `TODO` (`:412-414`).
- Allowlist `scripts/plugin-boundary-allowlist.json`: `rows` (21 edge rows, all `integration-keep`) and `literalRows` (8 flow rows, `{file, literal, reason}`).
- Real-tree assertions live in `scripts/__tests__/check-plugin-boundary.test.mjs`: #E9 (`:375`), E46 (`:578`), X6 (`:603`, which spawns the plugin and subagent scripts). That file is on `scripts/test-selection/slow-tier.json:19`.
- Selector `scripts/test-selection/decide.mjs`: always-run layer (`:198-199`), path-literal layer (`:200-204`, which reduces `scripts/...` literals to the `scripts` location), trigger map (`:218-226`; `triggers.json` maps `packages/**` and `scripts/**` to every `scripts/__tests__/**/*.test.mjs`), slow-tier removal last (`:246-254`). The data-file contract (existence, overlap) is enforced in `scripts/__tests__/test-selection-data.test.mjs:38-52`. `loadData()` checks shape only (`scripts/select-affected-tests.mjs:66-84`). A `loadData` throw forces a fail-open `full` run (`:224-236`).
- `ci.yml` runs on `push: develop` and `pull_request: develop` (`:14-18`). The select job fetches the base. The unit job does a plain `actions/checkout@v4` (shallow, no base) and runs `pnpm run test:parallel` over the selection. `nightly-tests.yml` selects `--full --include-slow-tier` (`:51`).
- The root `npm test` prefix runs `check-subagent-boundary.mjs` and `check-flows-boundary.mjs` unconditionally (`package.json:71`). It is not part of CI selection and is not changed here.
- Measured on develop with the equality and `.`/`:`/route forms (AST literals, manifest ids): about 190 unique `(file, literal)` pairs in 57 core files. The `-`/`_` forms add more; the exact count is fixed at seeding. `browser` alone has 32 occurrences. Gate runtime on the real tree is about 4-6.5 s per spawn. All 30 workspace manifest ids are unique today.

## Goals / Non-Goals

**Goals:** PRs fail on any NEW plugin import edge or plugin literal in core, and cannot allowlist their own leak. Develop and the nightly fail while `fix` debt remains. Boundary wrappers run in CI only when `packages/**` or `scripts/**` change.

**Non-Goals:** identifier-level detection (e.g. a `TEAM_SKILL_MD_MAX_BYTES` constant name). Changing the D8 flow-literal rule or its `literalRows`. Strict mode for `check-flows-boundary.mjs` / `check-subagent-boundary.mjs`. Changing the local `npm test` prefix.

## Decisions

### D1 Hybrid enforcement: ratchet on PRs, strict on develop + nightly (durable)
- Context: the user expects develop to go red and owns the cleanup. PRs must not be blocked by debt they did not create.
- Choice: every existing hit is seeded as a `fix` row. Default mode is a counted ratchet (NEW/STALE). `--strict` also fails on matching `fix` rows (edge or literal). The real-tree wrapper reads `PLUGIN_BOUNDARY_STRICT=1` and passes `--strict`. The `ci.yml` unit vitest step sets it only when `github.event_name == 'push'`; the `nightly-tests.yml` unit step sets it always. A develop push that does not select the wrapper skips strict: that is the user's "only on plugin-related changes" rule.
- Rejected: land red with no allowlist (every PR red, so ship loops never converge); a seeded allowlist without strict (debt never surfaces); a dedicated always-on `ci.yml` step (rejected by the user).

### D2 Bare ids are flagged; id uniqueness is enforced (durable)
- Context: common-word ids (`browser`, `google`, `roles`, `team`, `kb`) collide with core vocabulary. The user's ruling: flag ids, only unique ids allowed.
- Choice: exact equality with any manifest id is a hit. A collision is `fix` debt, resolved by renaming the plugin or the core term. Duplicate manifest ids among workspace plugins are a hard violation in every mode (not allowlistable).
- Rejected: namespaced-only matching (hides collisions); a reserved-vocabulary list (hand-maintained, drifts).

### D3 Allowlist debt only shrinks on PRs (durable)
- Context: review found that a PR can run `--write-baseline` and allowlist its own leak, and strict develop is red anyway, so nothing would catch it. The user chose a base comparison over CODEOWNERS.
- Choice: gate flag `--debt-base <file>` compares with the base allowlist, per `(file, literal)` / `(from, to)` row. It fails on a `fix` row absent from the base and on a grown `fix` count. `keep`/`integration-keep` rows and the D8 `literalRows` / `hostRootImports` lists are not compared: existing specs sanction adding reasoned rows to those. Per-row (not per-literal summed) comparison means debt cannot be traded between files. The cost: renaming a debt-bearing file fails, and that PR must pay the debt or justify `keep`. **Bootstrap:** a base without a `pluginLiteralRows` key skips the literal comparison, so the landing PR passes. `--write-baseline` always writes the key (even `[]`), so the skip can never recur. On `pull_request`, when the shard's `assigned.txt` names the real-tree wrapper or the selection is not enumerated (`--shard` fallback), the unit job runs `git fetch --depth=1 origin "$BASE_REF"` and sets `PLUGIN_BOUNDARY_BASE=origin/<base>`. The wrapper runs `git show $PLUGIN_BOUNDARY_BASE:scripts/plugin-boundary-allowlist.json` into a tmp file and passes it. If the env is set but the read fails, the run fails (fail closed). If the env is unset (local, push, nightly), the comparison is skipped. New `keep` rows, and `fix` rows reclassified to `keep`, pass: they need a reason and stay visible in review. This is the user's explicit choice (option 1), a known and accepted bypass, and the reclassification path for spec-required data.
- Rejected: CODEOWNERS (needs branch-protection settings outside the repo); review-only (the hole review found).

### D4 Separate `pluginLiteralRows` with `count`
Rows are `{file, literal, count, reason, disposition}`, keyed `(file, literal)`; `count` closes the "second occurrence passes" hole. `--write-baseline` gains literal re-baselining: it writes missing hits as `fix` with the seed reason `seeded by enforce-plugin-boundary-in-ci: move into the plugin or justify keep` (not `TODO`, which validation rejects), and refreshes counts. D8 `literalRows` are untouched.

### D5 Match forms
Every literal text part (`stringLiterals`, including template heads, middles and tails). Hit if any of these hold: the text equals an id, a customType or a plugin package name; it starts with `<id>.`, `<id>:`, `<id>-`, `<id>_` or `plugin.<id>.` (the `-`/`_` forms give parity with `FLOW_LITERAL`); or it contains `/api/plugins/<id>` followed by `/`, `?`, `` ` `` or the end. Case-sensitive. Exempt: tests, comments, `*.d.ts`, `packages/client/src/generated/**` (same scope as D8).

### D6 Edge-row disposition validation (durable)
Edge records carry the dependency `field`. A plugin listed in several fields keeps the most production-like one (`dependencies` > `peerDependencies` > `optionalDependencies` > `devDependencies`). Edge rows accept `integration-keep` or `fix`. `integration-keep` is accepted only on `test` edges and `devDependencies` `pkg` edges (an allowlist of kinds, so `prod`, `css`, `host` and other `pkg` edges are rejected). This closes the "annotate a production import as keep" bypass. The unique-id check runs before the `--write-baseline` early return (`check-plugin-boundary.mjs:492-496`).

### D7 Fast, trigger-only wrappers (durable)
- Context: "run only when plugin code changes". The flows/subagent wrappers are always-run (no local deps). The plugin wrapper's real-tree part is slow-tier.
- Choice: new `scripts/test-selection/trigger-only.json`. `decide.mjs` skips the always-run layer for listed files. A listed file that no other layer selects is recorded under "trigger-only skips" in the summary and selection JSON. A file selected by another layer is not a skip. Every other layer still selects. Existence and slow-tier overlap are checked in `test-selection-data.test.mjs` (`loadData()` stays shape-only, so a bad entry never forces fail-open `full`). Listed: the new `plugin-boundary-real-tree.test.mjs` (#E9, E46, X6, strict and debt-base switches; it spawns the plugin gate once per run and asserts every real-tree block against that one report, keeping it under 15 s; with `PLUGIN_BOUNDARY_STRICT=1` the "exit 0" assertion runs on the strict spawn and is expected to fail while `fix` debt remains, which is the intended red; the row-count assertions are mode-independent), a new `check-plugin-boundary-literals.test.mjs` (tmp-tree scenarios for literals, ids, strict, debt and dispositions), `check-flows-boundary.test.mjs`, `check-subagent-boundary.test.mjs`. Effective triggers are the existing `packages/**` / `scripts/**` map entries plus the path-literal layer, so `scripts/**` diffs also select them. `check-plugin-boundary.test.mjs` is re-measured after the move. If it falls under the slow-tier 10 s admission, it leaves the slow tier and joins the trigger-only list.
- Rejected: a narrow `src/**` + manifest glob (misses `package.json` dependency edges and new plugin dirs); always-on (rejected by the user).

## Seams under test

- Gate CLI `node scripts/check-plugin-boundary.mjs --root <tmp> [--strict] [--write-baseline] [--debt-base f] [--allowlist f]`: exit code + report lines over tmp `packages/*` trees. Catches detection forms, ratchet counts, strict, uniqueness, disposition validation and debt comparison. Misses CI wiring. (existing)
- Selector `decide()` with injected `data` (`select-affected-tests-cli.test.mjs` pattern) and the data contract `dataProblems` (`test-selection-data.test.mjs`): catches trigger-only selection, the audit count, and existence/overlap. Misses real git diffs. (existing)
- Workflow YAML static read (`slow-tier-lane.test.mjs` pattern): asserts the push-only strict env, the PR-only base fetch/env in `ci.yml`, and the strict env in `nightly-tests.yml`. Misses actual Actions execution. (existing)
- `gateArgsFromEnv(env, gitShow)` in `scripts/lib/plugin-boundary-env.mjs` (new): maps `PLUGIN_BOUNDARY_STRICT` / `PLUGIN_BOUNDARY_BASE` to gate args and reads the base allowlist through an injected `gitShow`, failing closed. It lets the wrapper's env wiring be tested without spawning vitest on the real tree. Catches the strict flag and the fail-closed base read. Misses the real `git` call.
- Real-tree wrapper on the repo: default mode green after seeding. The strict and debt-base paths are exercised with env set on tmp inputs, not by asserting red on the real tree. (existing pattern, new file)

## Risks / Trade-offs

- [Develop CI and the nightly go red on merge] → intended (D1). The nightly issue and watchdog fire until the debt is paid.
- [Some seeded hits are required by shipped specs: `ROUTE_TIERS` `/api/plugins/agent-teams/*` (agent-teams-ui-access), `dashboardPlugin` ids in `recommended-extensions.ts` (bundled-recommended-extensions), the core pi tool name `browser` (`packages/extension/src/browser-tool.ts`)] → they stay `fix`. Paying them down means follow-up changes that modify those specs (manifest-declared route tiers, catalog keyed differently, renaming the `browser` plugin), or a reviewed reclassification to `keep`.
- [In-flight plugin extractions add ids like `git`/`openspec`, and debt-only-shrinks forbids new `fix` rows] → those PRs must remove the hits or add reasoned `keep` rows. If one lands BEFORE this change, its hits are simply seeded.
- [Renaming or removing a plugin id turns its rows STALE] → the renaming PR deletes them in the same diff, so other PRs are unaffected after rebase.
- [New `keep` rows remain a bypass] → accepted by the user. Each needs a reason and is visible in review. Strict passes them by design, so reclassifying debt to `keep` turns strict green without code changes; review is the only guard.
- [A `pull_request` run executes the PR's own `ci.yml` and wrapper, so a PR could drop the env line] → inherent to PR workflows; such an edit is visible in review.
- [Extra `git fetch --depth=1` in the PR unit job] → one ref, seconds, only on shards that run the wrapper.
- [`packages/**/*.md`-only diffs (AGENTS.md rows, READMEs) still select the wrappers through the `packages/**` trigger] → accepted: about 5-15 s, and only `docs/`, `openspec/` and `.github/` are promised to skip.
- [Renaming a debt-bearing core file fails the PR (per-row debt)] → accepted price of blocking debt laundering.

## Migration Plan

1. Land the gate with the seeded allowlist (default mode green at merge).
2. The merge push runs strict → develop red. Follow-up changes pay down `fix` rows.
Rollback: drop the strict env lines in `ci.yml` / `nightly-tests.yml`; the ratchet and debt comparison keep working.
