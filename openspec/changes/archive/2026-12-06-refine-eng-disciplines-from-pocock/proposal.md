# Refine engineering-discipline skills with techniques from mattpocock/skills

## Why

A side-by-side read of Matt Pocock's MIT skills repo (`mattpocock/skills`, commit
`f72828b`, 2026-12-05) against our skills found concrete, small techniques ours
lack. Each fixes an observed weakness:

- `systematic-debugging` says only "Reproduce deterministically" — no ladder for
  building a reproduction loop, no minimisation, no technique for flaky bugs, and a
  single hypothesis (anchors on the first idea).
- TDD guidance (`implement/references/code-discipline.md` §4, `scenario-design`)
  says "MUST fail" but does not forbid tautological assertions (expected value
  recomputed the way the code does), horizontal test-first slicing, or mocking own
  modules.
- `review-code` / the ship-it reviewer mix spec conformance and code standards in one
  ranked verdict, so a style finding can mask a missing requirement; unrequested
  behaviour (scope creep) is not a named finding.
- `code-simplification`'s "unnecessary abstraction" row has no decider; reviewers
  argue taste.
- `interview-me` asks the user for facts the agent could look up.
- `ship-change` opens PRs with a one-line `printf` body: no summary, evidence or
  risk statement.
- `skill-creator` lacks the context-load vs cognitive-load and completion-criteria
  guidance from Pocock's `writing-for-agents`.

## What Changes

- **systematic-debugging** — Phase 1 becomes "build a loop before any theory": an
  ordered ladder (failing vitest → curl `:8000` → Playwright → replay captured
  WS/HTTP payload → throwaway harness → `git bisect run` → old-vs-new diff), exit
  criterion one already-run command that is red-capable on *this* symptom,
  deterministic (flaky bugs: raise the reproduction rate, stated as N failures in M runs), cheap to
  rerun (fastest rung first); no buildable loop → stop and ask the user; minimise
  until every element is load-bearing. Phase 3 lists 3–5 ranked falsifiable hypotheses
  before testing any (shown to the user, non-blocking). Red flag: untagged debug
  logs (tag `[DEBUG-xxxx]`, grep out before commit).
- **implement / code-discipline.md §4** — independent expected values; vertical
  slices (one test → minimal code → repeat); mock only system boundaries; assert
  through the public interface.
- **scenario-design** — guardrail: an EXPECTED OBSERVABLE is a literal or spec value,
  never a formula mirroring the implementation.
- **review-code + ship-it reviewer prompt** — conformance findings (missing,
  contradicting, **unrequested behaviour**) each quote the requirement/task line and
  are reported in a separate, always-present `Spec conformance` block (`none` when
  empty), never reranked against standards findings; `parseReviewReply` gains
  `hasConformanceBlock` so a missing block is reported as a gap; a smell baseline (Duplicated Code, Feature Envy, Data Clumps,
  Primitive Obsession, Shotgun Surgery, Speculative Generality, Middle Man) at
  `suggestion` severity; diff = `git diff --merge-base <base>` + untracked files,
  abort on empty diff (inline loop only — `review-code/SKILL.md` is inlined into the
  gate prompt, so the gate's three-dot Scope section overrides).
- **code-simplification** — deletion test for pass-through wrappers; one adapter =
  hypothetical seam unless it is a test or system-boundary seam; judge an abstraction by leverage (behaviour hidden per thing a
  caller must learn). Design-It-Twice noted under "When NOT to use" as redesign.
- **interview-me** — facts are the agent's, decisions are the user's (look up
  before asking); for lookup-able facts, phrase so a bare "yes" accepts the guess (decisions keep
  Step 5's explicit confirmation); name term drift against
  docs/code.
- **doubt-driven-review** — RECONCILE class 3 (valid trade-off) is filtered by the
  canonical gate (a filter, not a new class), copied verbatim from
  `add-workflow-schema-planning-rules-patch` design D7: "A decision gets full treatment
  only when it is hard to reverse, surprising without context, and the result of a real
  trade-off; mark it `(durable)`. Every other decision gets at most one line."
- **ship-change** — PR body from a template written to `/tmp/pr-body-<change>.md`
  (`--body-file`): `## Summary` (smallest view: Mermaid/diff sketch from
  `design.md`, read from the archive dir), `## Evidence` (test-plan scenario now green / screenshot),
  `## Merge Danger` (one-way/two-way door + blast radius), footer with the change
  name and deferred-QA line.
- **skill-creator** (authoring-toolkit) — section on writing for agents: context
  vs cognitive load, one trigger per branch, explicit completion criteria, prune
  no-op lines.
- **Attribution** — `packages/eng-disciplines/NOTICE` and README credit
  `mattpocock/skills` (MIT); authoring-toolkit `NOTICE` likewise.
- Edits to `systematic-debugging` ladder wording, `code-discipline.md` §4,
  `interview-me`, `code-simplification`, `doubt-driven-review` and `skill-creator` have
  no delta-spec requirement (text-only, verified by skill-text tests).
- Every `SKILL.agent.md` condensed mirror is updated with its `SKILL.md`.
- Out of scope: `session-log-analyzer` retro categories (user-global skill, not in
  this repo — follow-up outside the repo); new skills (see
  `add-deepen-modules-and-domain-glossary-skills`); OpenSpec schema conventions (see
  `add-workflow-schema-planning-rules-patch`). Rejected: Pocock's batched question
  rounds (conflict with interview-me's one-at-a-time rule), user-confirmed seams
  before every test (blocks autonomous apply), "refactoring belongs to code-review".

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `debugging-skills`: root-cause skill requires a red-capable feedback loop, minimisation and ranked hypotheses.
- `local-review-gate`: review rubric reports spec conformance (incl. scope creep) in its own block; reviewer reply carries it.
- `scenario-design-discipline`: expected observables are independent of the implementation.
- `ship-workflow`: ship-change PR body carries Summary, Evidence and Merge Danger.

## Discipline Skills

- `review-code` — non-trivial edits to the review rubric and its prompt generator
  (`review-prompt.ts`); review before commit.
- `doubt-driven-review` — the separate conformance block changes what the ship gate
  reports; stress-test that it cannot weaken blocking routing (guarded by regression
  pins in `review-gate.test.ts`).
- None of security-hardening / performance-optimization / observability apply: text
  edits plus one prompt generator, no new endpoint or untrusted input.

## Impact

- `packages/eng-disciplines/.pi/skills/{systematic-debugging,review-code,code-simplification,interview-me,doubt-driven-review,scenario-design}/SKILL.md` (+ `SKILL.agent.md` where present) and their `SKILL.md.AGENTS.md` rows, `NOTICE`, `README.md`, `AGENTS.md`; new `src/__tests__/discipline-skill-text.test.ts`.
- `.pi/skills/implement/references/code-discipline.md` (+ `.AGENTS.md` row).
- `.pi/skills/ship-it/scripts/{review-prompt.ts,review-gate.ts}` + tests (per-class summary contract kept; `hasConformanceBlock` added), `.pi/skills/ship-it/SKILL.md` step 7 (+ `SKILL.agent.md`), `.pi/skills/AGENTS.md` rows.
- `.pi/agents/CodeReviewer.md` (reply-tail ordering).
- `.pi/skills/ship-change/SKILL.md` (+ `SKILL.agent.md`, `.AGENTS.md` row); new `.pi/skills/ship-it/scripts/__tests__/ship-change-text.test.ts`.
- `packages/authoring-toolkit/.pi/skills/skill-creator/SKILL.md`, `NOTICE`.
- Overlap: `add-microservice-pattern-selection-skill` and `add-deepen-modules-and-domain-glossary-skills` also edit eng-disciplines `README.md`/`AGENTS.md`/`NOTICE` (row-level, merge-trivial); the deepen change adds the same `mattpocock/skills` `f72828b` NOTICE entry — whichever lands second extends it — and touches `code-simplification` and `doubt-driven-review` text (decision-record location is its call). `add-ai-pr-description` is the dashboard UI PR dialog, not ship-change — no overlap.
- Runtime code changes: reviewer prompt text and one advisory parser flag (`hasConformanceBlock`, never affects routing or `malformed`). Rollback = revert.
