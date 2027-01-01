# DOX — scripts/__tests__

Vitest tests for `scripts/*.mjs`. One row per file. Split out of `scripts/AGENTS.md` (byte cap). See change: move-subagents-to-plugin.

| File | Purpose |
|------|---------|
| `announce-release.test.mjs` | `announce-release.mjs` (#E7, #X11–#X16): stub `gh` on PATH logs argv, in-process HTTP stub as webhook counts requests; tag validation before gh, draft/prerelease/missing refused with 0 posts, unset secret skips, one POST with `allowed_mentions {parse: []}`, Discord 500 exits non-zero without leaking the token. See change: release-pipeline-followups-0-12. |
| `anti-slop-suite-contract.test.mjs` | Static L1 contract over `packages/anti-slop` skill suite + dashboard adapter. → see `anti-slop-suite-contract.test.mjs.AGENTS.md` |
| `assert-bundled-plugins-complete.test.mjs` | Vitest unit tests for packages/electron/scripts/assert-bun… → see `assert-bundled-plugins-complete.test.mjs.AGENTS.md` |
| `assert-bundled-server-plugin-load.test.mjs` | Tests for the bundled-server plugin-load gate: |
| `budget-assertions.test.mjs` | Tests for the blocking budget guard (incl. the whole-tree strict wrapper). → see `budget-assertions.test.mjs.AGENTS.md` |
| `budget-helper-wiring.test.mjs` | L-37 static contract: each D3 helper in `TARGETS` exists; blocking file + `.budget.` sibling both import it; neither re-declares a name it exports; `budgetOnly` lists budget files with no blocking caller. Rows: the 16 D3 named targets (servers, extension, client, scripts, agent-teams, untrusted-content-guard); implements design D3 / task 15.7. See change: migrate-budget-assertions |
| `budget-lane.test.mjs` | `check-budget-lane.mjs` wrapper + fixtures. → see `budget-lane.test.mjs.AGENTS.md` |
| `budget-scripts.test.mjs` | Group 12 fault checks: L-21 `childEnv` drops lane var, keeps `CI: ""`; child `vitest list` set has no budget file and equals lane-off set. See change: migrate-budget-assertions. |
| `budget-server-ao.test.mjs` | Static checks on the real tree, group 3 server `a`–`o` half (A-20/A-25): REWRITE cases hold no `Date.now()`/`performance.now()` bound and keep the discriminating outcome; every MOVE/SPLIT/COPY bound leaves the blocking file and reappears unchanged in its `*.budget.test.ts` sibling; no env gate in budget files. See change: migrate-budget-assertions |
| `budget-server-pz.test.mjs` | Static checks on the real tree, group 3 server `p`–`z` half: A-17 `PI_BENCH` gate dropped from moved benches; A-22 plugin-ws-route 1001 blocking + 1 s budget copy; A-25 REWRITE cases hold no elapsed upper bound. See change: migrate-budget-assertions |
| `budget-server-subdirs.test.mjs` | Static A-20 check, group 4: `fit-worker-pool-fallback.test.ts` holds no `HUNG` race/clock, asserts `settled`, no budget sibling (the no-allow-list check lives in `budget-assertions.test.mjs`, E58: no other test names the guard). See change: migrate-budget-assertions |
| `build-plugin-client.test.mjs` | Pure `rewriteManifest`/`lazyModulesOf`; flows+subagents manifests carry `hostApi ^2.7.0`, `clientBundle`, `clientStyles`, `files` has `dist/client/`, workspace modules stay `./src/client/`. See change: externalize-flows-and-subagents (6.1). |
| `build-runtime-canary.test.mjs` | Builds canary + variants via SDK preset; artifact shape (#E95). → see `build-runtime-canary.mjs.AGENTS.md` |
| `check-golden-immutability.test.mjs` | test-plan #B36 (task 1.14): tmp git repo, planted commits (a) unlisted golden change → exit 1 naming id, (b) listed reason 3 → 0, (c) helper edit, (d) corpus edit, (e) reason 5 → 1; new id ok, removed id fails, first creation ok, bad base → 2. See change: extract-roles-from-core. |
| `check-kb-dist-fresh.test.mjs` | C1 (fix-kb-eval-measurement-integrity): fault-injection vi… → see `check-kb-dist-fresh.test.mjs.AGENTS.md` |
| `check-mockups.test.mjs` | → `__tests__/check-mockups.test.mjs.AGENTS.md` |
| `check-pi-settings-paths.test.mjs` | Drives `absoluteSourceViolations`, `emptyFilterViolations` and `main` directly… → see `check-pi-settings-paths.test.mjs.AGENTS.md` |
| `check-flows-boundary.test.mjs` | `check-flows-boundary.mjs` on tmp trees (#X7): each planted shape fails with file:line, plugin packages/tests/generated exempt, comments pass, reasoned allowlist row passes, stale row reported, empty reason = exit 2, real tree clean. See change: externalize-flows-and-subagents. |
| `check-plugin-boundary.test.mjs` | `check-plugin-boundary.mjs` CLI on tmp `packages/*` trees (test-plan #E1–#E8); slow tier. Real-tree blocks moved out… → see `check-plugin-boundary.test.mjs.AGENTS.md` |
| `check-plugin-boundary-literals.test.mjs` | Gate CLI on tmp trees, concurrent async spawns (<10 s, #P2): plugin-literal forms (#E1–#E8), unique ids (#E9), counted `pluginLiteralRows` + validation (#E10–#E13), edge dispositions (#E16–#E17), `--strict` (#E14–#E15), `--debt-base` (#E18–#E19, #X2). Trigger-only. See change: enforce-plugin-boundary-in-ci. |
| `check-plugin-boundary-roles.test.mjs` | A12: role-vocabulary gate on tmp trees — clean tree with the 4 D6 keeps exit 0; plants (a) core import of roles plugin, (b) `role_set` in `shared/src/ws-message-tiers.ts`, (c) 5th keep row → exit ≠0 naming the file; (d) deleted unrelated keep row leaves role-vocab lines unchanged; identifier/ref/channel forms fail; copy, namespace guards, plugin routes, tests, plugin source pass; STALE row. Real tree: `roleVocabRows` = the 4 D6 rows. See change: extract-roles-from-core (8.8). |
| `check-subagent-boundary.test.mjs` | `check-subagent-boundary.mjs` CLI on tmp trees (#E39: `subagent_*` case, prose, SUBAGENTSTATE, allowlisted… → see `check-subagent-boundary.test.mjs.AGENTS.md` |
| `client-sinks.test.mjs` | `check-client-sinks.mjs` tests. See change: harden-client-sinks. |
| `discord-release-announce.test.mjs` | → see `discord-release-announce.test.mjs.AGENTS.md` |
| `e2e-canary-seed.test.mjs` | → see `e2e-canary-seed.test.mjs.AGENTS.md` |
| `encoded-cwd-oneliner.test.mjs` | #E10 shell one-liner = `encodeFolderPath`. See change: add-session-ui-deep-links-for-agents. |
| `host-api-surface.test.mjs` | Bump-rule table for `host-api-surface.mjs` (#E29), committed snapshot is current, accent-token expansion, unexpanded … Pins snapshot 3.2.0. See change: extract-roles-from-core. Pins snapshot 3.5.0. See change: add-app-bar-status-slot. |
| `biome-undeclared-dependencies.test.mjs` | Guardrails for the `noUndeclaredDependencies` config in `biome.json`. → see `biome-undeclared-dependencies.test.mjs.AGENTS.md` |
| `claude-plugin-ensure-dashboard.test.mjs` | Behaviour tests for `ensure-dashboard.sh` (test-plan E3–E34, P1, X1–X10): |
| `claude-plugin-ensure-dashboard.budget.test.mjs` | Budget lane: P1 up dashboard reported within 5 s (script + `--check`), moved whole (M-scripts-01). See change: migrate-budget-assertions. |
| `claude-plugin-publish-contract.test.mjs` | Static contract over `publish.yml`. `publish` preflight re… → see `claude-plugin-publish-contract.test.mjs.AGENTS.md` |
| `claude-plugin-parity.test.mjs` | → see `claude-plugin-parity.test.mjs.AGENTS.md` |
| `claude-plugin-structure.test.mjs` | → see `claude-plugin-structure.test.mjs.AGENTS.md` |
| `claude-plugin-version.test.mjs` | `plugin.json` = root version (E40), `sync-versions.js` stamping idempotent (E41), `release-cut` stages + verifies it (E42). |
| `claude-plugin-zip.test.mjs` | Release zip layout (E44) and version gate (E45) for `build-claude-plugin-zip.mjs`. |
| `codeql-local-cli.test.mjs` | `codeql-local.mjs` end to end against a fake `CODEQL_BIN`… → see `codeql-local-cli.test.mjs.AGENTS.md` |
| `codeql-local-cli.budget.test.mjs` | Budget lane: #P1 400-entry `--check-baseline-diff` static and < 2 s (B-scripts-05 split). See change: migrate-budget-assertions. |
| `codeql-local-real.test.mjs` | `codeql-local.mjs` against the REAL CodeQL CLI on tiny repos (#E4, #E18, #X6). → see `codeql-local-real.test.mjs.AGENTS.md` |
| `codeql-local-mirror.test.mjs` | → `__tests__/codeql-local-mirror.test.mjs.AGENTS.md` |
| `codeql-local.test.mjs` | Pure decision logic of `codeql-local.mjs` (#E14, #E15, #E17… → see `codeql-local.test.mjs.AGENTS.md` |
| `codeql-local.budget.test.mjs` | Budget lane: #P1 `baselineGrowth` 400 entries/50 changed < 2 s, moved whole (B-scripts-08). See change: migrate-budget-assertions. |
| `coverage-config.test.mjs` | Coverage config shape; `coverage-unloaded` fixture stays unloaded (E29-E31). See change: triage-browser-e2e-offbox-poison. |
| `coverage-report.test.mjs` | Live coverage runs; E2 scoped to `fixtures/coverage-unloaded`. See change: triage-browser-e2e-offbox-poison. |
| `coverage-report.budget.test.mjs` | Budget lane: E2 scoped `test:coverage` run inside `SCOPED_RUN_TIMEOUT_MS`; no `RUN_CI_SCENARIOS` gate (B-scripts-09 split); runner in `helpers/coverage-report-run.mjs`. See change: migrate-budget-assertions. |
| `client-isolate-gate.test.mjs` | Client isolate gate. Also E22 (keycloak dep dropped) and E… → see `client-isolate-gate.test.mjs.AGENTS.md` |
| `client-isolate-gate.budget.test.mjs` | Budget lane: P2 median wall ≤ `ISOLATED_BASELINE_MS`; `adopted` picks the case, no skipIf/CI gate; child env drops lane var. See change: migrate-budget-assertions. |
| `e2e-fixture-import.test.mjs` | Guard tests for `check-e2e-fixture-import.mjs` (E6/E7, trust-write lint E21/E22). See change: triage-browser-e2e-offbox-poison. |
| `e2e-reap-core.test.mjs` | L1 for `tests/e2e/reap-core.ts` (reap, refusal verdict, trust isolation E8-E18, X5-X16). See change: triage-browser-e2e-offbox-poison. |
| `e2e-trust-seed.test.mjs` | Runs the `test-entrypoint.sh` config-seed program verbatim (E23-E25). See change: triage-browser-e2e-offbox-poison. |
| `fixtures/coverage-unloaded/` | Fixture: one source file no test imports + no-op test + pinned config (scoped E2). See change: triage-browser-e2e-offbox-poison. |
| `dependency-declarations.test.mjs` | Set-based manifest guarantees. → see `dependency-declarations.test.mjs.AGENTS.md` |
| `dependency-declarations.budget.test.mjs` | Checker runtime budget. → see `dependency-declarations.budget.test.mjs.AGENTS.md` |
| `fixtures/codeql-harness.mjs` | Test harness for `codeql-local.mjs`: temp git repos, per-ca… → see `fixtures/codeql-harness.mjs.AGENTS.md` |
| `fixtures/codeql-resolve-extensions.json` | → `__tests__/fixtures/codeql-resolve-extensions.json.AGENTS.md` |
| `fixtures/coverage-failing/` | Red coverage fixture. |
| `fixtures/fake-codeql.mjs` | Fake `codeql` (`CODEQL_BIN` seam). Plan from `$FAKE_CODEQL… → see `fixtures/fake-codeql.mjs.AGENTS.md` |
| `fixtures/fake-gh.mjs` | Fake `gh` (`PI_CODEQL_GH_BIN` seam), driven by `$FAKE_GH_PLAN`. See change: codeql-model-pack-and-mirror. |
| `fixtures/gh-code-scanning-alert.json` | Recorded real `gh api …/code-scanning/alerts/464` (trimmed); base of `ghAlert()`. See change: codeql-model-pack-and-mirror. |
| `fixtures/mutation-journal-child.mjs` | Child-process fixture for the mutation-journal crash-safety tests. → see `fixtures/mutation-journal-child.mjs.AGENTS.md` |
| `fixtures/npm-view-stub.mjs` | Gate CLI npm-view stub. → see `fixtures/npm-view-stub.mjs.AGENTS.md` |
| `helpers/ensure-dashboard-harness.mjs` | `makeCtx()` sandbox for the bootstrap tests: temp HOME, logging stub executables, fixture/pid helpers, async `run()`. |
| `helpers/vitest-json.mjs` | `vitestJson(args, env)`: child `vitest run --reporter=json` through `--outputFile` (Vitest 5 prints no JSON) → `{ status, report }`. See change: upgrade-build-toolchain. |
| `helpers/build-test-index.mjs` | `buildIndex()` builds the affected-test index of the real tree in a child node; returns `{ index, wallMs }`. See change: migrate-budget-assertions. `buildIndex(root)` takes a fixture root. See change: upgrade-build-toolchain. |
| `helpers/client-run.mjs` | Client isolate gate runner: `REPO_ROOT`, `config`, `adopted`, `ISOLATED_BASELINE_MS`, `childEnv` (drops lane var, `CI: ""`), `runClient`. See change: migrate-budget-assertions. |
| `helpers/coverage-report-run.mjs` | Shared constants + `runCoverage` for live `test:coverage` scenarios (blocking + budget copy). See change: migrate-budget-assertions. |
| `helpers/fixture-dashboard-server.mjs` | Standalone fixture `/api/health` server (modes dashboard/wrong-pid/no-pid/recovery/foreign-html/hung). |
| `helpers/spec-collateral-fixtures.mjs` | `spec`, `run`, `SCRIPT`, `createFixtureStore()` for the `spec-collateral.mjs` wrapper CLI budget test (blocking cases moved to `packages/openspec-pipeline`). See change: migrate-budget-assertions. |
| `make-removal-tree.test.mjs` | `make-removal-tree.mjs`: pure transforms (`dropClientDeps`, `dropBundledPlugins`, `dropAllowlistRows`, `dropPublishEntries`) + a copy-only real run (no lockfile/registry/git) yields a tree without either plugin package. See change: externalize-flows-and-subagents (task 5.7). |
| `merge-latest-yml.test.mjs` | `merge-latest-yml.py`: macOS U6 gate + golden (E4), Windows x64-first merge (E1–E5), `--verify` (E6, X1–X9)… → see `merge-latest-yml.test.mjs.AGENTS.md` |
| `qa-pack-fixture-plugin.test.mjs` | Tests `qa/scripts/pack-fixture-plugin.mjs`. |
| `qa-dist-only-scripts.test.mjs` | Guards QA 47–51, #E103. → `__tests__/qa-dist-only-scripts.test.mjs.AGENTS.md` |
| `seed-settings-compaction.test.mjs` | Unit tests for the e2e-only `compaction.keepRecentTokens`… → see `seed-settings-compaction.test.mjs.AGENTS.md` |
| `nightly-report.test.mjs` | Nightly report (X9–X11). → see `nightly-report.test.mjs.AGENTS.md` |
| `shared-heavy-files.test.mjs` | Heavy shared groups. |
| `select-affected-tests.test.mjs` | Selector layers (E1–E27) → see `select-affected-tests.test.mjs.AGENTS.md` |
| `select-affected-tests-cli.test.mjs` | Selector CLI (X2–X8) → see `select-affected-tests-cli.test.mjs.AGENTS.md` |
| `select-affected-tests-graph.test.mjs` | Real-tree graph build (X1, P1). → see `select-affected-tests-graph.test.mjs.AGENTS.md` |
| `select-affected-tests-graph.budget.test.mjs` | Budget lane: P1 graph build < 90 s via `helpers/build-test-index.mjs`, moved whole (B-scripts-13). See change: migrate-budget-assertions. |
| `slow-tier-args.test.mjs` | `slow-tier-args.mjs` over fixture workspaces (E1–E7, X1). → see `slow-tier-args.test.mjs.AGENTS.md` |
| `slow-tier-lane.test.mjs` | Real-tree lane collection (E8, E9), switch-assignment scan (E11, E12), `check-slow-tier-lane.mjs` fixtures (E22–E24, E26, X4). → see `slow-tier-lane.test.mjs.AGENTS.md` |
| `test-selection-data.test.mjs` | Selection data contract (E29). → see `test-selection-data.test.mjs.AGENTS.md` |
| `fixed-tick-waits.test.mjs` | Guard tests + vitest wrapper for `check-fixed-tick-waits.m… → see `fixed-tick-waits.test.mjs.AGENTS.md` |
| `fixed-tick-waits.budget.test.mjs` | Budget lane: P3 analyser over client suite < 2 s, moved whole (B-scripts-10). See change: migrate-budget-assertions. |
| `jiti-cjs-transpile-safety.test.mjs` | Repo gate: jiti CJS transpile safety. → see `jiti-cjs-transpile-safety.test.mjs.AGENTS.md` |
| `loader-neutral-source.test.mjs` | Loader-neutral gate tests E23–E28 + repo HEAD clean. See change: fix-appimage-cold-boot-latency. |
| `kb-packaging.test.mjs` | C2 (fix-kb-eval-measurement-integrity, ci-level behind RUN_CI_SCENARIOS=1)… → see `kb-packaging.test.mjs.AGENTS.md` |
| `knip-config.test.mjs` | Entry-point rooting for the dead-code oracle (test-plan #G1, #G2, #G4, #D1, #P2). → see `knip-config.test.mjs.AGENTS.md` |
| `knip-harness.test.mjs` | Docker-harness reproducibility for the dead-code oracle (test-plan #H1). → see `knip-harness.test.mjs.AGENTS.md` |
| `lint-harness-scoping.test.mjs` | Guards that repo-wide lint harnesses judge git-tracked SOU… → see `lint-harness-scoping.test.mjs.AGENTS.md` |
| `knip-ratchet.test.mjs` | Per-class dead-code ratchet (test-plan #R1-#R6). Load-beari… → see `knip-ratchet.test.mjs.AGENTS.md` |
| `tsc7-context-manager.test.mjs` | `tsc7-context-manager.mjs` fails closed: missing alias, panic, SIGKILL, diagnostic without location → exit 1, no `ok`; only foreign diagnostics → ok. Stand-in compiler in temp tree. See change: upgrade-typescript-7. |
| `tsc7-wrapper.test.mjs` | E1–E6, E8, E9, E11: wrapper runs TS 7 from any cwd, fo… → see `tsc7-wrapper.test.mjs.AGENTS.md` |
| `verify-release-deps-keyring-floor.test.mjs` | E87 `@napi-rs/keyring` floor. → see `verify-release-deps-keyring-floor.test.mjs.AGENTS.md` |
| `z-layer-lint.test.mjs` | Overlay z-index ratchet tests (test-plan #E4/#E5): `extractRawZ` matches raw… → see `z-layer-lint.test.mjs.AGENTS.md` |
| `knip-scan.test.mjs` | Live Knip scan assertions. → see `knip-scan.test.mjs.AGENTS.md` |
| `knip-scan.budget.test.mjs` | Knip scan time budget. → see `knip-scan.budget.test.mjs.AGENTS.md` |
| `mutation-journal.test.mjs` | Vitest crash-safety tests for the mutation-harness journal (test-plan #E1-#E8, #X1-#X13). → see `mutation-journal.test.mjs.AGENTS.md` |
| `nightly-verdaccio-publish-standalone.budget.test.mjs` | Real-run test. → see `nightly-verdaccio-publish-standalone.budget.test.mjs.AGENTS.md` |
| `nightly-verdaccio-publish.test.mjs` | Vitest unit tests for scripts/nightly-verdaccio-publish.mj… → see `nightly-verdaccio-publish.test.mjs.AGENTS.md` |
| `qa-smoke-guards.test.mjs` | Fault-injects the clean-prefix QA smoke (`qa/tests/35-plugin-install-load.sh`) by stubbing… → see `qa-smoke-guards.test.mjs.AGENTS.md` |
| `prune-memory-backups.test.mjs` | Pins `planPrune` selection + `prune` IO for the hermes store trim. → see `prune-memory-backups.test.mjs.AGENTS.md` |
| `publish-win-metadata-steps.test.mjs` | Runs the two Windows `run:` blocks extracted from `publish.yml` `github-release` under bash >= 4 + `set -euo pipefail`: no Windows artifacts → both exit 0 (#E8); x64+arm64 legs → one `latest.yml` left, verify exit 0 (#E9). bash>=4/pyyaml required under CI, skip locally. Fixture goldens: `fixtures/merge-latest-yml/mac-golden/`. See change: release-pipeline-followups-0-12. |
| `rebuild-scripts-gate.test.mjs` | X5 fault injection: `rebuild-restart.sh` + `rebuild-and-restart.sh` run the se… → see `rebuild-scripts-gate.test.mjs.AGENTS.md` |
| `repair-meta-source.test.mjs` | Vitest unit tests for repair-meta-source.mjs. Asserts source:"dashboard" → cleaned (o… → see `repair-meta-source.test.mjs.AGENTS.md` |
| `review-changes-parser.test.mjs` | Vitest unit tests for parseFindings + splitFindings (.pi/s… → see `review-changes-parser.test.mjs.AGENTS.md` |
| `settings-kit-guard.test.mjs` | Settings-kit ratchet tests: per-kind counts + negatives (#… → see `settings-kit-guard.test.mjs.AGENTS.md` |
| `severity-literal-guard.test.mjs` | Static guard: no raw `red-<NN(N)>` Tailwind literal (2- or… → see `severity-literal-guard.test.mjs.AGENTS.md` |
| `skill-frontmatter.test.mjs` | Vitest guard over every repo `**/SKILL.md` (skips node_modules/dist/worktrees). → see `skill-frontmatter.test.mjs.AGENTS.md` |
| `spec-collateral.budget.test.mjs` | Budget lane: P2 700 specs × 8 reqs CLI < 10 s, moved whole (B-scripts-14). See change: migrate-budget-assertions. |
| `sync-served-client.test.mjs` | E15/E16/X3/X4: the `sync-served-client.mjs` outcome table… → see `sync-served-client.test.mjs.AGENTS.md` |
| `verify-release-deps-client-build-deps.test.mjs` | Vitest tests for the E7 client build-dep rules… → see `verify-release-deps-client-build-deps.test.mjs.AGENTS.md` |
| `theme-token-guard.test.mjs` | Scan/ratchet/bootstrap tests for all three guard arms. → see `theme-token-guard.test.mjs.AGENTS.md` |
| `harness-audit-armed.test.mjs` | → `__tests__/harness-audit-armed.test.mjs.AGENTS.md` |
| `harness-recorder-helpers.mjs` | Shared docker stub + sandbox for the harness recorder tests (not a test file). See change: add-missing-ci-legs. |
| `site-drift-decision.test.mjs` | → `__tests__/site-drift-decision.test.mjs.AGENTS.md` |
| `test-down-recorder.test.mjs` | `test-down.sh` teardown marker, ≤10 s destroy wait, dead/absent recorder (stub docker). See change: add-missing-ci-legs. |
| `test-up-recorder.test.mjs` | `test-up.sh` lifecycle recorder: state fields, events path, ordering, re-up idempotence, best-effort faults. See change: add-missing-ci-legs. |
| `test-up-oversubscribe-guard.test.mjs` | Vitest tests for the co-resident harness oversubscription… → see `test-up-oversubscribe-guard.test.mjs.AGENTS.md` |
| `test-up-port-derivation.test.mjs` | Vitest tests for parallel-worktree test-harness port/project derivation. → see `test-up-port-derivation.test.mjs.AGENTS.md` |
| `verify-published-imports.test.mjs` | Tests for `verify-published-imports.mjs`. Fixtures built i… → see `verify-published-imports.test.mjs.AGENTS.md` |
| `plugin-boundary-real-tree.test.mjs` | Real-tree plugin-boundary wrapper: ONE gate spawn with `gateArgsFromEnv(process.env)` (`PLUGIN_BOUNDARY_STRICT=1` → `--strict`, intended red while `fix` debt remains; `PLUGIN_BOUNDARY_BASE` → `--debt-base`, fails closed). Holds the moved #E9 row ratchet, E46 flow-literal, X6 blocks + #E20–#E22, #X1. Trigger-only, <15 s (#P1). See change: enforce-plugin-boundary-in-ci. Row ratchet counts +4 roles integration-keep test rows (`rolesRows`); see change: extract-roles-from-core. |
| `patch-vendor-specifiers.test.mjs` | Tests for `patch-vendor-specifiers.mjs` (E6: 4-specifier re… → see `patch-vendor-specifiers.test.mjs.AGENTS.md` |
| `root-packaging.test.mjs` | ci-level root tarball exclusion check (E14/E15). → see `root-packaging.test.mjs.AGENTS.md` |
| `release-lock.test.mjs` | Tests for release-lock rebase/audit/fetch/lint + post-bundle assertion (E1–E12, E18, E19, X1, X2). See change: pin-electron-bundle-dependency-tree. |
| `runtime-release.test.mjs` | Runtime release tests. → see `runtime-release.test.mjs.AGENTS.md` |
| `refresh-vendor.test.mjs` | Tests for `refresh-vendor.mjs` (X3: an unfaithful stubbed… → see `refresh-vendor.test.mjs.AGENTS.md` |
| `tix-api-format-packaging.test.mjs` | ci-level (RUN_CI_SCENARIOS=1). Real pack + install of `@blackbelt-technology/tix-api` into scratch dir: schema paths, plain-node import, tarball content, no kb dep, templates. See change: add-ticket-common-format. |
| `tix-packaging.test.mjs` | ci-level (RUN_CI_SCENARIOS=1). Packs + installs `tix-api` and `tix`: tarball content, one shared API copy of the same version, schema path, `.bin/tix` run. See change: ticket-handler-cli. |
| `vendor-specifiers.test.mjs` | Tests for `check-vendor-specifiers.mjs` (E1/E2/X4: the patched tree passes non-vacuously;… → see `vendor-specifiers.test.mjs.AGENTS.md` |
| `verify-plugin-install-load.test.mjs` | Tests for `verify-plugin-install-load.mjs` (E8 scope filter always; |
| `verify-docker-plugin-load.test.mjs` | Tests for `verify-docker-plugin-load.mjs` (X12): harness-s… → see `verify-docker-plugin-load.test.mjs.AGENTS.md` |
| `vitest-workers.test.mjs` | Guard over the vitest worker consolidation (test-plan E15-… → see `vitest-workers.test.mjs.AGENTS.md` |
| `machine-load.test.mjs` | Overload limits, parsers (E1-E4). See change: prevent-flaky-tests. |
| `test-run.test.mjs` | Runner: load lines, exit codes, signals (E5-E7, X1-X5). See change: prevent-flaky-tests. |
| `test-gate.test.mjs` | Slot + calm wait (E11-E15, X6-X9). See change: prevent-flaky-tests. |
| `test-report-switch.test.mjs` | Reports, retry, console reporter per env (E8). See change: prevent-flaky-tests. Agent sessions: `minimal` (Vitest 5). See change: upgrade-build-toolchain. |
| `check-result-records.test.mjs` | Rerun records + stress in `ci-result` (E20, E21, E29, X13). See change: prevent-flaky-tests. |
| `vitest-retry-record.test.mjs` | JSON report of a retried pass keeps `failureMessages`; the jq filter in `docs/code-quality.md` selects only it (#E6). See change: upgrade-build-toolchain. |
| `vitest-outside-errors.test.mjs` | Reporter on real vitest (X12). See change: prevent-flaky-tests. |
| `stress-tests.test.mjs` | Stress check with stub npm (E23-E28, X14-X17). See change: prevent-flaky-tests. |
| `stable-tests-pointers.test.mjs` | Instructions name `stable-tests` (E35). See change: prevent-flaky-tests. |
| `helpers/test-runs.mjs` | Clean env, free port, `until`, stubborn process tree. See change: prevent-flaky-tests. |
