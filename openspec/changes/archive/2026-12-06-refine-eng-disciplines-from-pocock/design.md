# Design — refine eng-disciplines from mattpocock/skills

## Context

See proposal.md — Why. Source: `mattpocock/skills` @ `f72828b` (MIT), files
`skills/engineering/{diagnosing-bugs,tdd,code-review,codebase-design}/`,
`skills/productivity/{grilling,writing-for-agents}/`, `skills/engineering/pr/`,
`skills/engineering/domain-modeling/ADR-FORMAT.md`. All edits are skill-body text
except the ship-it reviewer prompt generator (`.pi/skills/ship-it/scripts/review-prompt.ts`),
whose reply format is parsed by `review-gate.ts` (`B<n>` ids, `BLOCKING_COUNT`,
`VERDICT`, sweep table keyed by `DEFECT_CLASSES`).

## Goals / Non-Goals

**Goals:** adopt the techniques listed in proposal.md as additions to existing
sections; keep every skill's `description` (triggers) unchanged so no trigger fight
with openspec verbs appears.

**Non-Goals:** new skills; renaming skills; changing severity routing, round caps
or the eight `DEFECT_CLASSES`; a second reviewer subagent; porting Pocock's batched
question rounds, seam confirmation before every test, or `hitl-loop.template.sh`.

## Seams under test

- `buildReviewPrompt(...)` output (`review-prompt.ts`, existing `review-prompt.test.ts`)
  — catches missing conformance-block instruction (incl. `none` when empty), the
  inline-only scope sentence, determinism; misses reviewer compliance.
- `parseReviewReply(text)` in `review-gate.ts` (existing `review-gate.test.ts`) — new
  `hasConformanceBlock` field (red-first); a `B` finding inside the block still routed
  as blocking is a regression pin (passes pre-change); misses wording. The exact-shape
  `toEqual` at `review-gate.test.ts:251` must gain the new field.
- NEW skill-text guard `packages/eng-disciplines/src/__tests__/discipline-skill-text.test.ts`
  (existing `skill-text.test.ts` covers only reverse-spec-for-rebuild) — asserts the
  adopted rules in systematic-debugging (ladder rungs each carry `Use when`),
  scenario-design, `.pi/skills/implement/references/code-discipline.md` §4,
  review-code, code-simplification, interview-me and skill-creator, plus one
  `description:` regression pin per edited skill (descriptions stay unchanged); catches
  removal; misses quality of prose.
- NEW `.pi/skills/ship-it/scripts/__tests__/ship-change-text.test.ts` — asserts
  `ship-change/SKILL.md` §5 (section-scoped slice; the pitfall line elsewhere legitimately
  contains `--body "$(`) uses `--body-file`, the three headings in order, `n/a — <reason>`,
  the Evidence source rule, and no `printf`/unquoted-heredoc body.
- Existing `.pi/skills/ship-it/scripts/__tests__/skill-contract.test.ts` — gains
  assertions for ship-it `SKILL.md`/`SKILL.agent.md` step 7 (missing conformance block
  noted, prose only) and `.pi/agents/CodeReviewer.md` (conformance block before sweep).
- Existing `packages/eng-disciplines/src/__tests__/doubt-review.test.ts` — gains the
  RECONCILE class 3 gate assertions for doubt-driven-review (one guard per skill).
- Existing `packages/eng-disciplines/src/__tests__/package-wiring.test.ts` — attribution
  in NOTICE / README.

## Decisions

### D1 — Conformance block is presentation, not routing (durable)

The reviewer reply gains a `## Spec conformance` block **before** the sweep table,
listing missing / contradicting / unrequested-behaviour findings, each quoting the
requirement or task line; the block is always present and reads `none` when empty, so
a clean reply is never recorded as a gap. Presence is detected as a markdown heading
line `Spec conformance` (a `hasConformanceBlock` flag next to `hasSweepSummary`;
a table row mentioning the phrase does not match). The heading match is tolerant: any level 1–6,
case-insensitive, trimmed, ignoring surrounding `*`/`_`/backticks and a trailing `:`; it is not
fence-aware and a plain-text line without `#` does not match (advisory flag: a false positive
costs nothing, a false negative only adds a gap note). Gap is recorded, as prose rules in ship-it `SKILL.md`/`SKILL.agent.md` (no code path writes it), in the ship-it
step-7 round record and the step-4.5 report, the same place as a missing sweep table.
`.pi/agents/CodeReviewer.md` restates the reply tail and gets the same ordering. Findings inside it keep the normal severity labels and
`B<n>` ids, so `review-gate.ts` routes them exactly as today (it scans the whole
reply for `B` ids). The "Spec and task conformance" sweep-table row stays (the
eight-class contract is unchanged). *Alternative:* a second isolated `@review`
subagent for the spec axis (Pocock's two parallel sub-agents) — doubles reviewer
cost per round and adds a merge step to the gate; rejected for now. *Alternative:*
separate `CONFORMANCE_COUNT` line — new parser surface for no routing benefit;
rejected.

`review-code/SKILL.md` is inlined verbatim into the gate prompt (`RUBRIC_PATH`,
`review-prompt.ts:64-72`). New inline-loop diff rules (`git diff --merge-base`,
abort on empty) are therefore fenced "inline use only; the ship gate's Scope section
overrides" so they cannot contradict the gate's three-dot range. The smell baseline
also grows the gate prompt slightly; accepted.

### D2 — Additive edits, mirrors in lockstep

Each adopted rule lands as bullets in an existing section (no restructure).
Where a `SKILL.agent.md` condensed mirror exists (`code-simplification`,
`doubt-driven-review`, `ship-change`), the same rule is added there in condensed
form in the same task.

### D3 — Debugging ladder uses this repo's tools

The loop ladder names repo-native means (vitest + tee/grep convention,
`curl http://localhost:8000`, Playwright `tests/e2e`, replay of a captured WS/HTTP
payload when one exists, throwaway harness, `git bisect run`, old-vs-new diff), each
rung stating when it applies; fastest viable rung first, no fixed time bound. When no
rung yields a red-capable command the skill stops and asks the user (upstream
`diagnosing-bugs` does the same). Keeps the existing scenario "example matches repo convention".
Pocock's generic HITL script is mentioned as an option for Electron-only UI bugs
without vendoring it.

### D4 — PR body via file

`ship-change` already documents that backticks inside `--body "$(...)"` break bash.
The template is written to `/tmp/pr-body-<change>.md` by a quoted heredoc (`<<'EOF'`) or the Write tool
(an unquoted heredoc would reintroduce backtick substitution) and passed with `--body-file`.
The file is overwritten each run. Sections are filled from `design.md` /
`test-plan.md`, read from `openspec/changes/archive/<date>-<change>/` because step 3
archives before step 5 opens the PR; a section with no source
says `n/a — <reason>` rather than being dropped (Evidence lists the ids of `automated` test-plan rows whose test task is checked in the archived `tasks.md`; none → `n/a — <reason>`), so every PR has the same shape.

## Risks / Trade-offs

- [Reviewer ignores the new block] → absence is not a failure (mirrors the
  missing-sweep-summary rule); routing unaffected.
- [Skill bodies grow] → each addition ≤6 lines; verified by diff review.
- [Smell baseline produces noise] → `suggestion` severity only, repo conventions
  override.

## Migration Plan

Text edits; no data. Published package `@blackbelt-technology/pi-dashboard-eng-disciplines`
gets a minor bump at next release (release-cut handles versions).
Rollback: revert the commit.
