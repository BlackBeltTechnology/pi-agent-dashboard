# Design — pi-spec-driven patch v3

## Context

See proposal.md — Why. Current patch set (`workflow-schema.ts:367`
`patchAndStampSchemaYaml`): v1 rewrites one anchor line in `design.instruction`;
v2 inserts the `dependencies` artifact and extends `tasks.requires`. Every
generation starts from a fresh `openspec schema fork spec-driven` in a scratch
root, so patches always apply to pristine upstream text (no idempotency concern).
Stamp comparison (`workflow-schema-status.ts`) makes a patch-2 stamp `outdated`
once `CURRENT_PATCH = 3`; Update regenerates, nothing auto-upgrades.

Upstream `tasks.instruction` (verified against the OpenSpec 1.14.3 package
`spec-driven` schema, the version the dashboard resolves) already requires each
group to land its own tests/docs and forbids a trailing tests group ("Do NOT
collect testing or documentation into a final group"). It does not ask for
behaviour slicing, blocking edges, or seams. Upstream `design.instruction` says
"Include alternatives considered for each decision" — D4 overrides that.

## Goals / Non-Goals

**Goals:** distribute four generic planning conventions to any project on
`pi-spec-driven`; align this repo's `plan-proposal` fold with them; dogfood.

**Non-Goals:** a GLOSSARY or ADR directory (rejected — see Decisions D4); a
wayfinder-style decision map (change-level edges already exist in
`dependencies.yaml` + `openspec-deps-gate.ts`); fresh implementer per group;
a `check-conventions.mjs` hard gate for the new sections; auto-Update of
outdated schemas.

## Seams under test

- `patchAndStampSchemaYaml(yamlText, stamp)` (module-internal, exercised through
  the exported generate path used by existing `workflow-schema` tests) — catches
  missing/duplicated blocks, anchor aborts, stamp value; misses CLI behaviour.
- Real generation against the installed CLI (`openspec schema fork` → patch →
  `openspec schema validate pi-spec-driven`) — catches a patched schema the CLI
  rejects; misses instruction wording quality.
- `openspec instructions <artifact> --change <c> --json` in a scratch project whose
  `config.yaml` sets `schema: pi-spec-driven` and which has a change dir (the CLI
  rejects the call without `--change`) — catches that the block actually reaches
  authors; misses nothing structural.
- Task counters: `openspec list --json` (`totalTasks`/`completedTasks`),
  `openspec instructions apply --change <c> --json` (`progress.total`),
  `openspec-tasks.ts` and the shared local counter `countTasksFromContent` — catch a `Blocked by:`
  line being counted. (`openspec status --json` emits no task counts; do not use
  it for this.)
- `inspectWorkflowSchema` status (existing seam) — catches 2 → 3 `outdated`,
  a fresh patch-3 stamp reading `current`, and a patch-4 stamp reading `newer`
  (never rewritten; the Rollback path relies on it).

Real-CLI tests (fork/validate/instructions/list/apply) skip, not fail, when
`openspec` is absent, like `workflow-schema-real-cli.test.ts`. This repo's own
Enable/config switch (group 3) is a one-time repo operation with no persistent
test: it is verified manually by the commands in tasks 3.1–3.3.

## Decisions

### D1 — Append a delimited block; do not rewrite upstream lines (durable)

Each of `proposal`, `design`, `tasks` gets one block appended to the end of its
`instruction` scalar:

```
<!-- pi-spec-driven:v3 -->
Project conventions (pi-spec-driven):
- …
```

Anchor = the artifact exists exactly once and its `instruction` is a string
scalar; anything else aborts generation (same contract as v1/v2: a stamp never
claims an unapplied patch). The block is also asserted absent before append (a
base that already carries it aborts — defends against a future upstream adopting
the marker). The appended block, starting with the marker line, is the last content
of the instruction. Each block must contain fixed literal tokens, asserted
case-sensitively so a block cannot silently drop a convention: `proposal` →
`non-goals`; `design` → `## Seams under test`, `(new)`, `(durable)`; `tasks` →
`Blocked by: none`, `Blocked by: <group numbers>`, `expand`, `migrate`, `contract`.
"Line" for the 16-line cap = newline-separated line of the
appended block, marker line included (one cap, here, in the spec and in task 1.1).

*Alternatives:* (a) line-anchored rewrite like v1 — brittle: OpenSpec edits these
paragraphs between releases (e.g. the Open Questions text); every upstream
wording change would abort generation for all users. (b) `config.yaml` `rules:` in
each project — project-owned file, the dashboard must not rewrite it, and rules
are not distributed. (c) Separate template files — templates shape output, not
author guidance; wrong layer. Appending survives upstream rewording and still
fails loudly on structural change (artifact renamed/removed).

### D2 — Block text is harness-neutral

No dashboard skill names (`plan-proposal`, `DocScribe`), no repo paths, no
`ask_user`. Other projects may run OpenSpec without these. Repo-specific wiring
lives in this repo's `config.yaml` rules and skills.

### D3 — `Blocked by:` is a plain line, not a checkbox or token

Upstream `tasks.instruction` says "A line with no checkbox is not tracked at all".
Verified on OpenSpec 1.14.3 in a scratch change: a `Blocked by:` line under a
`## N.` heading leaves `openspec list --json` `totalTasks` and
`openspec instructions apply --change <c> --json` `progress.total` unchanged
(`openspec status --json` emits no task counts at all). The shared local
counter `countTasksFromContent` (`packages/shared/src/openspec-status-all.ts:190`,
`TASK_LINE_PATTERN` at `:187`; consumed via `countEntryTasks` in
`packages/shared/src/openspec-poller.ts:431`) does not match the line; neither does
`CHECKBOX_RE` in `packages/server/src/openspec/openspec-tasks.ts:63`. Task 1.5 pins all four counters. Values: `none` or comma-separated
group numbers. The generated block asks authors to write the line under every group
(`none` when independent); `plan-proposal` permits and preserves it but does not
require it.

### D4 — Decision gate inside design.md, no ADR directory (durable)

Full treatment only when hard to reverse AND surprising without context AND a real
trade-off; such decisions are marked `(durable)`. The `design` block states this
explicitly as superseding upstream's "alternatives for each decision" line (which
stays above the appended block), so authors do not get contradictory guidance.
See D7 for the canonical gate sentence. Archived `design.md` is already
immutable history; a parallel `docs/adr/` for change decisions would duplicate it
(`docs/adr/` stays only for decisions made outside any change; see
`add-deepen-modules-and-domain-glossary-skills` D1). This repo promotes
`(durable)` decisions into `docs/` through a DocScribe task added at planning time
(repo `tasks` rule, D6). Other projects
decide their own promotion.

### D5 — plan-proposal folds by behaviour, keeps category metadata

Each `automated` row goes into the `## N.` group owning the behaviour it verifies
(matched by the requirement/scenario the row cites, else by the confirmed seam its observable is reached through, which `plan-proposal` infers from the row's observable; `test-plan.md` and `scenario-design` carry no seam column).
Category table, harness exemplar, Triple and manifest reference are unchanged.
A final group may hold only integration checks spanning several groups.
Fold-completeness gate and parser-safety are unchanged. Seams from
`## Seams under test` are confirmed once per change in `plan-proposal`'s own
`ask_user` step before folding (`scenario-design`'s gate only collects spec gaps
and has no seam concept — `packages/eng-disciplines/.pi/skills/scenario-design/SKILL.md:98-114`;
it is a separately published package and is not changed here). The same step lists
rows whose observable is reachable through no listed seam. This is one confirmation
per change, not per test (`refine-eng-disciplines-from-pocock` rejects the
per-test variant). Folded test tasks name their seam in prose.

### D6 — Dogfood through the product's own Enable action

Switch this repo with `POST /api/openspec/workflow-schema` (action `enable`) /
Settings → OpenSpec, not by hand: Enable pins every active change lacking
`.openspec.yaml` to `spec-driven`, so in-flight changes keep their workflow.
New changes here then also get the v2 `dependencies` artifact, which ship-it's
deps gate already reads. Repo `config.yaml` keeps its two rules and gains one under `tasks:`: when
`design.md` marks a decision `(durable)`, add a task delegating its promotion into
`docs/` to DocScribe. The rule sits under `tasks` (not `design`) because
`rules.tasks` is what `openspec instructions tasks` shows when tasks are planned,
so the promotion becomes an ordinary checkbox task; no ship-change/ship-it step
acts on `(durable)` and none is added here.

## Risks / Trade-offs

- [Upstream drops or renames an artifact] → generation aborts with a named
  anchor error; status stays at the previous schema (existing swap rollback).
- [Instruction bloat lowers author adherence] → each appended block capped at 16
  lines (newline-separated, marker line included); a scenario and task 1.1 assert it.
- [Committed `openspec/schemas/pi-spec-driven/` is stamped `spec-driven@1.14.3`;
  CI, docker or a teammate with a different CLI sees `newer`/`outdated` (or
  `conflict`/`incompatible`)] → existing stamp-comparison semantics, never a
  downgrade; whoever sees `outdated` runs Update and commits the result.
- [Changes created in live worktrees (`git worktree list`: `.worktrees/os-*`) have
  no `.openspec.yaml` and merge later] → they silently follow `pi-spec-driven` and
  need `dependencies.yaml` (main spec, "Enable pins file-less changes": known
  limitation, reported in `unpinnedChanges`); after merging those branches run
  Enable's pin step again (or add `.openspec.yaml` by hand).
- [The v2 scenario's `patch: 2` stamp clause is dropped from the MODIFIED block] →
  intentional: a v2 stamp assertion is false once `CURRENT_PATCH = 3`; the stamp
  is asserted by "Patch v3 appends the planning conventions" (`patch: 3`).
- [Teammates on patch-2 dashboards see `newer`] → existing no-downgrade semantics;
  they upgrade the dashboard.
- [Behaviour slicing makes some tasks.md longer] → accepted; upstream already
  mandates per-group tests.
- [Enable here touches many `.openspec.yaml` files] → metadata-only, committed in
  one commit; reverting the commit restores the old state.

## Migration Plan

1. Land server patch v3 + tests; restart server.
2. Update plan-proposal step 3.
3. Enable `pi-spec-driven` in this repo; commit `openspec/schemas/pi-spec-driven/`,
   `config.yaml`, pinned `.openspec.yaml` files together.
4. Other projects: Settings → OpenSpec shows `outdated` → user clicks Update.

**Rollback:** revert the server commit (CURRENT_PATCH back to 2 — patch-3 stamps
then read `newer` and are never touched; a user can Remove/Disable). In this
repo, Disable restores the previous default; revert the plan-proposal edit.

## D7 — Canonical three-criteria decision-gate wording (durable)

This change is the source of truth. The gate sentence, copied verbatim by
`add-deepen-modules-and-domain-glossary-skills` (domain-glossary skill) and
`refine-eng-disciplines-from-pocock` (RECONCILE), is:

> A decision gets full treatment only when it is hard to reverse, surprising without
> context, and the result of a real trade-off; mark it `(durable)`. Every other
> decision gets at most one line.

The patch-v3 `design` block adds one block-local sentence after it: "This replaces
the 'alternatives for each decision' guidance above." The criteria words ("hard to
reverse", "surprising without context", "the result of a real trade-off") and the
`(durable)` marker must match across all three changes; conformance is checked by
each change's skill-text/server test asserting those three phrases.

## Open Questions

- None blocking. The gate sentence is fixed in D7 and the literal tokens per block
  in D1; the remaining block prose follows the spec bullets and is finalised in the
  doubt-review cycle of plan-proposal **before task 1.2 starts** (1.1's tests assert
  marker, stamp, length, neutrality, anchors, D7 sentences and the D1 tokens — not
  other prose).
