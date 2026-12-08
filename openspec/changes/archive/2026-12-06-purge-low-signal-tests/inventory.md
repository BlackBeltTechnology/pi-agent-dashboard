# Inventory — purge-low-signal-tests

Source: Haiku swarm classification of all 4,669 test files (`.pi/test-purge/candidates.csv`, rubric `BRIEF.md`, develop `ebd19f766`), per-file durations from one full local `vitest --reporter=json` run, then an independent Sonnet verification of every high-confidence DELETE (84 CONFIRM / 24 REJECT of 108). Rows below are the CONFIRMED set minus exclusions.

## Funnel

152 high-confidence DELETE (swarm) → −20 in `migrate-budget-assertions` inventory → −14 PERF/budget → −10 structural pins = 108 verified → −24 verifier REJECT = 84 → −6 used by active changes/specs = 78 rows → −12 KEPT in doubt-review cycle 1 −13 KEPT in cycle 2 (sole verifier of a main-spec scenario, or a guard) −14 KEPT in cycle 3 (type-seam pins with negative/exact assertions, sole spec verifiers, copy/policy pins whose covering test is unverified) = **39 deletions**, 38 after the task-time knip check (D47 restored, `KEPT: knip orphan`). Review records: `reviews/`..

## Exclusions applied before this list

- 20 files named in `migrate-budget-assertions/inventory.md` (that change owns them).
- 14 PERF / `*.budget.test.*` / `*-perf.spec.ts` files (budget lane, owned by `migrate-budget-assertions`).
- 10 files carrying a structural-pin marker (kept by `test-trust-audit` triage).
- 24 files the verifier REJECTED (only coverage of a behaviour, a guard, or a deliberate invariant).
- 6 confirmed files an active change or main spec uses as exemplar or edits: `content-view-slot-fallback.test.tsx` (dashboard-shell-slots spec), `tests/e2e/inline-screenshot.spec.ts` (add-dashboard-browser-tool), `.pi/skills/ship-batch/scripts/__tests__/skill-contract.test.ts`, `bridge-followup-multi-entry.test.ts` (add-btw-side-thread), `bridge-shutdown-reset.test.ts` (add-dashboard-browser-tool), `spec-collateral-wiring.test.ts` (add-workflow-schema-planning-rules-patch).

## D — deletion candidates (78 rows; 39 to delete, 39 KEPT after doubt-review cycles 1–3)

Test counts are classifier estimates (parameterised/generated cases count as one).


| id | file | tests | categories | why (verifier) | status |
|---|---|---:|---|---|---|
| D01 | `.pi/flows/flows/dashboard/update/__tests__/wording.test.ts` | 1 | PROSE | Greps flow.yaml/agent for word 'daily'; pure wording check, failure means intentional copy edit. | delete |
| D02 | `packages/agent-teams-plugin/src/client/__tests__/pill-golden.test.tsx` | 2 | TRIVDOM, LOWVALUE | Golden HTML markup of pill; fails only on intentional markup/class refactor. | delete |
| D03 | `packages/client/src/__tests__/fx-gate-css.test.ts` | 4 | SRCTEXT | Regex over index.css rules; cosmetic CSS text, fails on intentional CSS refactor. | KEPT: reduced-motion/FX-off behaviour, no equivalent (reviews/c1-*.md) |
| D04 | `packages/client/src/__tests__/i18n-polish-header.test.ts` | 1 | SRCTEXT | Checks five i18n keys exist in catalogs; copy/key rename; missing keys also surface at runtime fallback. | KEPT: i18n key guard; runtime fallback is silent degradation (reviews/c3-cross.md M3) |
| D05 | `packages/client/src/__tests__/selected-card-fx-css.test.ts` | 8 | SRCTEXT | Regex over index.css for glow/mask tokens; visual styling, fails only on deliberate CSS tweaks. | delete |
| D06 | `packages/client/src/components/__tests__/OpenSpecBoardStatePill.test.tsx` | 3 | TRIVDOM, LOWVALUE | Asserts pill word/tone/class names; presentation-only, fails on restyle. | KEPT: sole importer of exported BoardStatePill; Knip ratchet (reviews/c1-*.md) |
| D07 | `packages/client/src/components/__tests__/SessionHeader.yolo.test.tsx` | 1 | LOWVALUE | Negative assertion that header lacks YOLO testids/text; intentional UI removal guard. | KEPT: unit verifier of access-grant-yolo "no YOLO indicator in header" (reviews/c2-same.md) |
| D08 | `packages/client/src/components/session/__tests__/SessionActionsMenu.tones.test.tsx` | 5 | TRIVDOM | Tailwind tone class/glyph assertions; styling; e2e action-menu-tones.spec.ts also covers tones. | KEPT: tests/e2e/action-menu-tones.spec.ts delegates tone logic here (reviews/c1-*.md) |
| D09 | `packages/client/src/hooks/__tests__/spawnErrors.test.ts` | 5 | MOCKECHO | Tests helper functions defined inside the test file, not production code. Tautological. | delete |
| D10 | `packages/client/src/test-support/__tests__/pointer.test.tsx` | 2 | LOWVALUE, JSLOGIC | Spike verifying jsdom premises for a helper; drag tests exercise helper anyway. | delete |
| D11 | `packages/extension/src/__tests__/bridge-queue-update-forward.test.ts` | 3 | MOCKECHO | Re-implements forwarder inline with fake pi; never imports bridge code. Tautological. | KEPT: tests/e2e/subagent-inspector.spec.ts names it as F4 owner (reviews/c1-*.md) |
| D12 | `packages/flows-plugin/src/client/__tests__/toolSummaries.test.ts` | 2 | JSLOGIC, MOCKECHO | Bare tool-name summaries and manifest claim keys; cosmetic collapsed-row labels. | delete |
| D13 | `packages/music-production/src/__tests__/skill-beat-sync.test.ts` | 4 | PROSE | Greps SKILL.md prose/recipe values; wording check, fails on doc edit. | KEPT: sole verifier of beat-sync-video-skill scenario (reviews/c2-same.md) |
| D14 | `packages/server/src/__tests__/client-discovery.test.ts` | 2 | MOCKECHO, LOWVALUE | Replicates search logic locally instead of importing server.ts; tautological. | delete |
| D15 | `packages/shared/src/__tests__/access-grant-protocol.test.ts` | 9 | TYPES, MOCKECHO | Type-level union membership and ts-expect-error; tsc already guarantees. Runtime asserts are literal echoes. | KEPT: negative type pin (@ts-expect-error) on DeferredGrantVerdict (reviews/c3-cross.md M1) |
| D16 | `packages/shared/src/__tests__/extension-ui-module-shape.test.ts` | 7 | TYPES | Compile-time shape/union-membership checks plus literal echoes; tsc covers. | delete |
| D17 | `packages/shared/src/__tests__/openspec-groups-types.test.ts` | 2 | TYPES, TRIVDOM | Type-level assertions; tsc covers. Runtime checks trivial constant and literal switch. | delete |
| D18 | `packages/shared/src/__tests__/ship-it-codeql-wiring.test.ts` | 9 | PROSE | Greps ship-it SKILL.md step text; docs wording, header says live behaviour is manual QA. | KEPT: pins CodeQL stop/gate order of ship-it (spec ship-it-orchestrator) (reviews/c1-*.md) |
| D19 | `packages/shared/src/__tests__/spawn-result-choice-warning.test.ts` | 2 | TYPES | Type-level optional-field check; tsc covers. | KEPT: exact type pin expectTypeOf…toEqualTypeOf on choiceWarning (reviews/c3-cross.md M1) |
| D20 | `packages/shared/src/dashboard-plugin/__tests__/shell-headless-slot.test.ts` | 2 | TYPES | Asserts constant slot-definition fields and types; mirrors source declaration. | KEPT: sole verifier of dashboard-shell-slots "Slot definition exists" (reviews/c3-same.md #2) |
| D21 | `packages/apple-tools/src/__tests__/skill.test.ts` | 5 | PROSE | SKILL.md prose content assertions only; no code behaviour exercised. | KEPT: likely sole verifier of apple-tools-provisioning scenarios (reviews/c2-same.md) |
| D22 | `packages/client/src/__tests__/display-prefs-migration.test.ts` | 4 | MOCKECHO | Tests an inline copy of App.tsx migration, not the real code; cannot catch real regressions. | delete |
| D23 | `packages/client/src/__tests__/known-servers-sections.test.ts` | 6 | MOCKECHO, JSLOGIC | Tests locally re-implemented helpers and trivial map/length; imports no component code. | delete |
| D24 | `packages/client/src/components/__tests__/OpenSpecGroupPills.test.tsx` | 3 | TRIVDOM | Asserts Tailwind class names/colour tokens only; styling refactor breaks it, no behaviour. | delete |
| D25 | `packages/client/src/components/__tests__/SessionList.pill-roles.test.tsx` | 4 | TRIVDOM | Class-name colour-role assertions on pills; styling-only, fails on intentional restyle. | delete |
| D26 | `packages/client/src/components/editor-pane/__tests__/ChangedOnDiskBanner.test.tsx` | 3 | TRIVDOM | Trivial presentational banner: renders name and wires two callbacks; low signal. | KEPT: clicks real buttons; catches miswired callbacks (reviews/c1-*.md) |
| D27 | `packages/document-converter/src/__tests__/release-notes.test.ts` | 1 | PROSE | One-off CHANGELOG wording guard; failure means release-notes edit, no runtime behaviour. | KEPT: release-notes copy pin, covering test unverified (reviews/c3-cross.md M3) |
| D28 | `packages/extension/src/__tests__/dashboard-tools-cwd-independence.test.ts` | 1 | SRCTEXT, PROSE | Source-grep audit record of three tools; failure signals deliberate edit, not behaviour bug. | KEPT: cwd-independence regression guard (reviews/c2-same.md) |
| D29 | `packages/music-production/src/__tests__/skill-music-analysis.test.ts` | 6 | PROSE | SKILL.md prose regex assertions only; no code exercised. | KEPT: likely sole verifier of music-analysis-skill scenarios (reviews/c2-same.md) |
| D30 | `packages/server/src/__tests__/plugin-oauth-types.test.ts` | 1 | TYPES | Type-only expectTypeOf mirror assignability; tsc already guarantees it. | KEPT: bidirectional OAuth seam type equivalence (reviews/c3-cross.md M1) |
| D31 | `packages/shared/src/__tests__/changelog-types.test.ts` | 5 | TYPES | Type-only literal assertions, trivial runtime expects; tsc covers. | delete |
| D32 | `packages/shared/src/__tests__/pi-version-update-protocol.test.ts` | 3 | TYPES, JSLOGIC | Type-shape and JSON round-trip tautologies on protocol types; tsc covers. | delete |
| D33 | `packages/shared/src/__tests__/site-design-tokens-contract.test.ts` | 3 | SRCTEXT | Static marketing-page CSS token scan; failure means intentional site edit. | KEPT: sole verifier of marketing-site "Pi blue" tokens scenario (reviews/c2-same.md) |
| D34 | `packages/shared/src/__tests__/spawn-session-attach-proposal.test.ts` | 4 | TYPES, LOWVALUE | Type-level optional field plus JSON round-trip tautology; tsc covers. | delete |
| D35 | `packages/shared/src/dashboard-plugin/__tests__/slot-taxonomy.test.ts` | 11 | TYPES, LOWVALUE | Mostly compile-time types; frozen descriptor constants fail only on deliberate slot edits. | KEPT: sole pin of react-only tier for composer slots, dashboard-shell-slots (reviews/c3-same.md #10) |
| D36 | `.pi/skills/ship-it/scripts/__tests__/situation-brief-rule.test.ts` | 1 | PROSE | Skill-text wording check (headings/regex); failure means intentional doc edit. | KEPT: pins structured question brief rule (spec pending-question-stack) (reviews/c1-*.md) |
| D37 | `packages/blender/src/__tests__/skills.test.ts` | 6 | PROSE | SKILL.md frontmatter/wording regex checks; only package.json skills list is non-wording and trivial. | KEPT: joins shipped skill examples to real CLI usage (reviews/c1-*.md) |
| D38 | `packages/client/src/__tests__/first-launch-gate.test.ts` | 6 | MOCKECHO | Tests a mirrored copy of App.tsx gate logic defined inside the test, not real code. | delete |
| D39 | `packages/client/src/__tests__/i18n-folder-missing.test.ts` | 1 | SRCTEXT | Pins i18n string wording in catalogs; failure implies intentional copy change. | KEPT: i18n copy guard, covering test unverified (reviews/c3-cross.md M3) |
| D40 | `packages/client/src/__tests__/openspec-groups-ws.test.ts` | 3 | MOCKECHO | Exercises only inline Map logic inside the test; no real handler imported. | delete |
| D41 | `packages/client/src/components/__tests__/CwdGonePill.test.tsx` | 4 | LOWVALUE, TRIVDOM | Pill rendering also asserted in SessionCard.header.test.tsx (cwd-gone-pill present/absent); tooltip wording only extra. | delete |
| D42 | `packages/client/src/components/__tests__/ToolRendererTheme.test.tsx` | 3 | TRIVDOM | Pins CSS class/var names for theme; styling wording, failure means intentional restyle. | delete |
| D43 | `packages/client/src/components/preview/__tests__/AudioPreview.test.tsx` | 1 | TRIVDOM | Trivial <audio> src render; AudioPreview also exercised by preview-opt-out-inventory.test.tsx. | KEPT: AudioPreview src pin, covering test unverified (reviews/c3-cross.md M3) |
| D44 | `packages/client/src/components/worktree/__tests__/WorktreeInitChip.test.tsx` | 7 | TRIVDOM | Class-contract pin of Tailwind classes; its header says layout behaviour is covered by e2e L3 spec. | delete |
| D45 | `packages/client/src/lib/addons/__tests__/addons-copy.test.ts` | 1 | SRCTEXT, PROSE | Copy-wording guard (no "spawn" in UI strings); failure means wording change. | delete |
| D46 | `packages/deck3d/src/__tests__/skill.test.ts` | 5 | PROSE, DUP, LOWVALUE | Skill SKILL.md wording/token checks plus trivial package.json bin existence; refactor-level signal. | KEPT: likely sole verifier of deck3d-skill scenarios (reviews/c2-same.md) |
| D47 | `packages/electron/src/__tests__/doctor.test.ts` | 1 | LOWVALUE | Byte-snapshot of legacy plain text formatter; shared doctor-format tests cover formatter, snapshot churn is wording. | KEPT: knip orphan — `formatDoctorReport` (packages/electron/src/lib/doctor.ts) is imported only by this test; deleting it raised the knip-ratchet `exports` class 231 → 232 (task 4.6) |
| D48 | `packages/extension/src/__tests__/bridge-followup-mutation.test.ts` | 11 | MOCKECHO | Tests pure handlers reimplemented inside the test mirroring bridge.ts; exercises no real code. | delete |
| D49 | `packages/extension/src/__tests__/canvas-tool-guidelines.test.ts` | 1 | PROSE, LOWVALUE | Asserts prompt guideline wording substrings of canvas tool; wording only. | KEPT: sole verifier of auto-canvas localhost-not-LAN rule (reviews/c2-same.md) |
| D50 | `packages/extension/src/__tests__/fork-entryid-timing.test.ts` | 3 | MOCKECHO | Models pi timing with local fakes; imports no product code, tests nothing real. | delete |
| D51 | `packages/kb-extension/src/__tests__/doc-type-discoverability.test.ts` | 4 | PROSE | Asserts tool schema description/guideline wording for kb_search doc_type; wording-only. | KEPT: sole verifier of markdown-knowledge-base doc_type discoverability (reviews/c2-same.md) |
| D52 | `packages/music-production/src/__tests__/skill-music-edit.test.ts` | 5 | PROSE | Regex pins on SKILL.md prose; failure means intentional skill edit. | KEPT: likely sole verifier of music-edit-skill scenarios (reviews/c2-same.md) |
| D53 | `packages/server/src/__tests__/model-proxy-probe-wiring.test.ts` | 4 | SRCTEXT | Brittle source-text grep of server.ts for variable names/counts; fails on refactor, not behaviour. | KEPT: all three RequirementProbeDeps sites get boot proxy state (reviews/c1-*.md) |
| D54 | `packages/shared/src/__tests__/cwd-missing-protocol.test.ts` | 4 | TYPES, JSLOGIC | Type assignability and JSON round-trip of trivial fields; types already guarantee. | delete |
| D55 | `packages/shared/src/__tests__/platform-process-single-source.test.ts` | 1 | TYPES | Re-checks barrel re-exports, which TypeScript imports already guarantee. | delete |
| D56 | `packages/video-production/src/__tests__/skill-footage-redaction.test.ts` | 4 | PROSE | Regex pins of SKILL.md wording plus script-exists check; wording-level. | KEPT: likely sole verifier of footage-redaction-skill scenarios (reviews/c2-same.md) |
| D57 | `tests/e2e/terminal.spec.ts` | 1 | DEAD | Entire test is test.fixme quarantined (issue #683); provides no signal currently. | KEPT: #683-quarantined regression test, not dead (reviews/c1-*.md) |
| D58 | `packages/client/src/__tests__/fixed-tick-conversion-equivalence.test.ts` | 1 | MOCKECHO, SRCTEXT | Meta-census of test names in other test files; fails only on test rename/add, no product behaviour. | KEPT: cross-file test census; no equivalent by construction (reviews/c3-cross.md M3) |
| D59 | `packages/client/src/__tests__/i18n-inline-other.test.ts` | 1 | SRCTEXT | Pins exact i18n translation strings/definition counts; failure means wording change. | KEPT: i18n copy guard, covering test unverified (reviews/c3-cross.md M3) |
| D60 | `packages/client/src/components/__tests__/OpenSpecActivityBadge.test.tsx` | 2 | TRIVDOM | Asserts Tailwind colour class names per phase; styling/refactor-sensitive. | delete |
| D61 | `packages/client/src/components/__tests__/PlaceholderSessionCard.test.tsx` | 3 | TRIVDOM, LOWVALUE | Trivial render/testid/class/text checks of placeholder card. | delete |
| D62 | `packages/client/src/components/__tests__/selected-card-fx.test.tsx` | 2 | TRIVDOM | Asserts CSS class/DOM structure of selected-card glow FX; cosmetic. | delete |
| D63 | `packages/client/src/components/preview/__tests__/PreviewOverlayView.webpage.test.tsx` | 2 | TRIVDOM | Header label/button text and no-fetch render of overlay; label wording, other overlay tests exist. | KEPT: overlay opens without fetch/embed before user action (reviews/c1-*.md) |
| D64 | `packages/client/src/hooks/__tests__/modelsRefreshed.test.ts` | 3 | MOCKECHO | Tests a local pure helper that mirrors a no-op; tautological, exercises no production code. | delete |
| D65 | `packages/client/src/lib/users/__tests__/users-text.test.ts` | 3 | PROSE, LOWVALUE | Asserts user-facing message text substrings; wording only. | KEPT: users-text copy pin, covering test unverified (reviews/c3-cross.md M3) |
| D66 | `packages/electron/src/__tests__/smart-startup.test.ts` | 9 | MOCKECHO | Tests a locally replicated decideStartup copy, not main.ts; detector covered by dependency-detector tests. | delete |
| D67 | `packages/extension/src/__tests__/bridge-plugin-emit-event.test.ts` | 4 | MOCKECHO | Tests a local copy of bridge branch, not production code; tautological. | delete |
| D68 | `packages/extension/src/__tests__/credentials-updated.test.ts` | 2 | MOCKECHO | Simulates handler inline with mocks; never imports bridge code; tautological. | delete |
| D69 | `packages/extension/src/__tests__/pi-dashboard-skill-spawn-docs.test.ts` | 4 | PROSE | Substring checks of skill documentation prose; wording only. | KEPT: sole verifier of pi-dashboard-skill spawn docs requirement (reviews/c2-same.md) |
| D70 | `packages/mcp-core/src/__tests__/service-key.test.ts` | 2 | TYPES | Asserts constant string and exports exist; types/imports already guarantee, rename-sensitive. | delete |
| D71 | `packages/server/src/__tests__/bulk-archive-handler.test.ts` | 1 | TYPES, MOCKECHO | Pure type-assignability check of a message literal; tsc already guarantees. | delete |
| D72 | `packages/server/src/__tests__/skip-wipe.test.ts` | 5 | MOCKECHO | Tests a local simulation of skip-wipe logic; real logic lives in hydration-state.ts with own tests. | delete |
| D73 | `packages/shared/src/__tests__/display-prefs.chat-motion.test.ts` | 2 | LOWVALUE, DUP | Checks default true and override merge of one pref; display-prefs and chat-motion hook/UI tests cover. | delete |
| D74 | `packages/shared/src/__tests__/no-raw-openspec-status-in-skills.test.ts` | 1 | DEAD | Sole test is it.skip (targets gitignored vendored skills); never runs. | KEPT: only artifact for openspec-detection raw-status lint scenario; deleting hides the gap (reviews/c3-same.md #9) |
| D75 | `packages/shared/src/__tests__/plugin-config-update-protocol.test.ts` | 2 | TYPES | Type-level union membership plus literal reads; tsc already guarantees it. | delete |
| D76 | `packages/shared/src/dashboard-plugin/__tests__/resource-page-section-slot.test.ts` | 2 | TYPES | Restates slot definition table and type equality; types already guarantee, refactor-sensitive. | KEPT: sole pin of resource-page-section descriptor, dashboard-shell-slots (reviews/c3-same.md #10) |
| D77 | `packages/video-production/src/__tests__/skill-hyperframes-showreel.test.ts` | 10 | PROSE | Regex content assertions on SKILL.md prose; wording/refactor only. | KEPT: likely sole verifier of hyperframes-showreel-skill scenarios (reviews/c2-same.md) |
| D78 | `tests/e2e/tool-created-files.spec.ts` | 1 | DEAD | Whole test is test.fixme quarantined (issue #683); never executes, no signal. | KEPT: #683-quarantined regression test, not dead (reviews/c1-*.md) |

## S — slow-tier candidates (21 files; admitted only per design D3: isolated median ≥ 10 s and non-vacuous)

| id | file | full-run s | isolated median s | executed | status |
|---|---|---:|---:|---:|---|
| S01 | `scripts/__tests__/async-semantics-mutation.test.mjs` | 502.8 | n/a | n/a | already listed |
| S02 | `packages/server/src/__tests__/recovery-offer.test.ts` | 89.4 | 90.4 | 8 | admitted |
| S03 | `packages/server/src/__tests__/shutdown-window-recovery.test.ts` | 60.3 | 74.8 | 11 | admitted |
| S04 | `scripts/__tests__/async-semantics-guards.test.mjs` | 55.0 | 14.7 | 13 | admitted |
| S05 | `scripts/__tests__/lint-ledger.test.mjs` | 51.8 | 34.2 | 6 | admitted |
| S06 | `packages/server/src/__tests__/large-resume-replay.test.ts` | 45.3 | 49.1 | 37 | admitted |
| S07 | `packages/craft-apps/src/__tests__/provision.test.ts` | 44.2 | n/a | n/a | dropped: project-relative path collides with packages/blender/src/__tests__/provision.test.ts (design D3) |
| S08 | `packages/server/src/__tests__/recovery-exit-intent.test.ts` | 43.8 | 74.4 | 11 | admitted |
| S09 | `packages/server/src/__tests__/git-worktree-lifecycle-ops.test.ts` | 41.5 | 55.1 | 113 | admitted |
| S10 | `packages/server/src/__tests__/pi-gateway-carrier-loss-target.test.ts` | 39.8 | 42.8 | 84 | admitted |
| S11 | `packages/server/src/__tests__/provisional-register-routing.test.ts` | 38.8 | 40.5 | 93 | admitted |
| S12 | `packages/server/src/__tests__/pid-namespace-store.test.ts` | 37.7 | 39.1 | 89 | admitted |
| S13 | `packages/server/src/__tests__/pid-target-contention-watchdog.test.ts` | 37.4 | 38.9 | 86 | admitted |
| S14 | `packages/server/src/__tests__/workflow-schema-real-cli.test.ts` | 37.1 | 62.9 | 8 | admitted |
| S15 | `scripts/__tests__/check-plugin-boundary.test.mjs` | 33.1 | 36.3 | 51 | admitted |
| S16 | `packages/server/src/__tests__/recovery-e2e.test.ts` | 27.2 | 43.6 | 2 | admitted |
| S17 | `packages/server/src/__tests__/contention-refusal-side-effects.test.ts` | 21.7 | 24.7 | 5 | admitted |
| S18 | `packages/kb-plugin/src/client/__tests__/useKbStats.test.tsx` | 20.5 | 23.0 | 39 | admitted |
| S19 | `packages/deck3d/src/ir/__tests__/e11-schema-validation.test.ts` | 19.6 | 54.7 | 44 | admitted |
| S20 | `packages/kb/src/__tests__/seed-engine-cli.test.ts` | 16.2 | 8.7 | 8 | dropped: isolated median < 10 s (design D3) |
| S21 | `packages/server/src/identity/__tests__/identity-d20-smoke.test.ts` | 15.4 | 18.3 | 10 | admitted |

Excluded from S: every slow file in `migrate-budget-assertions/inventory.md` (19), and `scripts/__tests__/biome-undeclared-dependencies.test.mjs` (gated by `RUN_CI_SCENARIOS`, runs in the ci-scenarios job).

## Task-time results (implementation)

### Admission (design D3, test-plan P1)

Three warm runs per file under the `test:parallel` HOME/localstorage wrapper with the lane switch on, one file at a time, wall-clock including vitest start-up (floor ~1 s for the `scripts` project). Medians in the S table. Notes:
- Runs overlapped with other local vitest runs for most files; contention only inflates a time, and every admitted file clears 10 s by >= 4 s. The one file near the line was re-run alone: S04 `async-semantics-guards` 14.7 / 13.4 / 15.3 s (earlier contended runs were killed by a concurrent run's mutation-journal reconcile, exit 143, and are not counted).
- S06 `large-resume-replay` failed 4 of 37 cases in all three contended runs and passed 37/37 in three quiet runs (49.6 / 49.1 / 47.9 s): admitted on the quiet runs.
- S20 `seed-engine-cli` 8.7 s median (15.7 / 8.7 / 8.3): dropped, below the bar.
- Admitted: 18 of 20 candidates (S02–S06, S08–S19, S21); S07 dropped earlier (path collision), S20 dropped (below 10 s). With S01 the manifest holds 19 entries.
- `npm run test:slow`: 19 files / 720 tests passed in 9 m 39 s.

### Deletions (design D7)

- Audit per row: `git grep -F` of the basename and an extensionless-stem import pattern outside `openspec/changes/archive/` and this change. Live consumers found: none. Comment-only pointers repointed (4.4): `spawn-correlation.test.ts` and `spawn-result-choice-warning.test.ts` (exemplar), `bridge-no-queue-mutation.test.ts`. Directory AGENTS rows/mentions removed: `agent-teams-plugin/src/client/__tests__/AGENTS.md`, `mcp-core/src/AGENTS.md`, `client/src/AGENTS.md`, `SessionCard.tsx.AGENTS.md`. Listings cleaned: `vitest.node-tests.ts` (6), `timings.json` (25 keys), `commit-windows-parity.sh` (2).
- `docs/qa/archived-proposal-smoke-inventory.md`: 26 references to deleted tests reworded by DocScribe.
- Residual basename hits (E30), all immutable historical records and accepted: `Prompt stories/**` (5 lines), `scripts/ab-context/runs-plain-language/B.kb-before-grep.1.jsonl` (1, a recorded transcript), and `scripts/__tests__/test-selection-data.test.mjs` (the E31 guard lists the deleted paths by design).
- `node scripts/knip-ratchet.mjs` after restoring D47: exports 231/231, types 189/189, files 0/0, duplicates 12/12.


### `npm test` wall time and result (task 5.3)

- Per-file durations of the 19 manifest files (S01 + 18 admitted), from the one full local run recorded above: 1,218 s of file time (S01 alone 503 s) leave `test:parallel` for local `npm test` and for PR runs that do not edit them. Estimated saving, not a controlled A/B: the machine ran other worktrees' suites, so a clean before/after wall-clock pair was not obtainable.
- After: `npm test` (boundary checks → `test:parallel`) ran 29 m 15 s wall on a loaded machine and stopped at the parallel phase (its `&&` chain). 108 test files failed in that run. Triage, by kind:
  - 30 passed when re-run alone (load).
  - 78 still failed alone; 65 of them fail identically on a pristine checkout of the merged base (`b3c93830c`) in the same worktree layout (missing workspace links such as `@blackbelt-technology/pi-dashboard-mcp-core`, `process.exit` from tooling tests, etc.): environment, not this change.
  - The 13 that failed only here were timing/perf files (`p95 < N ms`); 8 passed alone, 3 more passed in two consecutive runs, 2 fail on the pristine base too.
  - No failed file is in this change's diff, and none is a slow-tier, selector, workflow-contract or deleted-test file.
- The slow tier on its own: `npm run test:slow` passed (19 files / 720 tests, 9 m 39 s). The contract and selector suites touched here pass: `ci-affected-selection`, `nightly-tests-workflow`, `publish-workflow`, `real-process-project-guard`, `pnpm-migration` contract tests; `slow-tier-args`, `slow-tier-lane`, `select-affected-tests*`, `test-selection-data`, `rerun-failed-tests`.
