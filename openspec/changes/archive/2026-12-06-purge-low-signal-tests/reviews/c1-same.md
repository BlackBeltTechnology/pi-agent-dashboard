# Doubt-driven review — openspec/changes/purge-low-signal-tests (c1)

## Findings

1. **blocker** — The selector stops seeing slow-tier files, so the nightly (and an edited file on its PR) never runs them.
   - Evidence: the selector builds its test index from `createVitest(...).globTestSpecifications()` over the root config and the real-process config (`scripts/test-selection/graph.mjs:141-168`). That glob honours each project's `test.exclude`. The select steps set no `RUN_SLOW_TESTS`: `ci.yml:64-80` has `env` = EVENT/BASE_REF/BEFORE/FULL_LABEL only, and `nightly-tests.yml:49-51` runs `--full`. Design D4 sets the switch only on the unit-shard steps, publish and `test:slow`, and the ADDED spec forbids every other setter ("No other script, config or workflow ... SHALL set `RUN_SLOW_TESTS`"). So the index has no slow-tier entries, and `decide.mjs:236-238` builds full mode from `allTests = Object.keys(index.tests)` (`decide.mjs:162`).
   - Effect: the nightly selects no slow-tier file. `verify-executed` only checks assigned files, so the nightly passes silently. The spec scenarios "The nightly runs every slow-tier file" and "An edited slow-tier file runs on its PR" cannot hold. This contradicts `openspec/specs/nightly-verification/spec.md:195` ("every slow-tier test included"), `affected-test-selection/spec.md:9` (collect from the root config) and CONTRACT §1 and §4. The budget lane avoided the same trap by scanning `git ls-files` by filename and "never from the vitest index" (`scripts/select-affected-tests.mjs:93`). Design D5's check cannot catch this, because it only inspects `vitest list` with and without the switch.
   - Fix: make the selector collect slow-tier files. Two options: set `process.env.RUN_SLOW_TESTS = "1"` inside `buildTestIndex` before `createVitest`, or set it on both select steps. Amend the "Only CI shards, the release gate and test:slow set RUN_SLOW_TESTS" requirement to allow the selector, and amend affected-test-selection R1 ("SHALL set RUN_SLOW_TESTS", mirroring the RUN_BUDGET_TESTS sentence). Add a selector test: full mode over a fixture with a slow-tier entry selects it. Add a D5 clause: `select-affected-tests --full` lists every manifest entry.

2. **major** — D57 `tests/e2e/terminal.spec.ts` and D78 `tests/e2e/tool-created-files.spec.ts` are #683-quarantined tests, not dead tests.
   - Evidence: `test.fixme(true, ".../issues/683")` at `terminal.spec.ts:14` and `tool-created-files.spec.ts:32`. `docs/faq.md:4882-4915` lists `terminal` in the "misc UI" quarantine cluster with an owner change and an unquarantine rule. `tests/e2e/origin-gate.spec.ts.AGENTS.md:3` relies on `terminal.spec.ts` as the inline-terminal path. The verifier's "DEAD" label ignores that these files are the parked regression tests for the #683 backlog. Deleting them is a flake-triage decision, which the CONTRACT lists as a non-goal.
   - Fix: drop D57 and D78 from the D list. Optionally add a D3-style exclusion: "`test.fixme` quarantined under a tracked issue".

3. **major** — Deleting D06 leaves `BoardStatePill` exported but unused, which the nightly Knip ratchet will flag.
   - Evidence: the only importer of `BoardStatePill` outside its definition is D06 (`packages/client/src/components/__tests__/OpenSpecBoardStatePill.test.tsx:9`). Its definition is `export function BoardStatePill` at `packages/client/src/components/openspec/OpenSpecBoardView.tsx:202`, and its only other use is internal (`:776`). The nightly runs `knip-ratchet.mjs` per class baseline (`.github/workflows/nightly.yml:149-181`, `openspec/specs/dead-code-detection/spec.md:76`). My scan only covered relative named imports, so other D files that are sole importers of an export are `unverified`.
   - Fix: add a task to run `node scripts/knip-ratchet.mjs` after the deletions. Then either un-export the orphaned symbols (a minimal production edit, which must be listed in the proposal) or drop those rows.

4. **major** — The L1 coverage that two e2e specs rely on disappears, and the spec comments would claim coverage that no longer exists.
   - Evidence: `tests/e2e/subagent-inspector.spec.ts:150-155` says F4 (sibling frames pass 1:1, no throttle counter) "is now L1-owned in ... bridge-queue-update-forward.test.ts" (D11). The L3 version was removed as unconstructible. D11 imports only vitest (`packages/extension/src/__tests__/bridge-queue-update-forward.test.ts:8`), so its coverage was already illusory. After deletion, F4 has no test and the pointer is false. `tests/e2e/action-menu-tones.spec.ts:6` similarly assigns tone logic to D08, which does render the real `SessionActionsMenu` (`SessionActionsMenu.tones.test.tsx:10`). CONTRACT §2 requires no loss of unique coverage.
   - Fix: keep D08, or record that the e2e test covers it fully. For D11, record F4 as an uncovered gap in `inventory.md` and fix the pointer comment. Task 3.5 does not say what to do with "X owns this" comments.

5. **major** — Design D4 contradicts itself about the tag gate.
   - Evidence: in `design.md`, D4 says "Nowhere else. `test:parallel`, `test`, the tag gate, ... leave it unset". The same D4 also sets `RUN_SLOW_TESTS=1` on `publish.yml` `ci-checks` `pnpm test`, which is the tag gate (`.github/workflows/publish.yml:89-127`; `docs/release-process.md:121,125`). Context also says "The tag gate runs `npm test`."
   - Fix: replace "the tag gate" with "local `npm test`" in the D4 "Nowhere else" sentence.

6. **minor** — The enumerated=false fallback runs the whole slow tier on PR CI once the step-level switch is set.
   - Evidence: `ci.yml:305-313`. The step runs `pnpm run test:parallel --shard=N/4` over everything when `enumerated != true`. With step-level `env: RUN_SLOW_TESTS: "1"`, every slow-tier file runs there. D4's rationale, "the selector already decided", is false in that branch. The `ci:full` label and `workflow_dispatch` (`ci.yml:71-75`) likewise run the full tier on a PR. That is pre-existing behaviour, but it is not stated.
   - Fix: export the switch only inside the `enumerated == true` branch (`RUN_SLOW_TESTS=1 pnpm run test:parallel "${FILES[@]}"`), or document the exception. Apply the same treatment to `nightly-tests.yml:96-104`, where the full tier is intended.

7. **minor** — Configs with no `exclude` would lose `configDefaults.exclude` when the spread is added.
   - Evidence: `packages/deck3d/vitest.config.ts:11`, `packages/kb/vitest.config.ts:6` and `packages/craft-apps/vitest.config.ts:7` set only `include`. Setting `exclude` replaces the defaults, as `packages/server/vitest.config.ts:14-16` notes. Task 1.2 says to keep `configDefaults.exclude`; task 2.3 does not.
   - Fix: make task 2.3 say "`exclude: [...configDefaults.exclude, ...slowTierExclude(dir)]`".

8. **minor** — The proposal's capability summary and the spec delta disagree.
   - Evidence: `proposal.md` "Modified Capabilities" names 3 ADDED requirements. `specs/parallel-test-execution/spec.md` has 4; "Only CI shards, the release gate and `test:slow` set `RUN_SLOW_TESTS`" is missing from the proposal.
   - Fix: list all four.

9. **minor** — The owner asked for "the 152 high-confidence DELETE files"; the artifact deletes 78 and the proposal does not reconcile the numbers.
   - Evidence: `proposal.md` "Delete 78 verified" vs the parent instruction. The arithmetic only appears implicitly in `inventory.md:5-12`: 152 − 20 − 14 − 10 = 108 verified; 108 − 24 rejected = 84 confirmed; 84 − 6 = 78.
   - Fix: state the 152 → 78 funnel in the proposal's Why/What section so the owner sees the cut.

10. **minor** — `test:coverage` and `test:watch` silently lose the slow tier.
    - Evidence: `package.json:73,75` use the root config with no switch. Coverage numbers for the server and scripts paths reached only by slow files will drop. Neither the proposal nor the design mentions it.
    - Fix: say so in Impact, or set the switch in `test:coverage`. The latter conflicts with the "no other setter" spec clause; pick one.

11. **minor** — Live references outside `docs/` that the impact list omits.
    - Evidence:
      - `scripts/commit-windows-parity.sh:119,136` names D14 and D66 (a one-shot staging script; `git add` of a missing path fails under `set -e`).
      - Exemplar pointers: `packages/bus-client/src/__tests__/spawn-correlation.test.ts:3` (D34), `packages/extension/src/__tests__/pi-dashboard-skill-spawn-docs.test.ts:4` (D21), `packages/extension/src/__tests__/custom-entry-forward.test.ts:14` (D11), `packages/extension/src/__tests__/bridge-no-queue-mutation.test.ts:40` (D48), `packages/kb-extension/src/__tests__/adoc-dispatch.test.ts:5` (D51).
      - `tests/e2e/changed-on-disk-content-gate.spec.ts:17` and `tests/e2e/editor-pane.spec.ts:124` (D78).
      - `docs/faq.md:4066` (D58).
    - D6's stop rule covers only "loads as fixture". Task 3.5 forbids nothing, but D6 says "do not edit the other test".
    - Fix: say explicitly that comment-only pointers get edited. Decide whether to edit or leave the historical script.

12. **nit** — Line citations drift.
    - Evidence: the slow-tier block is at `decide.mjs:235-247`; the design cites 235-244. The `npm test` script is at `package.json:71`, which matches.
    - Fix: refresh the citation.

## Candidate list (/tmp/pls-c1.md)

T1:
1. ci-cd-pipeline "Release-gate runs lint+test+build…": **unaffected (verified)**. Task 1.4 sets the switch on `publish.yml` `ci-checks` (`publish.yml:126-127`). `publish-workflow-contract.test.ts:554` only checks `toContain("run: pnpm test || …")`, which a step `env:` does not break. D4's wording contradiction is finding 5.
2. nightly-verification "A scheduled nightly SHALL run the full unit suite": **contradicted** (finding 1; `nightly-verification/spec.md:195`).
3. agent-control-rendering (DocScribe): **unaffected (verified)**. Only the identifier matched.
4. kb-dox-tree "Drift lint": **unaffected (verified)**, provided task 3.4 removes the rows and sidecars (e.g. `tests/e2e/AGENTS.md:302,306` point at sidecars of D57 and D78).
5. dead-code-detection "Whole-graph Knip scan": **contradicted**. The nightly ratchet gains an unused export (finding 3).
6–10. debugging-skills, openspec-discipline-wiring, plan-proposal-orchestrator, ship-it-orchestrator, skill-atlas (`doubt-driven-review`): **unaffected (verified)**. Only the identifier matched.

T2:
1. parallel-test-execution "CI-only single retry for the real-process phase": **unaffected (verified)**. No S row is in `REAL_PROCESS_TESTS`; I checked every S path against `packages/server/vitest.real-process-files.ts`.
2. affected-test-selection "Selection is computed from a base ref … shard assignments": **contradicted**. Slow-tier files vanish from the index (finding 1; `affected-test-selection/spec.md:9`).
3. "A blocking lane check refuses a budget file outside the budget lane": **unaffected (verified)**. No S or D path is a budget file or appears in `migrate-budget-assertions/inventory.md` (basename scan).
4. "Budget test files run only in the nightly budget lane": **unaffected (verified)**.
5. "Packaging scenarios run on every diff that is not OpenSpec-only": **unaffected (verified)**. No S file reads `RUN_CI_SCENARIOS`. The nightly `test:ci-scenarios` runs the whole scripts project (`nightly-tests.yml:171`), and the slow scripts files it no longer runs are not assigned there, so `verify-executed` is unaffected.
6. "A budget-assertion guard reports budget assertions in blocking lanes": **unaffected (verified)**.
7. "Real-process tests run in a dedicated low-concurrency phase": **unaffected (verified)**.
8. "The budget guard runs warn-only in PR CI": **unaffected (verified)**.

## Concrete checks requested

- **Vitest 4 exclude with project-relative plain paths.** The D2 assumption holds. Vitest 4.1.11 runs `globFiles` with `glob(include, { cwd, ignore: exclude })`, where cwd is the project dir (`node_modules/vitest/dist/chunks/cli-api.CnMVyzaz.js:10893-10902`). Precedent: `REAL_PROCESS_TESTS` uses `"src/__tests__/…"` (`packages/server/vitest.real-process-files.ts:21`). A CLI file filter cannot re-include an excluded file, so shards do need the switch.
- **How `npm test` / `test:parallel` / root projects compose.** `test` = boundary checks && `test:parallel` (root `vitest run` over `test.projects`, `vitest.config.ts:56-177`) && `test:real-process` (`package.json:71-74`). Each project dir resolves its own `vitest.config.ts`.
- **RUN_SLOW_TESTS on shard steps.** It does not reduce to "the selector decides". The selector never sees the files (finding 1), and the non-enumerated fallback runs them all (finding 6).
- **D files imported or loaded by other tests, scripts or config.** No test imports a D file as a module or fixture (`git grep -F <basename>` outside the archive). The references are config lists (`packages/client/vitest.node-tests.ts`, `scripts/test-selection/timings.json`, both covered by task 3.3), comments (finding 11), and the staging script `scripts/commit-windows-parity.sh`.

Verdict: NOT READY. One blocker: the selector index built without `RUN_SLOW_TESTS` makes the slow tier run nowhere except publish and `test:slow`. Fix that and the three majors before applying.
