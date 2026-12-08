# Test Plan — add-workflow-schema-planning-rules-patch

Stage: apply (tasks.md present). No open clarification markers; the spec gaps raised by scenario-design were resolved by owner decisions (applied to design/specs/tasks) — see "Decisions applied".

Exemplars: `D` = `packages/server/src/__tests__/workflow-schema-dependencies-patch.test.ts`, `RC` = `packages/server/src/__tests__/workflow-schema-real-cli.test.ts`, `ST` = `packages/server/src/__tests__/workflow-schema-stamp.test.ts`, `CW` = `packages/shared/src/__tests__/spec-collateral-wiring.test.ts`, `SA` = `packages/shared/src/__tests__/openspec-status-all.test.ts`, `OT` = `packages/server/src/__tests__/openspec-tasks-parser.test.ts`.

Seams (design `## Seams under test`): **patch** = `patchAndStampSchemaYaml` via the exported generate path; **cli** = real `openspec schema fork` → patch → `schema validate`; **instr** = `openspec instructions <artifact> --change <c> --json`; **counters** = `openspec list --json`, `instructions apply --json`, `openspec-tasks.ts`, `countTasksFromContent`; **status** = `inspectWorkflowSchema`; **skill-text** = `.pi/skills/plan-proposal/SKILL.md` step 3 read through the `step()` helper of `CW`.

Real-CLI rows (S7–S9) skip, not fail, when `openspec` is absent (as `RC` does). Behavioural agent quality (does the model follow the text) and this repo's one-time dogfood operations (group 3) are manual-only.

## Scenarios

| id | Requirement | Class / technique | Triple (Input → Trigger → Expected observable) | Level | Disp. | Exemplar | Seam | Tasks group |
|---|---|---|---|---|---|---|---|---|
| S1 | openspec-workflow-schema: Patch v3 appends the planning conventions | edge / EP | pristine forked `spec-driven` yaml (stub CLI) → generate → read `proposal`,`design`,`tasks` `instruction` → each contains `<!-- pi-spec-driven:v3 -->` exactly 1×; `instruction.trimEnd()` ends with the block (block starts at the marker line, no content after); stamp `x-pi-dashboard.patch === 3`; `artifacts.length` equals the v2 count | L1 | automated | D | patch | 1 |
| S2 | openspec-workflow-schema: Patch v3 block is harness-neutral (≤16 lines) | edge / BVA | each of the 3 blocks → split on `\n` → `lines.length <= 16`, `lines[0] === "<!-- pi-spec-driven:v3 -->"`, `lines[1] === "Project conventions (pi-spec-driven):"` | L1 | automated | D | patch | 1 |
| S3 | openspec-workflow-schema: Patch v3 block is harness-neutral | edge / decision-table (3 artifacts × 6 tokens) | each block → search `plan-proposal`,`ship-it`,`DocScribe`,`ask_user`,`packages/`,`.pi/` → 0 matches in all 18 cells | L1 | automated | D | patch | 1 |
| S4 | openspec-workflow-schema: Design block overrides the upstream alternatives guidance | edge / literal | `design` block → contains verbatim `A decision gets full treatment only when it is hard to reverse, surprising without context, and the result of a real trade-off; mark it \`(durable)\`. Every other decision gets at most one line.` followed by `This replaces the 'alternatives for each decision' guidance above.`; upstream line `Include alternatives considered for each decision` still present above the marker | L1 | automated | D | patch | 1 |
| S5 | openspec-workflow-schema: Missing v3 anchor aborts generation | error-handling / decision-table (3 artifacts × 4 defects = 12 cells) | forked yaml mutated per cell (artifact absent / duplicated / `instruction` not a string scalar / marker already present) → generate → rejects with a message containing the artifact id and the failed-anchor name; repo tree byte-identical (no `openspec/schemas/pi-spec-driven`, no `.fork-staging-*`); stamp absent | L1 | automated | D | patch | 1 |
| S6 | openspec-workflow-schema: v2 behaviour unchanged by v3 (Patch v2 adds the dependencies artifact) | regression | stub-CLI generate → `dependencies` index < `tasks` index; `tasks.requires` equals `["specs","design","dependencies"]`; v1 line `When a full design.md is warranted (` present; the stamp assertion at `workflow-schema-dependencies-patch.test.ts:60` now compares to `CURRENT_PATCH` (=3) | L1 | automated | D / `workflow-schema-generate.test.ts` | patch | 1 |
| S7 | openspec-workflow-schema: Patch v3 appends the planning conventions (validates) | integration / fault | installed `openspec` → fork `spec-driven` → patch → `openspec schema validate pi-spec-driven` → exit 0, reports valid; no staging/backup dir remains | L1 (real-CLI vitest, skips when CLI absent) | automated | RC | cli | 1 |
| S8 | openspec-workflow-schema: Patch v3 appends the planning conventions (reaches authors) | integration | scratch project with `config.yaml` `schema: pi-spec-driven` and one change dir → `openspec instructions <artifact> --change c --json` for `proposal`, `design`, `tasks` → each `instruction` contains `<!-- pi-spec-driven:v3 -->` exactly 1× | L1 (real-CLI, skips when CLI absent) | automated | RC | instr | 1 |
| S9 | openspec-workflow-schema: Blocked-by line is not tracked | edge / EP | `tasks.md` = `## 1.` + `Blocked by: none` + 1 checkbox, `## 2.` + `Blocked by: 1` + 1 checkbox → `openspec list --json` `totalTasks === 2`; `openspec instructions apply --change c --json` `progress.total === 2`; `openspec-tasks.ts` parse → 2 tasks; `countTasksFromContent(content)` → `{ total: 2 }` | L1 (real-CLI for the first two, skips when absent; pure for the last two) | automated | RC; OT; SA | counters | 1 |
| S10 | openspec-workflow-schema: Blocked-by line variants are never counted | edge / EP | lines `Blocked by: none`, `Blocked by: 1`, `Blocked by: 1, 3`, `Blocked by:` (empty), indented `  Blocked by: 2` → `countTasksFromContent` and `CHECKBOX_RE` match 0 of them | L1 | automated | SA; OT | counters | 1 |
| S11 | openspec-workflow-schema: Patch 2 schema is outdated, not auto-upgraded | state-transition | schema stamped `patch: 2` on the same base, `CURRENT_PATCH = 3` → `inspectWorkflowSchema` → `status === "outdated"`; run Enable → `schema.yaml` bytes identical and no `.fork-staging-*` / `*.fork-backup-*` dir | L1 | automated | ST | status | 1 |
| S12 | openspec-workflow-schema: Patch 3 schema is current | state-transition | freshly generated v3 schema → `inspectWorkflowSchema` → `status === "current"` (not `outdated`) | L1 | automated | ST | status | 1 |
| S13 | openspec-workflow-schema: Newer-patch schema is never rewritten | state-transition | stamp `patch: 4` with `CURRENT_PATCH = 3` → `inspectWorkflowSchema` → `status === "newer"`; Update and Enable → `schema.yaml` bytes identical | L1 | automated | ST | status | 1 |
| S14 | openspec-workflow-schema: Patch v3 blocks carry the convention tokens | edge / literal | `proposal` block → contains `non-goals`; `design` block → contains `## Seams under test`, `(new)`, `(durable)`; `tasks` block → contains `Blocked by: none`, `Blocked by: <group numbers>`, `expand`, `migrate`, `contract` (case-sensitive) | L1 | automated | D | patch | 1 |
| S15 | plan-proposal-orchestrator: Test lands in the behaviour's group (skill text) | edge / literal | step 3 flattened → contains `group owning` phrase and `integration group`; still contains `L1`,`L2`,`L3`,`electron`,`ci`, `exemplar`, `Triple`, fold-completeness and parser-safety text; contains no rule folding by level into trailing groups | L1 | automated | CW | skill-text | 2 |
| S16 | plan-proposal-orchestrator: tasks.md stays parser-safe | edge / literal | step 3 flattened → contains `openspec list --json` and `totalTasks`; contains no `openspec status --change` task-count claim | L1 | automated | CW | skill-text | 2 |
| S17 | plan-proposal-orchestrator: `Blocked by:` line permitted, not required | edge / literal | step 3 → contains `Blocked by:` next to preserve/permit wording; no `require`/`MUST` next to it | L1 | automated | CW | skill-text | 2 |
| S18 | plan-proposal-orchestrator: Seams confirmed before the fold | state-transition / literal | step 3 → index of `Seams under test` > index of `scenario-design` and < index of the fold instruction; mentions `ask_user`, once per change, seam named in each folded task, and states the `scenario-design` gap gate is not used; states the seam of a row is inferred from its observable | L1 | automated | CW | skill-text | 2 |
| S19 | plan-proposal-orchestrator: Test outside the seams is surfaced | edge / literal | step 3 → says a row reachable through no listed seam is raised as a missing seam / internal-coupled test and is not folded until answered | L1 | automated | CW | skill-text | 2 |
| S20 | plan-proposal-orchestrator: No seams section keeps current behaviour | decision-table (section present/absent) / literal | step 3 → conditional on `design.md` having `## Seams under test`; states planning proceeds as before without the section | L1 | automated | CW | skill-text | 2 |
| S21 | plan-proposal-orchestrator: neighbouring wiring tests stay green after the step-3 rewrite | regression | `spec-collateral-wiring.test.ts` (W1–W4) and `explore-mockup-adoption-wiring.test.ts` → all pass | L1 | automated | CW | skill-text | 2 |
| S22 | plan-proposal-orchestrator: Test lands in the behaviour's group / cross-group → integration (agent behaviour) | adversarial | tasks.md with groups 1–3 and test-plan rows citing group 2, and one citing groups 1+3 → run `plan-proposal` → the first row's task is in `## 2.`; the cross row's task is in a final integration group; no group made only of earlier-group tests | — | manual-only | — | skill-text (behavioural) | 2 |
| S23 | plan-proposal-orchestrator: seam confirmation is actually asked (agent behaviour) | adversarial | design with 2 seams + one row whose observable is only reachable via a module-internal fn → run `plan-proposal` → one `ask_user` lists both seams then asks add-seam vs retarget; zero test tasks for that row until answered | — | manual-only | — | skill-text (behavioural) | 2 |
| S24 | Authors follow the v3 blocks (agent behaviour) | quality | new change drafted in this repo on the patch-3 schema → artifacts have `## Seams under test`, a `Blocked by:` line under every group, `(durable)` only on gate-passing decisions | — | manual-only | — | — | 3 |
| S25 | Repo Enable dogfood (design D6) | process / state | `/tmp/os-before.json` captured → `POST /api/openspec/workflow-schema {action:"enable"}` → `config.yaml` has `schema: pi-spec-driven`; `schema.yaml` stamp `patch: 3`; every previously file-less active change has `.openspec.yaml` `schema:` equal to the stamp's `previousDefault` | — | manual-only | — | — | 3 |
| S26 | Enable leaves task counts identical | regression | `/tmp/os-before.json` vs `/tmp/os-after.json` → `totalTasks`/`completedTasks` identical for every active change | — | manual-only | — | counters | 3 |
| S27 | Repo `tasks` rule visible (design D6) | edge / literal | `openspec/config.yaml` rule added → `openspec instructions tasks --change <any> --json` → `rules` contains the `(durable)` → DocScribe rule text | — | manual-only | — | instr | 3 |
| S28 | Docs updated | doc | `grep -n "patch v3" docs/faq.md docs/architecture.md` → ≥1 hit in each | — | manual-only | — | — | 1 |

## Integration group

None required: no automated row spans several groups (S9 touches shared + server counters but belongs to group 1).

## Decisions applied

Owner accepted every recommendation (applied to `design.md`, `specs/**`, `tasks.md`):
- G1 literal tokens per block fixed (spec + design D1, S14 / task 1.1).
- G2 `current` and `newer` scenarios for patch 3 added (S12, S13).
- G3 plan-proposal infers a row's seam from its observable against the confirmed seam list; no seam column in `test-plan.md`.
- G4 MODIFIED requirement now says `openspec list --json`.
- G5 "unchanged" = `schema.yaml` byte-identical + no staging/backup dir (S11, S13).
- G6 group-3 rows (S25–S27) and S24 are manual-only, no persistent test.
- G7 real-CLI rows skip when `openspec` is absent.

## New infra needed

None. Real-CLI rows reuse the `RC` skip-when-absent pattern and its scratch-project helper.
