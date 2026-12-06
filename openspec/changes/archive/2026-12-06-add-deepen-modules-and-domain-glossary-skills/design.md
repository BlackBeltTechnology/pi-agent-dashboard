# Design — deepen-modules and domain-glossary skills

## Context

See proposal.md — Why. Sources: `mattpocock/skills` @ `f72828b`:
`skills/engineering/improve-codebase-architecture/{SKILL.md,HTML-REPORT.md}`,
`skills/engineering/codebase-design/{SKILL.md,DEEPENING.md,DESIGN-IT-TWICE.md}`,
`skills/engineering/domain-modeling/{SKILL.md,GLOSSARY-FORMAT.md,ADR-FORMAT.md}`.
Only `improve-codebase-architecture` depends on other skills through the Claude-Code
`Skill` tool (`codebase-design` at SKILL.md:13, `grilling` + `domain-modeling` at
SKILL.md:64); `codebase-design` and `domain-modeling` have no such dependency. Ours
route to `interview-me` and `doubt-driven-review` and use plain skill names.

Candidate review (why only these two): `prototype` UI branch overlaps
`frontend-mockup-loop`; `wizard`, `to-questionnaire` (`skills/productivity/`) low
frequency; `retro` overlaps `session-log-analyzer` / `distill-session-knowledge`;
`handoff` (`skills/productivity/`) is covered by pi compaction; `triage`,
`wayfinder`, `ask-matt` assume an issue-tracker workflow our OpenSpec pipeline
replaces.

## Goals / Non-Goals

**Goals:** two portable skills that work in any repo (published package), with
dashboard-specific behaviour only as optional ("when available") steps.

**Non-Goals:** code edits by `deepen-modules`; a dependency-cruiser setup
(`setup-ts-deep-modules`); Design-It-Twice parallel subagents (mentioned in
`REFERENCE.md` as an option, not a step — upstream SKILL.md:71 makes it a step);
seeding this repo's glossary (first real use creates it); multi-context glossaries
(upstream `GLOSSARY-MAP.md`, `GLOSSARY-FORMAT.md`) — one glossary per repo, a
monorepo with several contexts is a follow-up; opening the report on the dashboard
canvas (see D3); auto-writing an ADR for a rejected candidate (it is only offered).

## Seams under test

- `SKILL.md` frontmatter via `scripts/check-skill-frontmatter.mjs` — catches missing
  description (error only); the ≤400-char budget is a **warning** there
  (`check-skill-frontmatter.mjs:5-20`), so it does not gate.
- `packages/eng-disciplines/src/__tests__/package-wiring.test.ts` — catches a
  `pi.skills[]` entry without `SKILL.md` (generic `it.each`), `NOTICE`/eval-exclude in
  `files`; has **no** README-row or description check. Not modified by this change.
- New `packages/eng-disciplines/src/__tests__/deepen-glossary-skills.test.ts` — owns
  every new assertion: registration in `pi.skills[]` and `keywords`, README row,
  NOTICE credit (the upstream URL appears once), `packages/eng-disciplines/AGENTS.md`
  rows, `docs/features.md` skill list, the `code-simplification` /
  `interview-me` / `deepen-modules` pointers, parsed description `≤400` chars and
  whole-word banned-verb check, and load-bearing rules in the skill text. The
  `description` is parsed with the `yaml` package (root dependency, hoisted — also
  used by `scripts/check-skill-frontmatter.mjs`; add it as an `eng-disciplines`
  devDependency only if it does not resolve from the package), so quoted or folded
  scalars are handled. `skill-text.test.ts` is entirely about
  `reverse-spec-for-rebuild` (imports `SKILL` = that dir) and is left alone.

## Decisions

### D1 — Decision records: change design.md first, `docs/adr/` otherwise (durable)

Canonical gate sentence — copied verbatim from `add-workflow-schema-planning-rules-patch`
D7 (source of truth), quoted in `domain-glossary/SKILL.md`:

> A decision gets full treatment only when it is hard to reverse, surprising without
> context, and the result of a real trade-off; mark it `(durable)`. Every other
> decision gets at most one line.

The new test asserts the canonical sentence verbatim (whitespace-normalised), the three D7 phrases "hard to reverse", "surprising without
context", "the result of a real trade-off" plus `(durable)` and "at most one line".
`refine-eng-disciplines-from-pocock` 4.3 words it "hard to reverse, surprising and a
real trade-off" — same criteria, conformance owned by D7.

"Active OpenSpec change" = the change the user named or the conversation is
working in; if several are in flight and none is evident, the skill asks (via
`interview-me` / `ask_user`) which one, and falls back to `docs/adr/` when the user
names none. A gated decision in an active change goes to that change's `design.md`,
marked `(durable)` — same marker as the `pi-spec-driven` patch v3 decision gate, so
ship-time promotion is uniform. Outside any change (e.g. a rejected deepening
candidate whose reason must stop future surveys re-suggesting it) the skill writes
`docs/adr/NNNN-<slug>.md`, created lazily. `NNNN` is zero-padded to 4 digits and
is the highest existing number + 1 (`0004` when `0001` and `0003` exist; `0001` when
none — gaps are not filled); `DECISION-FORMAT.md` states that rule and holds a
skeleton with title, status, context, decision and consequences. The skill only **offers** the record
("record this so future surveys don't re-suggest it?") and writes it on a yes.
*Alternative:* always `docs/adr/` (Pocock) — duplicates archived `design.md` history
in OpenSpec projects. *Alternative:* never ADRs — loses decisions made outside a
change.

### D2 — Glossary location and write convention

Reuse an existing `GLOSSARY.md` / `docs/GLOSSARY.md`; when both exist, prefer
`docs/GLOSSARY.md` and warn about the duplicate (one glossary per repository).
Otherwise create
`docs/GLOSSARY.md` when a `docs/` directory exists, else root `GLOSSARY.md`. In this
repo that puts it under `docs/`, which the kb indexes and DocScribe writes. Upstream
defaults to a root `GLOSSARY.md` — see tradeoffs recorded for the owner. Format
adapted from upstream `GLOSSARY-FORMAT.md`: bold term, one–two sentence definition,
`_Avoid_:` synonyms, other glossary terms in **bold**, only project-specific terms
(no general programming concepts), optional subheading groups, no implementation
detail.

Write convention (concrete): before writing under `docs/`, read the repo's agent
instructions (`AGENTS.md`/`CLAUDE.md`). If they mandate delegating or a style for
`docs/` writes (this repo: DocScribe, root `AGENTS.md` "Docs delegation"), follow
it, and batch terms resolved in a turn into one delegated write at the end of that
turn instead of one per term. Otherwise write the file directly at the moment the
term is resolved.

### D3 — Report outside the repo, opened by the OS opener

`deepen-modules` creates a private directory with `mkdtemp` under the resolved temp
dir (`$TMPDIR`, else `/tmp`, else `%TEMP%`) and writes `report.html` in it, so the
path is unpredictable and never clobbers a shared-`/tmp` file (no symlink race on a
timestamp name; the file name is never timestamp-only). Single file, no local assets: Tailwind and Mermaid via CDN `<script>`
tags with pinned versions (exact semver fixed in `REPORT.md`; the test asserts the
`@\d+\.\d+\.\d+` pattern, not a literal, so a version bump does not break it); offline it degrades to unstyled
HTML with the raw Mermaid source visible. Every repo-derived string (file names,
module names, commit subjects) is HTML-escaped before interpolation. The report
carries file/module names and diagrams only — no code, snippets or secrets. The
skill prints the absolute path and opens it with `open` (macOS), `xdg-open`
(Linux) or `start` (Windows); a missing opener or headless/CI run only prints the
path.

The dashboard `canvas` tool is **not** used: it accepts only `kind='file'` paths
relative to the session cwd — "never absolute and never containing '..'" — or loopback
URLs (`packages/extension/src/canvas-tool.ts:39-42`), and the report lives outside
the repo. The test asserts there is no instruction to call `canvas` (the word may
appear in a do-not-use clause).

### D4 — Skill names avoid harness collisions and trigger verbs

`deepen-modules` / `domain-glossary` (not `improve-codebase-architecture`,
`research`, `prototype`) — no clash with harness commands, no openspec verbs in
descriptions. "No verbs" is tested as: the parsed `description` scalar has no
whole-word match of `/\b(spec|plan|build|ship|review)\b/i` (so "Speculative",
"OpenSpec" are fine). Descriptions must also not mention a skill whose name contains such a word
(`doubt-driven-review`, `reverse-spec-for-rebuild`): the hyphen is a word boundary
so the regex would flag it. This is deliberately stricter than the 12 existing skills,
10 of whose descriptions contain one of these words as a non-trigger mention.

### D5 — deepen-modules reads project language and decisions first

Before surveying, the skill reads the glossary (D2 lookup), `docs/adr/`, and
`(durable)` decisions in the active change's `design.md`. It uses glossary terms for
domain names and `REFERENCE.md` vocabulary for architecture, marks a candidate that
contradicts a recorded decision with a warning callout (only when the friction is
worth reopening), and hands naming/term resolution and rejected-candidate records
to `domain-glossary`. Dropped from upstream on purpose: parallel Design-It-Twice
step (Non-Goal).

### D6 — Sequencing with sibling changes

`refine-eng-disciplines-from-pocock` edits the same `code-simplification`
(`SKILL.md` + `SKILL.agent.md`, tasks 4.1) and `interview-me` (4.2) files, and adds
the `mattpocock/skills` NOTICE credit (7.1). This change applies **after** refine;
NOTICE and README credit are idempotent (add the row only if absent, otherwise
extend it with the new skill names). `interview-me` term-drift handling stays in
refine 4.2; here `interview-me` only gets a pointer to `domain-glossary`.

### Asserted tokens

The new test asserts these literals case-insensitively on whitespace-normalised text
(they, not the implementer's phrasing, are the spec for the text rows):

| File | Tokens |
|---|---|
| `deepen-modules/SKILL.md` | `no source files`, `interview-me`, `domain-glossary`, `OpenSpec`, `glossary terms`, `REFERENCE.md`, `glossary` before `git log`, `docs/adr/` before `deletion test`, `(durable)`, `git log`, `file frequency`, `concentrates`, `moves`, `fresh-context subagent`, `when available`, `inline`, `mkdtemp`, `$TMPDIR` before `/tmp` before `%TEMP%`, `timestamp`, `warning`, `source code`, `snippets`, `secrets`, `offered`, `When NOT to use` + `code-simplification` |
| `deepen-modules/REFERENCE.md` | `module`, `interface`, `depth`, `seam`, `adapter`, `leverage`, `locality`, `deletion test`, `one adapter` |
| `deepen-modules/REPORT.md` | `open`, `xdg-open`, `start`, `files`, `problem`, `solution`, `benefits`, `before/after`, `Strong`, `Worth exploring`, `Speculative`, `top recommendation`, `no interfaces proposed yet`, `HTML-escape`, `raw Mermaid`, CDN URLs matching `@\d+\.\d+\.\d+` |
| `domain-glossary/SKILL.md` | `GLOSSARY.md`, `docs/GLOSSARY.md`, `duplicate`, `lazily`, `no implementation detail`, `one glossary per repo`, `AGENTS.md`, `CLAUDE.md`, `end of the turn`, `offer`, `docs/adr/NNNN-<slug>.md`, `design.md`, `ask_user`, `interview-me`, the D1 gate sentence |
| `domain-glossary/GLOSSARY-FORMAT.md` | `**`, `_Avoid_:`, `project-specific`, `general programming concepts`, `subheading`, `no implementation detail` |
| `domain-glossary/DECISION-FORMAT.md` | `NNNN`, `zero-padded`, `highest existing`, `0001`, `title`, `status`, `context`, `decision`, `consequences` |

The hot-spot window ("recent commit history") is left to the skill text; the test
asserts only `git log` + `file frequency`.

## Risks / Trade-offs

- [CDN unavailable offline] → report degrades to unstyled HTML with raw Mermaid
  text; acceptable for a temp artifact.
- [CDN script runs in the opened `file://` origin] → pinned versions, no repo data
  beyond escaped names, report lives in a private temp dir.
- [Glossary bloat] → format forbids implementation detail; terms added only when
  resolved in conversation.
- [Overlap confusion with code-simplification] → each skill's "When NOT to use"
  points at the other (diff-scoped behaviour-preserving vs area-scoped redesign
  survey).

## Migration Plan

Additive. Next release bumps `@blackbelt-technology/pi-dashboard-eng-disciplines`
minor. Rollback: revert; no files created in user repos until a skill runs.
