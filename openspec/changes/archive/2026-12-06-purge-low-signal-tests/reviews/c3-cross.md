# Cross-review: purge-low-signal-tests vs CONTRACT + main specs + repo (c3)

Scope: `openspec/changes/purge-low-signal-tests/` (proposal.md, design.md,
specs/{affected-test-selection,ci-cd-pipeline,parallel-test-execution}/spec.md,
tasks.md, inventory.md) against `/tmp/pls-review/CONTRACT.md`, advisory list
`/tmp/pls-c3.md`, current `openspec/specs/**`, and repo files cited per finding.
`verified` = checked against the cited file below; `unverified` = could not check
(read-only, no full test run; only targeted greps/small reads used).

## Findings

### B1 (blocker) — Selector-failure "full" drops the whole slow tier, including files the PR edited
- Finding: CONTRACT item 1 requires "a slow-tier file that the PR itself edits
  SHALL still run on that PR". The delta's MODIFIED "Selector failure means a
  full run" redefines failure-full as "excludes slow-tier files not known to be
  edited", and D4 resolves an unresolvable diff to an *empty* changed set
  (fail-soft), so on any selector/diff failure the tier — including PR-edited
  slow files, which are unknowable in that state — is skipped. The artifact
  calls this "an accepted exception", but the CONTRACT states the edited-file
  rule as an owner decision without a failure-path exception.
- Evidence (verified): design.md:33 (fail-soft empty changed set + "accepted
  exception"); artifact spec
  `specs/affected-test-selection/spec.md` MODIFIED "Selector failure means a
  full run" ("excludes slow-tier files not known to be edited";
  "When CI cannot enumerate any selection and falls back to `--shard` runs, no
  slow-tier file SHALL run on a pull request"); current main spec
  `openspec/specs/affected-test-selection/spec.md` "Selector failure means a
  full run" ("It SHALL NOT exit in a way that lets CI run fewer tests" — no
  tier carve-out); `scripts/select-affected-tests.mjs:188` (today `--full`
  builds `{full: reason}` with empty `changed`); `.github/workflows/ci.yml:73,75`
  (dispatch/label `--full` paths with no diff).
- Fix: fail OPEN for the tier on unresolvable diff (select slow-tier files in
  failure-`full`, or set `RUN_SLOW_TESTS=1` in the fallback shard step), or get
  an explicit owner sign-off amending CONTRACT item 1 with the failure-path
  exception. At minimum the Base-ref-missing scenario's "no slow-tier file
  SHALL be selected" must not apply to files the PR edited when the diff *is*
  known.

### M1 (major) — 13 type-contract DELETE rows justified by "tsc covers", but 6 carry negative/exact assertions tsc cannot enforce without the test
- Finding: CONTRACT item 2 forbids losing unique coverage of contracts. Deleting
  a test that asserts assignability removes the assertion; tsc only checks
  assertions that exist. Six rows additionally pin *negative/exact* behavior
  (`@ts-expect-error`, `expectTypeOf...toEqualTypeOf/toBeNever`) that is lost
  entirely on deletion. Task 4.1's stop rules (live consumer, sole main-spec
  verifier) do not catch type-seam pins.
- Evidence (verified): D15 `packages/shared/src/__tests__/access-grant-protocol.test.ts:123`
  (`@ts-expect-error — 'allow-once' is not a DeferredGrantVerdict`); D19
  `spawn-result-choice-warning.test.ts:16`
  (`expectTypeOf<...["choiceWarning"]>().toEqualTypeOf<string...`);
  D20 `shell-headless-slot.test.ts:16-17`
  (`toEqualTypeOf<Record<string, neve...`, `toBeNever()`); D30
  `plugin-oauth-types.test.ts:24-33` (bidirectional `toExtend` OAuth seam
  equivalence; header cites "See change: expose-plugin-credential-and-oauth-seams");
  plus `ts-expect-error|expectTypeOf|assertType` present in D35 `slot-taxonomy`
  and D76 `resource-page-section-slot` (grep over all 53 delete rows: only these
  6 hit). Weaker positive-only pins also deleted: D16, D31, D32, D34, D54, D55
  (barrel re-export single-source), D71 (message-literal assignability), D75 —
  all import real production modules (verified imports, e.g. D16
  `../types.js,../protocol.js,../browser-protocol.js`; D55
  `../platform/index.js,../platform/process.js`), so they are contract pins, not
  tautologies (contrast D14 `client-discovery.test.ts:1-17`, verified to import
  only node:fs/path and replicate logic locally — genuinely safe).
- Fix: keep D15/D19/D20/D30/D35/D76 (or relocate the assertions into a kept
  type-contract file owned by the relevant capability); for the positive-only
  rows, either keep or record explicit owner acceptance that the seam is
  covered elsewhere (name the covering file — "tsc covers" is not coverage).

### M2 (major) — `workflow_dispatch` "full" silently stops running the slow tier; delta never says so
- Finding: D4 resolves the diff "on a pull-request event" only, and only
  `nightly-tests.yml` passes `--include-slow-tier` (task 2.3), so a dispatched
  `ci.yml` run (`ci.yml:73`, `--full --reason "workflow_dispatch"`) yields
  `full` with an empty changed set → tier excluded, and no shard sets the flag
  for it. The MODIFIED "Maintainers can force a full run" keeps the "Dispatch
  is full" scenario verbatim, implying dispatch is still a complete full run,
  while the sibling label-scenario was updated to "except slow-tier files the
  pull request does not edit".
- Evidence (verified): `.github/workflows/ci.yml:72-79` (dispatch/label/affected
  branches; no `--include-slow-tier` anywhere in repo — grep hits only the
  change's design/proposal); `.github/workflows/nightly-tests.yml:51`
  (`--full --reason "nightly..."`, flag to be added by task 2.3); design.md:33.
- Fix: state the dispatch behavior in the requirement (dispatch-full excludes
  the tier unless the flag is passed), or resolve the diff on dispatch of a PR
  branch too. CONTRACT does not mention dispatch, so documenting may suffice —
  but the scenario must not stay verbatim.

### M3 (major) — Behavior/copy pins deleted on "failure means intentional edit" rationale, which proves too much
- Finding: Several DELETE rows are the only automated pin for user-visible or
  cross-test behavior, with the covering test cited in `why` not verified to
  assert the same property: D41 (`CwdGonePill` tooltip — `SessionCard.header`
  covers pill presence, not tooltip text); D43 (`AudioPreview` `<audio>` src —
  `preview-opt-out-inventory` coverage of `src` unverified); D58
  (`fixed-tick-conversion-equivalence` cross-file test census — no equivalent by
  construction); D73 (`display-prefs.chat-motion` default-true + override merge
  — covering hook/UI assertions unverified); copy/policy guards D04/D39/D59
  (i18n keys/strings; "runtime fallback" for D04 is a silent degradation, not a
  signal), D45 (no-"spawn" UI copy policy), D27 (release-notes), D65
  (users-text). "Fails only on intentional edit" applies to every contract test.
- Evidence (verified existence + rationale text in inventory.md D-rows; covering
  assertions NOT verified — spot-checks not performed for the cited covering
  files). 15+ delete rows examined total: D04/D09/D14/D15/D16/D20/D22/D30/D31/
  D32/D34/D35/D38/D40/D41/D43/D48/D50/D54/D55/D58/D64/D65/D67/D68/D71/D72/D73/
  D75/D76 plus S-row samples; all 53 delete paths exist on disk; none read
  `RUN_CI_SCENARIOS`/`RUN_BUDGET_TESTS` (verified by scan).
- Fix: task 4.1 must confirm each cited covering test asserts the same property
  (name it + the assertion), else keep the row; copy-policy rows need explicit
  owner acceptance, not the generic rationale.

### m1 (minor) — Failure scenarios updated inconsistently
- Finding: Of the three selector-failure scenarios, only "Base ref missing" gains
  "AND no slow-tier file SHALL be selected"; "New branch push" and "Force-push"
  also yield `full` with an empty changed set (tier skipped) but are unchanged,
  and "Dispatch is full" is unchanged (see M2).
- Evidence (verified): artifact `specs/affected-test-selection/spec.md` vs
  current `openspec/specs/affected-test-selection/spec.md:193-207`.
- Fix: add the tier sentence to all affected scenarios or, preferably, resolve
  B1 so the carve-out shrinks to "not known to be edited".

### m2 (minor) — Contract-test extension has no spec counterpart
- Finding: Task 1.5 extends `publish-workflow-contract.test.ts` with a
  `RUN_SLOW_TESTS: "1"` assertion, but the delta does not MODIFIED the
  "Repo-lint pins the release-gate contract" requirement (T2-1), so the
  repo-lint test will assert more than any spec requires. Its clause-6
  followed-script enumeration ("today `test`, `test:parallel`,
  `test:real-process`, `lint`, `build`, `postinstall`") also goes stale once the
  new `test:slow` script (which sets `RUN_SLOW_TESTS`) exists.
- Evidence (verified): tasks.md item 1.5; current
  `openspec/specs/ci-cd-pipeline/spec.md` "Repo-lint pins..." clauses 1-6 (only
  `RUN_BUDGET_TESTS`/`test:budget` policed — correctly untouched by the delta).
- Fix: MODIFIED the repo-lint requirement to pin the `RUN_SLOW_TESTS` step env
  (and note `test:slow` in the enumeration).

### m3 (minor) — KEPT rationales are not independently checkable
- Finding: 25 KEPT rows cite "(review c1)" / "(review c2)" with no change,
  session, or artifact reference (e.g. D03 "no equivalent", D13/D21/D29/D46/D52/
  D56/D77 "likely sole verifier" — "likely" is doing load-bearing work for 6
  skill-scenario rows). A future reader cannot verify the sole-verifier claims.
- Evidence (verified): inventory.md KEPT rows D03/D06-D08/D11/D13/D18/D21/D26/
  D28/D29/D33/D36/D37/D46/D49/D51/D53/D57/D63/D69/D77/D78.
- Fix: name the covering file/requirement per KEPT row (as D06/D08/D57 do), or
  point at the review artifact.

### m4 (minor) — `test:coverage`/`test:watch` keep collecting the tier, unmentioned in requirements
- Finding: Proposal Impact says coverage/watch are "unchanged" (still run slow
  files locally), while ADDED requirements describe the tier as leaving the
  local lane. Deliberate per D5 (only listed sites set the switch), but the
  requirement "Only CI shards, the release gate and `test:slow` set
  `RUN_SLOW_TESTS`" does not acknowledge the two local runners that still
  collect the tier, inviting a future "cleanup" to break the budget-lane-style
  invariant accidentally.
- Evidence (verified): proposal.md Impact; `package.json` (`test:coverage` runs
  `vitest run --coverage` directly, not via `test:parallel`); artifact
  `specs/parallel-test-execution/spec.md` ADDED requirements.
- Fix: one sentence in the requirement scoping coverage/watch as intentionally
  collecting.

### n1 (nit) — Stale "today ..." script enumeration
- T2-1 clause 6's "today `test`, `test:parallel`, `test:real-process`, `lint`,
  `build` and `postinstall`" predates `test:slow`; harmless since only budget
  names are policed, but the sentence will be inaccurate post-change.
- Fix: fold into m2's MODIFIED.

### n2 (nit) — Inventory S-times are single full-run seconds, not the admission data D3 demands
- Finding: S02–S21 carry one full-run duration each (sum S02–S21 = 775.8 s;
  +S01 502.8 = 1278.6 ≈ proposal's "~1,300 s" — arithmetic verified); D3
  admission needs isolated medians-of-three + executed-assertion counts, to be
  recorded by task 3.1. Nothing wrong yet, but the "~1,300 s leaves the default
  lane" Impact claim is pre-admission (rows may drop below the 10 s bar).
- Fix: none now; ensure task 3.1 updates the Impact figure post-admission.

## Candidate verdicts (`/tmp/pls-c3.md`)

T1 — capabilities outside the delta:
1. nightly-verification (full unit suite on schedule): **unaffected (verified)** —
   nightly select gains `--include-slow-tier` (task 2.3) and both unit-shard
   branches set `RUN_SLOW_TESTS=1` (D5), so the nightly still collects the tier
   in enumerated and `--shard` fallback paths.
2. packaging (tarball excludes): **unaffected (unverified)** — delta touches no
   packaging inputs; no mechanism of interaction identified (spec not re-read).
3. server-startup-node-version-guard: **unaffected (unverified)** — same reason.
4. kb-dox-tree drift lint: **unaffected (verified)** — task 4.5 removes deleted
   rows/sidecars, keeping the tree consistent; residual risk only if a row is
   missed (mechanical).
5. dead-code-detection (Knip): **unaffected (verified)** — D7 stop rule + task
   4.6 `knip-ratchet`; D06 KEPT precedent shows the rule bites.
6. tool-output-linkification: **unaffected (unverified)** — no interaction.
7. blender-mcp-server perf budget: **unaffected (verified)** — no `.budget`/perf
   file deleted or moved (scan of all 53 delete paths: zero matches for
   `budget`/`perf`; zero overlap with `migrate-budget-assertions/inventory.md`);
   S-candidates sampled (8 files incl. `workflow-schema-real-cli`,
   `check-plugin-boundary`, `seed-engine-cli`) read neither `RUN_BUDGET_TESTS`
   nor `RUN_CI_SCENARIOS`.
8. openspec-cli-version-single-source: **unaffected (unverified)** — no interaction.
9. publish-correctness-verification (built-tree check): **unaffected (verified)**
   — concerns `verify-published-imports` runs; delta only adds step `env` to
   `ci-checks`, touching no import-verification step.
10. code-quality-loop (Biome): **unaffected (verified)** — Biome config untouched;
    deleted files simply leave scan scope.

T2 — unmodified requirements in delta capabilities:
1. Repo-lint pins the release-gate contract: **uncontradicted, delta incomplete
   (verified)** — clause 6 polices only `RUN_BUDGET_TESTS`/`test:budget`, so the
   `RUN_SLOW_TESTS` addition does not trip it; see m2 for the missing spec
   counterpart.
2. CI workflow on push and PR: **unaffected (verified)** — trigger/label/dispatch
   structure untouched (`ci.yml:21,70-79`); `--full` diff resolution is inside
   the MODIFIED requirements.
3. Release-privileged jobs do not restore a dependency cache: **unaffected
   (verified)** — no cache configuration edited (tasks 1.3/2.3 add only select
   flags and step `env`).
4./5. No `shell: bash` on Windows steps + its repo-lint: **unaffected (verified)**
   — edited unit-shard steps already use `mapfile` (bash) on ubuntu lanes; the
   `SLOW_ARGS=$(...)` pre-step adds no new platform constraint (existing
   `test:parallel` already requires `$(mktemp ...)`).
6. Standalone-install-smoke reusable workflow: **unaffected (verified)** — smoke
   job untouched.
7. Budget files run only in nightly lane: **unaffected (verified)** — separate
   variable (`RUN_SLOW_TESTS` vs `RUN_BUDGET_TESTS`); blocking-runs scenario
   forbids setting the *budget* variable only; new scripts set only the slow
   variable (D2/D5/D6).
8. Release lockfile mirrors workspace: **unaffected (verified)** — delta changes
   no dependencies.
9. Least-privilege token permissions: **unaffected (verified)** — no `permissions`
   blocks edited.
10. CI gates OpenSpec main-spec integrity: **unaffected (unverified)** — delta
    uses ADDED/MODIFIED delta files and does not edit `openspec/specs/**` or
    archived changes directly (verified by change file list); gate mechanics not
    re-checked.

## Other verification notes (all verified against cited files)
- MODIFIED blocks carry the full current requirement text: affected
  slow-tier/slow-tier-deselect (extends "In `full` mode every slow-tier file
  SHALL be selected" — the intended change), force-full (extends), selector
  failure (narrows "fewer tests" with tier carve-out), ci-cd-pipeline
  release-gate (adds slow-tier sentence, keeps budget/wall-clock sentences).
  Format-compliant; the objections above are semantic, not formal.
- D4's code citations check out: `select-affected-tests.mjs:188` builds
  `{full: reason}` without a diff; `ci.yml:73,75` are the dispatch/label
  `--full` paths.
- `publish.yml` `ci-checks` test step is a single `run: pnpm test || node
  scripts/rerun-failed-tests.mjs` (publish.yml ~124-128), so step-level
  `RUN_SLOW_TESTS: "1"` does cover the retry — the spec's "its failed-test
  retry inherits it" holds.
- D7 cleanup targets exist: `commit-windows-parity.sh:119,136` pin D14/D66
  pathspecs (verified); `timings.json` holds D14 (verified);
  `vitest.node-tests.ts` lists 6 delete rows (D09/D23/D38/D40/D64 + D05-delete,
  verified by intersection) — task 4.3 is non-vacuous.
- No delete row is in `migrate-budget-assertions/inventory.md` (0/53 overlap,
  verified); no S-row is either (0/21, verified); funnel arithmetic
  152−20−14−10=108, −24=84, −6=78, −25=53 checks out.
- Rerun-failed-tests path (`pnpm test || ...`) runs under `RUN_SLOW_TESTS=1` in
  the gate, so no exclusion mismatch there. `test:real-process` never routes
  through `test:parallel`; no S-candidate appears in
  `vitest.real-process-files.ts` (verified, 0/20 name hits).

## Verdict: REVISE — 1 blocker, 3 major, 4 minor, 2 nits. Do not implement until B1 is resolved and M1/M2 are dispositioned.
