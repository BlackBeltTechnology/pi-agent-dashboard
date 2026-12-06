# Ship planning conventions to every project as pi-spec-driven patch v3

## Why

A review of Matt Pocock's MIT skills repo (`mattpocock/skills`, commit `f72828b`:
`to-tickets`, `tdd`, `domain-modeling`, `to-spec`) found four planning conventions
our OpenSpec artifacts lack: behaviour-sliced task groups with explicit blocking
edges, declared test seams, a gate for which design decisions deserve full write-up,
and proposals that synthesize decisions instead of re-interviewing. Two are real
defects today:

- `plan-proposal` step 3 folds test rows by **level** into trailing groups (e.g.
  `add-kb-semantic-annotation-plane/tasks.md` §8 "Tests folded from test-plan.md",
  `add-session-step-table/tasks.md` §12–13). Upstream `spec-driven`'s own `tasks`
  instruction forbids this ("Do NOT collect testing or documentation into a final
  group"), so our pipeline contradicts the schema it runs on.
- Scenarios carry a test level only; no artifact names the public interface (seam)
  a test observes, so tests drift onto internals.

The user wants these conventions delivered to **other projects** that use the
dashboard, not only this repo. `openspec/config.yaml` `rules:` are project-owned and
never distributed. The dashboard already distributes a schema: `pi-spec-driven`
(capability `openspec-workflow-schema`), generated from the package `spec-driven`
plus versioned patches (`CURRENT_PATCH = 2`), enabled per project, upgraded via
Update without downgrades. A patch v3 is the existing delivery channel.

## What Changes

- **Patch v3 (server).** `patchAndStampSchemaYaml` (`packages/server/src/openspec/workflow-schema.ts`)
  appends one delimited, generic "pi-spec-driven conventions" block to the
  `instruction` of three artifacts; `CURRENT_PATCH` becomes 3:
  - `proposal` — synthesize decisions already made; non-goals name what the user
    refused or deferred.
  - `design` — `## Seams under test` section; decision gate (full write-up only when
    hard to reverse AND surprising AND a real trade-off).
  - `tasks` — each `## N.` group is one behaviour slice end-to-end; a plain
    `Blocked by: none | N, M` line under each heading (not a checkbox, so not
    tracked); expand→migrate→contract exception for wide refactors; test tasks name
    their seam.
  Text is harness-neutral: no dashboard skill names, no repo paths.
- **Delivery semantics unchanged.** Patch-2 stamps report `outdated`; Update
  regenerates. Nothing is auto-upgraded. Changes pinned via `.openspec.yaml` keep
  their schema.
- **plan-proposal fold by behaviour.** Step 3 folds each automated scenario into the
  task group that owns the behaviour it verifies (category + exemplar + Triple kept);
  a trailing group holds only cross-group integration checks. Seams from
  `design.md` are confirmed once per change in plan-proposal's own `ask_user` step
  (scenario-design has no seam concept and is not changed).
- **Dogfood.** Enable `pi-spec-driven` in this repo through the dashboard's own
  Enable action (pins every active change to `spec-driven` first). Repo-only rules
  stay in `openspec/config.yaml` (mockup adoption, plan-proposal offer) plus one new
  repo `tasks` rule: when `design.md` marks a decision `(durable)`, add a task
  delegating its promotion into `docs/` to DocScribe (no ship-time step acts on it).

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `openspec-workflow-schema`: patch set gains v3 (planning conventions appended to proposal/design/tasks instructions); CURRENT_PATCH 2 → 3.
- `plan-proposal-orchestrator`: fold routes automated scenarios into the behaviour-owning task group, not trailing level groups; seams under test are confirmed during planning.

## Discipline Skills

- `doubt-driven-review` — patch v3 is distributed to other projects and stamped;
  its text becomes part of a published contract that every Update rewrites. Stress-
  test the wording and anchor strategy before it stands.
- `review-code` — server patch code and its tests; non-trivial change before commit.
- `scenario-design` — the patch must be verified against real generation
  (fork → patch → `schema validate`) and against stamp comparison (2 → 3 outdated).

## Impact

- `packages/server/src/openspec/workflow-schema.ts`, `workflow-schema-status.ts`
  (`CURRENT_PATCH`), their tests.
- `.pi/skills/plan-proposal/SKILL.md` (+ `SKILL.agent.md` mirror if present), step 3.
- `openspec/config.yaml` (`schema:` switch by Enable; one new `tasks` repo rule).
- Every active change in this repo gains `.openspec.yaml` `schema: spec-driven`
  via Enable's pin step (metadata only).
- Other projects: no effect until a user runs Update / Enable in Settings → OpenSpec.
- Committed `openspec/schemas/pi-spec-driven/` carries a CLI-version stamp; changes
  created in other worktrees before merge follow `pi-spec-driven` unpinned (see
  design Risks; re-run Enable's pin step after merging them).
- Docs: `docs/faq.md` workflow-schema entry, `docs/architecture.md` workflow-schema
  section (via DocScribe).
- Related: `refine-eng-disciplines-from-pocock` (review conformance block),
  `add-deepen-modules-and-domain-glossary-skills` (same decision-gate wording).
  This change is the source of truth for that wording (design D7); the siblings copy
  it verbatim. Not blocking either way.
