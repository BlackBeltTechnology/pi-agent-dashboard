# Add deepen-modules and domain-glossary skills to eng-disciplines

## Why

Two disciplines from Matt Pocock's MIT skills repo (`mattpocock/skills` @ `f72828b`)
have no counterpart in our skill set:

- **Architecture deepening.** `code-simplification` works on a diff and preserves
  behaviour; `code-quality` is a Biome lint pass. Nothing surveys an area for
  *shallow modules* (interface nearly as complex as the implementation) and proposes
  deepening refactors that make code easier to test and to navigate for agents.
  Pocock's `improve-codebase-architecture` + `codebase-design` do exactly that:
  scope by commit hot spots, apply the deletion test, write a visual report, then
  interview on the one candidate the user picks. It never edits code.
- **Ubiquitous language.** No project glossary exists (`find . -name 'GLOSSARY*'`
  outside `node_modules` returns nothing), so agents re-derive jargon each session
  and name things inconsistently. Pocock's `domain-modeling` keeps a glossary up to
  date inline during design conversations, challenges term drift against docs and
  code, and gates decision records on three criteria (hard to reverse, surprising,
  real trade-off).

## What Changes

- **New skill `deepen-modules`** (`packages/eng-disciplines/.pi/skills/deepen-modules/`):
  scope (user direction, else hot spots from `git log`), explore via a fresh-context
  subagent when available, deletion test, self-contained HTML report in the OS temp
  dir (private `mkdtemp` dir, opened with the OS opener) with a before/after diagram
  and a `Strong / Worth exploring / Speculative` badge per candidate, then hand the
  picked candidate to `interview-me` (and `domain-glossary`). Reads the glossary,
  `docs/adr/` and `(durable)` decisions first and flags candidates that contradict
  one. Never edits code; a candidate worth doing becomes an OpenSpec
  change when the project uses OpenSpec. `REFERENCE.md` carries the architecture
  vocabulary (module, interface, depth, seam, adapter, leverage, locality; deletion
  test; one adapter = hypothetical seam) adapted from `codebase-design`.
- **New skill `domain-glossary`** (`packages/eng-disciplines/.pi/skills/domain-glossary/`):
  challenge terms against the glossary, docs and code; propose canonical names for
  overloaded words; update the glossary inline the moment a term is resolved
  (created lazily, no implementation detail, one glossary per repo); offer to record
  a decision only when it passes the three-criteria gate — in the active OpenSpec
  change's `design.md` as `(durable)` when one exists, else as
  `docs/adr/NNNN-<slug>.md` (created lazily). Follows the project's documentation-
  writing convention read from `AGENTS.md`/`CLAUDE.md` (in this repo: `docs/` writes
  via DocScribe, batched at end of turn). `GLOSSARY-FORMAT.md` and `DECISION-FORMAT.md` ship with it.
- Both descriptions have no whole-word match of `/\b(spec|plan|build|ship|review)\b/i`
  (stricter than existing skills) and stay ≤400 chars (asserted by the new test; the
  frontmatter guard only warns).
- Registration: `package.json` `pi.skills[]`, keywords, README table, AGENTS rows,
  NOTICE attribution (MIT, Matt Pocock), `docs/features.md` skill list.
- **Not** included: Pocock's `prototype`, `wizard`, `to-questionnaire`, `retro`,
  `handoff` (covered or low value; see the review recorded in this change's design),
  Design-It-Twice as a step, multi-context glossary maps, dashboard canvas opening.

## Capabilities

### New Capabilities
- `codebase-deepening-skill`: survey for shallow modules, report deepening candidates, interview on one; never edits code.
- `domain-glossary-skill`: inline glossary upkeep, term-drift challenges, three-criteria decision records.

### Modified Capabilities
<!-- none -->

## Discipline Skills

- `doubt-driven-review` — the decision-record location (change `design.md` vs
  `docs/adr/`) becomes a convention every project using the published package
  inherits; stress-test before it stands.
- `scenario-design` — both skills are text, but their output contracts (report
  location/shape, glossary file rules) are testable by skill-text and fixture tests.
- `security-hardening` — the HTML report loads Tailwind/Mermaid from a CDN and
  embeds repository-derived names; spec requires a private `mkdtemp` dir outside
  the repo, HTML-escaped names, pinned CDN versions, and names/diagrams only (no
  code, snippets, secrets); tests assert each.

## Impact

- New: `packages/eng-disciplines/.pi/skills/deepen-modules/{SKILL.md,REFERENCE.md,REPORT.md}`,
  `packages/eng-disciplines/.pi/skills/domain-glossary/{SKILL.md,GLOSSARY-FORMAT.md,DECISION-FORMAT.md}`.
- New test: `packages/eng-disciplines/src/__tests__/deepen-glossary-skills.test.ts`.
- Modified: `packages/eng-disciplines/{package.json,README.md,AGENTS.md,NOTICE}`,
  `.pi/skills/code-simplification/{SKILL.md,SKILL.agent.md}` ("When NOT to use"
  pointer), `.pi/skills/interview-me/SKILL.md` ("Interaction with Other Skills"
  pointer), `docs/features.md:318` (skill list, via DocScribe).
- Overlap: `add-microservice-pattern-selection-skill` edits the same registration
  files (row-level merges). `refine-eng-disciplines-from-pocock` edits the same
  `code-simplification` (4.1, incl. `SKILL.agent.md`), `interview-me` (4.2) and NOTICE
  (7.1) — apply this change after it; NOTICE credit is idempotent; term-drift rule
  stays in refine 4.2. `add-workflow-schema-planning-rules-patch` shares the
  three-criteria gate and `(durable)` marker (same criteria, see design D1).
- No runtime code. Rollback = revert; published package minor bump at next release.
