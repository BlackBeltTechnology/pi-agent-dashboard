# domain-glossary-skill Specification

## Purpose
TBD - created by archiving change add-deepen-modules-and-domain-glossary-skills. Update Purpose after archive.

## Requirements

### Requirement: domain-glossary ships in eng-disciplines

The `eng-disciplines` package SHALL ship a `domain-glossary` skill, registered in
`package.json` `pi.skills[]`, with `GLOSSARY-FORMAT.md` and `DECISION-FORMAT.md`
alongside its `SKILL.md`.

#### Scenario: Skill is registered
- **WHEN** the package test `deepen-glossary-skills.test.ts` runs
- **THEN** `.pi/skills/domain-glossary` is listed in `pi.skills[]`, `keywords` includes `domain-glossary`, the README skills table has a `domain-glossary` row, and the parsed frontmatter `description` scalar is at most 400 characters with no whole-word match of `/\b(spec|plan|build|ship|review)\b/i`

### Requirement: Glossary is maintained inline and lazily

The skill SHALL reuse an existing `GLOSSARY.md` or `docs/GLOSSARY.md` (preferring `docs/GLOSSARY.md`, and warning about the duplicate, when both exist), else create
`docs/GLOSSARY.md` when `docs/` exists, else a root `GLOSSARY.md`, only when the first
term is resolved. It SHALL update the glossary at the moment a term is resolved
(subject to the docs-convention requirement below, under which batching to the end of
the turn satisfies this), keep it free of implementation detail, and challenge a term that conflicts with the
glossary, the docs or the code by naming the conflict. It SHALL support one glossary
per repository; multi-context glossary maps are out of scope.

#### Scenario: No glossary yet
- **GIVEN** a repository with a `docs/` directory and no glossary file
- **WHEN** the first term is resolved
- **THEN** the skill directs creating `docs/GLOSSARY.md` with that term

#### Scenario: Both glossary files exist
- **GIVEN** a repository with both `GLOSSARY.md` and `docs/GLOSSARY.md`
- **WHEN** the skill looks up the glossary
- **THEN** it directs using `docs/GLOSSARY.md` and warning about the duplicate (one glossary per repository)

#### Scenario: Term drift is named
- **WHEN** the user's term conflicts with how the docs or code use it
- **THEN** the skill directs stating the conflict and asking which meaning holds before proceeding

#### Scenario: Glossary format
- **WHEN** `GLOSSARY-FORMAT.md` is read
- **THEN** it specifies a bold term, a one–two sentence definition, an `_Avoid_:` synonym list, other glossary terms written in bold inside definitions, only project-specific terms (no general programming concepts), optional subheading groups, and no implementation detail

### Requirement: Glossary writes follow the project's docs convention

Before writing under `docs/`, the skill SHALL read the repository's agent
instructions (`AGENTS.md` / `CLAUDE.md`). When they mandate delegation or a style for
`docs/` writes, the skill SHALL follow it and batch the terms resolved in a turn into
one write at the end of that turn; otherwise it SHALL write the file directly when the
term is resolved.

#### Scenario: Convention mandates delegation
- **GIVEN** the repository's `AGENTS.md` delegates every `docs/` write to a subagent
- **WHEN** several terms are resolved in one turn
- **THEN** the skill directs one delegated write at the end of the turn

#### Scenario: No convention
- **GIVEN** no agent instruction governs `docs/` writes
- **WHEN** a term is resolved
- **THEN** the skill directs writing the glossary file directly at that moment

### Requirement: Decision records pass a three-criteria gate

The skill SHALL give a decision a full record only when it is hard to reverse,
surprising without context, and the result of a real trade-off, marked `(durable)`;
every other decision gets at most one line (canonical sentence, D7 of
`add-workflow-schema-planning-rules-patch`: "A decision gets full treatment only when
it is hard to reverse, surprising without context, and the result of a real
trade-off; mark it `(durable)`. Every other decision gets at most one line."). The
skill SHALL offer a record to the user rather than write it unasked.

#### Scenario: Gate rejects a reversible choice
- **WHEN** a decision is easy to reverse
- **THEN** the skill directs not recording it

#### Scenario: Gate wording is shared
- **WHEN** `domain-glossary/SKILL.md` is read
- **THEN** it contains the phrases "hard to reverse", "surprising without context" and "the result of a real trade-off", the `(durable)` marker and "at most one line"

### Requirement: Decision records go to the active change, else docs/adr

Inside an active OpenSpec change — the one the user named or the conversation is
working in, asking which when several are in flight and none is evident — a gated
record SHALL go into that change's `design.md` marked `(durable)`; otherwise into
`docs/adr/NNNN-<slug>.md`, created lazily. `NNNN` SHALL be zero-padded to 4 digits
and be the highest existing number plus one (`0001` when none), and `DECISION-FORMAT.md`
SHALL state that rule and hold a title/status/context/decision/consequences skeleton.

#### Scenario: Decision outside a change
- **WHEN** a gated decision is made with no active OpenSpec change
- **THEN** the skill directs writing `docs/adr/NNNN-<slug>.md` with the next free number

#### Scenario: ADR numbering
- **GIVEN** `docs/adr/0001-a.md` and `docs/adr/0003-b.md` exist
- **WHEN** `DECISION-FORMAT.md` is read
- **THEN** it states the next number is `0004` (highest existing plus one, 4-digit zero-padded; `0001` when none) and holds a skeleton with title, status, context, decision and consequences

#### Scenario: Decision inside a change
- **GIVEN** an active OpenSpec change named by the user
- **WHEN** a gated decision is made
- **THEN** the skill directs adding it to that change's `design.md` marked `(durable)`

#### Scenario: Ambiguous change
- **GIVEN** several OpenSpec changes in flight and none evident
- **WHEN** a gated decision is made
- **THEN** the skill directs asking which change, and using `docs/adr/` when the user names none
