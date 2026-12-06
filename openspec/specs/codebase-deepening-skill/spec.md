# codebase-deepening-skill Specification

## Purpose
TBD - created by archiving change add-deepen-modules-and-domain-glossary-skills. Update Purpose after archive.

## Requirements

### Requirement: deepen-modules ships in eng-disciplines and never edits code

The `eng-disciplines` package SHALL ship a `deepen-modules` skill, registered in
`package.json` `pi.skills[]`, that surveys a codebase area for shallow modules and
proposes deepening refactors. The skill SHALL NOT edit source files; its only
written artifact is a report outside the repository.

#### Scenario: Skill is registered
- **WHEN** the package test `deepen-glossary-skills.test.ts` runs
- **THEN** `.pi/skills/deepen-modules` is listed in `pi.skills[]`, `keywords` includes `deepen-modules`, the README skills table has a `deepen-modules` row, and the parsed frontmatter `description` scalar is at most 400 characters with no whole-word match of `/\b(spec|plan|build|ship|review)\b/i`

#### Scenario: No code edits
- **WHEN** the skill body is read
- **THEN** it states that the skill writes no source files and that a chosen candidate continues through `interview-me` and, in an OpenSpec project, a new change

### Requirement: Survey is scoped and uses the deletion test

The skill SHALL scope the survey to a user-named area, else to hot spots from recent
commit history, and SHALL apply the deletion test (would deleting the module
concentrate complexity or merely move it) to each suspected shallow module, using
the vocabulary in its `REFERENCE.md` (module, interface, depth, seam, adapter,
leverage, locality). Where a fresh-context subagent is available the skill SHALL
explore through one, else explore inline.

#### Scenario: Hot-spot scoping
- **WHEN** the user names no area
- **THEN** the skill derives the scope from `git log` file frequency before exploring

#### Scenario: Deletion test applied
- **WHEN** the skill body is read
- **THEN** it requires the deletion test for each suspected shallow module and a verdict (concentrates vs moves complexity) per candidate

#### Scenario: Subagent when available
- **WHEN** the skill body is read
- **THEN** it directs exploring through a fresh-context subagent when one is available and inline otherwise

### Requirement: Project language and recorded decisions are read first

Before surveying, the skill SHALL read the project glossary (using the lookup order
of `domain-glossary`), `docs/adr/`, and any `(durable)` decisions in the active
OpenSpec change's `design.md`. It SHALL name domain concepts with glossary terms and
architecture concepts with `REFERENCE.md` vocabulary. A candidate that contradicts a
recorded decision SHALL be surfaced only when the friction warrants revisiting it,
and SHALL be marked with a warning callout naming that decision.

#### Scenario: Glossary and decisions are read
- **WHEN** the skill body is read
- **THEN** its first step reads the glossary, `docs/adr/` and `(durable)` change decisions before any survey

#### Scenario: Vocabulary is used
- **WHEN** the skill body is read
- **THEN** it directs naming domain concepts with glossary terms and architecture concepts with `REFERENCE.md` vocabulary (module, interface, depth, seam, adapter, leverage, locality)

#### Scenario: Contradicting candidate is flagged
- **GIVEN** a candidate whose deepening would contradict a recorded decision
- **WHEN** the skill reports it
- **THEN** the card carries a warning callout naming the decision and why reopening is worth it

### Requirement: Candidates are reported as a temp-dir HTML file

The skill SHALL write a single-file HTML report, with no local assets, into a
private directory created with `mkdtemp` under the resolved OS temp directory
(`$TMPDIR`, else `/tmp`, else `%TEMP%`), with one card per candidate (files,
problem, solution, benefits, before/after diagram, a `Strong`, `Worth exploring` or
`Speculative` badge) and a top recommendation. It SHALL propose no interfaces yet,
print the absolute path, and open the report with the OS opener (`open`, `xdg-open`
or `start`); a missing opener or headless run SHALL only print the path.

#### Scenario: Report outside the repo
- **WHEN** the skill body is read
- **THEN** it names a `mkdtemp`-created directory under the resolved temp dir as the only output location, forbids writing the report inside the repository, and forbids a predictable timestamp-only file name

#### Scenario: Skill does not call the canvas tool
- **WHEN** the skill body and `REPORT.md` are read
- **THEN** they contain no instruction to call the dashboard `canvas` tool (the word may appear only in a do-not-use clause)

#### Scenario: Opener unavailable
- **WHEN** no OS opener exists or the run is headless
- **THEN** the skill directs only printing the absolute path

### Requirement: The report is safe to open

Tailwind and Mermaid MAY load from CDN at versions pinned in `REPORT.md`. The report
SHALL contain file and module names and diagrams only — no source code, snippets or
secrets — and every repo-derived string interpolated into it SHALL be HTML-escaped.

#### Scenario: Report content contract
- **WHEN** `REPORT.md` is read
- **THEN** it specifies the card fields, the three badge values, a top recommendation, "no interfaces proposed yet", pinned CDN versions with raw-Mermaid fallback, and HTML-escaping of file and module names

#### Scenario: Names only, no code or secrets
- **WHEN** the skill body is read
- **THEN** it permits file/module names and diagrams in the report and forbids source code, snippets and secrets

### Requirement: A picked candidate continues through interview and glossary

After the user picks a candidate the skill SHALL hand it to `interview-me` and
`domain-glossary`: naming a deepened module after a concept missing from the glossary,
or sharpening a fuzzy term, goes to `domain-glossary`; a rejection with a
load-bearing reason SHALL be offered (not auto-written) as a decision record.

#### Scenario: Handoff after pick
- **WHEN** the skill body is read
- **THEN** its after-pick step names `interview-me` and `domain-glossary`, and states a rejected candidate's reason is offered as a record only when a future survey would need it

### Requirement: Cross-pointers separate deepening from simplification

`deepen-modules` and `code-simplification` SHALL each name the other in a "When NOT
to use" entry (diff-scoped behaviour-preserving vs area-scoped redesign survey), and
`interview-me` "Interaction with Other Skills" SHALL name `deepen-modules` and
`domain-glossary`.

#### Scenario: Pointers present
- **WHEN** `code-simplification/SKILL.md` (and its `SKILL.agent.md`), `deepen-modules/SKILL.md` and `interview-me/SKILL.md` are read
- **THEN** each contains the pointer named above
