# Doubt review c2: purge-low-signal-tests

Scope: proposal.md, design.md, specs/{affected-test-selection,parallel-test-execution}/spec.md, tasks.md, inventory.md, checked against /tmp/pls-review/CONTRACT.md and /tmp/pls-c2.md.

## Findings

1. **blocker**: the unmodified main requirement "Maintainers can force a full run" contradicts the delta.
   - Evidence: `openspec/specs/affected-test-selection/spec.md:228-236`, scenario "Label forces full on the next push", says "CI SHALL run the full unit suite **including the slow tier**". The delta's new scenario "PR full mode skips the tier" (`specs/affected-test-selection/spec.md`) requires the opposite. The proposal only MODIFIES "Slow-tier tests are a deliberate, visible deselection". After archive the two main-spec requirements would conflict.
   - Fix: add a MODIFIED block for "Maintainers can force a full run" with its full text, and change that scenario to "full unit suite except slow-tier files the PR does not edit".

2. **major**: `--full` runs never see the diff, so a slow-tier file the PR edits does NOT run on a `ci:full`-labelled PR or a dispatched PR run. This breaks CONTRACT §1, the owner decision.
   - Evidence: `.github/workflows/ci.yml:73,75` call `select-affected-tests.mjs --full` for dispatch and the `ci:full` label. On that path `scripts/select-affected-tests.mjs:188` builds `{ full: reason }` without calling `resolveDiff`. Then `:208` passes `changed: diff.changed ?? []`, which is empty, so D4's "or the file itself is in the diff" can never match.
   - The delta scenario "Edited slow-tier file in full mode" and D4's claim "an edited slow-tier file still runs on its PR" hold only for global-input full mode. They do not hold for label or dispatch full mode.
   - The same gap exists in the unenumerated fallback: the D5 table accepts "tier skipped", which still breaks the CONTRACT "SHALL".
   - Fix: on PR events, let `--full` also take `--base … --merge-base` and resolve `changed` (fail-soft to an empty list). Add a label-path scenario to the delta and a test in `select-affected-tests.test.mjs`. For the fallback, either state the exception in the spec and record the owner's acceptance, or keep `RUN_SLOW_TESTS=1` unset and additionally run the diff's slow-tier files.

3. **major**: some `delete` rows are the only automated verifier of a main-spec requirement or scenario. That loses contract coverage (CONTRACT §2). The funnel only excluded files that a spec *names*, not files that *verify* a spec.
   - D49 `canvas-tool-guidelines.test.ts` is the only test of `openspec/specs/auto-canvas/spec.md:372-376`: the canvas guidance must say localhost URL, never a LAN or IP. This is security-relevant. `git grep "never a LAN|LAN or IP"` in tests finds only this file and two unrelated client files.
   - D51 `doc-type-discoverability.test.ts` is the only test of `openspec/specs/markdown-knowledge-base/spec.md:945-950`, "The `doc_type` lane trade-off SHALL be discoverable from the tool schema". No other kb-extension test reads `parameters.doc_type.description`. `tool-prompt-listing.test.ts` checks only the `kb_guard_pause` guideline.
   - D69 `pi-dashboard-skill-spawn-docs.test.ts` is the only test of `openspec/specs/pi-dashboard-skill/spec.md:91-110`, "Skill documents the spawn choice": `--model`/`--thinking`, and `bus.spawn` returning a string. `claude-plugin-parity.test.mjs` checks only that the mirror matches.
   - D33 `site-design-tokens-contract.test.ts` is the only test of `openspec/specs/marketing-site/spec.md:20-26`, the scenario "Site declares 'Pi blue' design tokens"; its header cites that scenario.
   - D13 `skill-beat-sync.test.ts` asserts exactly the THEN clause of `openspec/specs/beat-sync-video-skill/spec.md:55-62`: root duration = music duration, `downbeats_video`, drop boundary.
   - D21, D29, D46, D52, D56 and D77 are the same class. Main capability specs exist for each (`apple-tools-provisioning`, `music-analysis-skill`, `deck3d-skill`, `music-edit-skill`, `footage-redaction-skill`, `hyperframes-showreel-skill`). Per-scenario overlap with these tests is **unverified**, but the pattern matches D13.
   - Fix: add a funnel step "sole verifier of a main-spec scenario → KEPT" and re-run it over all 66 rows. Alternatively, MODIFY or REMOVE those spec scenarios in this change so that no SHALL is left without verification.

4. **minor**: D07 `SessionHeader.yolo.test.tsx` is the only unit-level verifier of `openspec/specs/access-grant-yolo/spec.md:561`, "The session header SHALL NOT carry a YOLO indicator", and its scenario at `:633`.
   - Evidence: the only other check is `tests/e2e/yolo-indicator-layout.spec.ts:519`, and only for the testid. Browser E2E runs in a separate, opt-in lane. The deleted test also checks the `yolo-pill` and composer-strip testids and the absence of "YOLO" text in the header.
   - Fix: KEEP, or name the e2e spec as the accepted replacement in the row.

5. **minor**: the release-gate requirement text becomes false, and nothing pins the new env.
   - Evidence: `openspec/specs/ci-cd-pipeline/spec.md:313` says "Plain `pnpm test` does not collect them, so `ci-checks` runs `pnpm test` unchanged" and treats plain `pnpm test` as "the full suite except the budget lane". After this change plain `pnpm test` also drops the slow tier. Only the new step env `RUN_SLOW_TESTS=1` restores it.
   - `publish-workflow-contract.test.ts:554` pins only the `run:` line. Task 1.5 says "update … to the new text" but does not require asserting that the env is present. Deleting the env later would silently drop the tier from the release gate, which breaks CONTRACT §1.
   - Fix: add a MODIFIED delta for "Release-gate runs lint+test+build and smoke before publish" that names `RUN_SLOW_TESTS=1`. Add a contract assertion that the `ci-checks` test step env has `RUN_SLOW_TESTS: "1"`.

6. **minor**: there is tension with "Selector failure means a full run" (`affected-test-selection/spec.md:193-195`): "SHALL NOT exit in a way that lets CI run fewer tests". A failure-forced `full` now runs fewer files than before (the tier is dropped).
   - Fix: MODIFY it to say that "full" means "full minus non-edited slow-tier files", or state the exception.

7. **minor**: tasks.md has no test-first items for the new logic, and one existing test will break.
   - Evidence: `scripts/__tests__/select-affected-tests.test.mjs:357-360` (E19, "selected in full mode") asserts the old behaviour and is not listed for update; task 1.5 lists only the workflow contract tests.
   - No task writes tests for `slow-tier-args.mjs` (the switch, validation, owning-project resolution), `check-slow-tier-lane.mjs` (using `--root` fixtures for the collision and collected-nowhere scenarios), `decide({includeSlowTier})`, or `--include-slow-tier` parsing. This is despite the proposal Impact saying "+ tests" and the repo's TDD rule (AGENTS.md §4).
   - Fix: add explicit tasks 1.0, 1.4a and 2.0 that write the failing tests first, and invert E19.

8. **minor**: D2's `test:slow` does not "fail when the manifest is empty".
   - Evidence: an empty manifest makes `$(node -p "…join(' ')")` expand to nothing, so the command becomes `vitest run` with no filters and runs the **whole suite**. With the switch on there are no excludes either. Positional filters are also substring matches, not exact paths.
   - Fix: give `slow-tier-args.mjs` a `--list` mode that exits 1 on an empty manifest and prints the entries. Use `test:slow` = `FILES=$(node scripts/slow-tier-args.mjs --list) && … vitest run $FILES`.

9. **minor**: D28 `dashboard-tools-cwd-independence.test.ts` is a regression guard. It fails when `process.cwd(`, `child_process` or similar is added to `ask-user-tool.ts`, `canvas-tool.ts` or `role-model-tools.ts`. No surviving test covers this; `git grep` finds no other consumer. It is not spec-pinned, but CONTRACT §2 names "guards".
   - Fix: keep it, or record why the guard is not needed.

10. **nit**: `$SLOW_ARGS` is unquoted, so the shell applies pathname expansion to it, and vitest reads `--exclude` values as globs. D2 only forbids spaces in paths.
    - Fix: also reject `* ? [ ] { } ( ) !` in manifest entries.

11. **nit**: `slow-tier-args.mjs` checks that each entry is git-tracked, so `test:parallel` fails closed in any tree without `.git` (a source copy or a docker COPY). Whether such a tree runs `npm test` is **unverified**.
    - Fix: check existence on disk in `slow-tier-args.mjs`, and leave the tracked check to `check-slow-tier-lane.mjs`.

12. **nit**: D7 lists `pi-dashboard-skill-spawn-docs.test.ts:4` as a surviving comment pointer, but that file is D69 and is deleted. `spawn-result-choice-warning.test.ts:4` is D19 and also deleted. The proposal says "measured before/after in task 4.3", but the measurement is task 5.3.

13. **nit**: `.pi/skills/ci-troubleshoot/SKILL.md:47` describes reproducing a shard with `pnpm run test:parallel <files>`. For a slow-tier file this now ends in "No test files found" (exit 1) unless `RUN_SLOW_TESTS=1` is set. No task updates the skill.

## Checked and found correct

- **CLI `--exclude` vs selector index.** Vitest 4.1.11 turns `--exclude` into `cliExclude` (`cac.uFydS1Z4.js:2326`) and appends it to each project's exclude list (`coverage.DM_a_rWm.js:355`); globbing runs relative to the project dir (`cli-api.CnMVyzaz.js:10893-10902`). I ran it:
  - `vitest list --filesOnly --project scripts --exclude __tests__/async-semantics-mutation.test.mjs` drops only that file.
  - The repo-relative form `scripts/__tests__/…` drops nothing, so the owning-project-relative design is required and correct.
  - The selector calls `createVitest` with no CLI excludes (`graph.mjs:141-156`), so its index is unaffected.
- **Other lanes are unaffected.** The real-process phase (`test:real-process`, own config), `test:ci-scenarios` (only gated files on PR, `ci.yml:383-385`; D3 refuses gated entries) and `test:budget` never go through `test:parallel`.
- **verify-executed.** An enumerated shard with the env set runs its assigned slow file. The fallback path only needs a non-empty report (`verify-executed.mjs:74-80`).
- **Shell and pnpm argument passing.** In POSIX sh, an assignment-only command `SLOW_ARGS=$(cmd)` exits with `cmd`'s status, so `&&` fails closed. pnpm appends extra args (assigned files, `--shard=N/4`) to the end of the script string, which is after `vitest run $SLOW_ARGS`. Word-splitting on newlines and spaces gives `--exclude <p>` pairs.
- **Release retry.** `rerun-failed-tests.mjs:33` calls `spawnSync` without an `env` override, so it inherits the step env and the `test:parallel` retry runs slow files.
- **Routing.** PR affected, global-input full, nightly enumerated and nightly fallback, and the release gate all route as the CONTRACT requires. The exceptions are PR label/dispatch full and the PR fallback, where an edited slow file does not run (finding 2).
- **Inventory facts.**
  - Count: 78 rows, of which 12 are KEPT and 66 are `delete`.
  - No delete or S row appears in `migrate-budget-assertions/inventory.md`, and every path exists.
  - No S row is in `vitest.real-process-files.ts`.
  - No collected project is emptied by the deletions.
- **Deletion spot-checks found safe:** D09, D10, D14, D22, D38, D40, D41 (covered by `SessionCard.header.test.tsx:240-262`), D43, D45 (covered by `lib/__tests__/ui-copy-no-spawn.test.ts`), D48, D50, D55 (covered by `no-direct-process-control.test.ts`), D58, D64, D66 (electron is not collected by the root runner; `dependency-detector*.test.ts` survive), D67, D68, D72 (simulation only), D73 (covered by `preferences-store.chat-motion.test.ts:53-59`). D35 is acceptable with low residual risk: the slot multiplicity for its three slots is not pinned anywhere else.

## Candidate verdicts (/tmp/pls-c2.md)

T1:
1. ci-cd-pipeline "Repo-lint pins the release-gate contract": **unaffected (verified)**. A step `env` meets clause 6 and the `:554` run-line check still passes. The env gap is finding 5.
2. kb-dox-tree "Drift lint": **unaffected (verified)**. Tasks 4.5 and 5.2 remove the rows and sidecars and add the new rows. What the drift lint itself checks is unverified.
3. dead-code-detection "Whole-graph Knip scan": **unaffected (verified)**; task 4.6 runs the knip ratchet. Whether knip detects the new scripts through `ci.yml` and `package.json` is **unverified**.
4. nightly-verification "A scheduled nightly SHALL run the full unit suite": **unaffected (verified)**. The nightly passes `--full --include-slow-tier` and sets the env in both branches (`nightly-tests.yml:50,96-104`), which still meets `spec.md:195,204`.
5. packaging "Root tarball excludes tests…": **unaffected (verified)**. Root `files` does not ship `scripts/` (except two `.cjs` files) and excludes `__tests__`.

T2:
1. CI-only single retry for real-process: **unaffected (verified)**.
2. Blocking lane check refuses a budget file outside the lane: **unaffected (verified)**. `check-budget-lane.mjs:129-140` lists via the configs, which are unchanged.
3. Budget files run only in the nightly budget lane: **unaffected (verified)**.
4. Real-process tests run in a dedicated phase: **unaffected (verified)**. Configs are unchanged and D3 refuses real-process entries.
5. Maintainers can force a full run: **contradicted** (finding 1).
6. Packaging scenarios run on every non-OpenSpec diff: **unaffected (verified)**.
7. Selection yields mode, reason and shards: **unaffected (verified)**. The contents of full mode change, which is covered by the MODIFIED requirement.
8. Budget-assertion guard reports in blocking lanes: **unaffected (verified)**; it scans files, not lanes.
9. Budget guard warn-only in PR CI: **unaffected (verified)**.
10. Every test-bearing package is collected: **unaffected (verified)**; no project is left with zero test files.

Verdict: NOT READY. 1 blocker, 2 major, 6 minor, 4 nit.
