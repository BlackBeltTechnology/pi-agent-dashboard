# Test Plan — add-deepen-modules-and-domain-glossary-skills

Stage: design   Generated: 2026-05-22

Nature: every code-under-test artifact is skill TEXT or package wiring, so every automatable row is **L1 vitest** (skill-text / package-wiring / contract style). No rendered-UI, L2, L3, electron or ci rows. Whether the model *follows* a skill is manual-only (section at the end).

Seams (design.md `## Seams under test`):
- **check-skill-frontmatter** — `scripts/check-skill-frontmatter.mjs` (error only on missing description; the 400-char budget is a warning).
- **package-wiring** — `packages/eng-disciplines/src/__tests__/package-wiring.test.ts` (generic `pi.skills[]` => `SKILL.md` exists; not modified).
- **deepen-glossary-skills** — new `packages/eng-disciplines/src/__tests__/deepen-glossary-skills.test.ts` (owns every new assertion; imports `PKG`, `read` from `./files`; parses descriptions with the `yaml` package).

Exemplar keys: ST = `packages/eng-disciplines/src/__tests__/skill-text.test.ts`; PW = `packages/eng-disciplines/src/__tests__/package-wiring.test.ts`; RP = `packages/openspec-pipeline/src/__tests__/review-prompt.test.ts`; RG = `packages/openspec-pipeline/src/__tests__/review-gate.test.ts`; SC = `packages/openspec-pipeline/src/__tests__/skill-contract.test.ts`.
Literal tokens asserted by the text rows are fixed in design.md "Asserted tokens" (case-insensitive, whitespace-normalised).

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable | exemplar | seam | group |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|----------|------|-------|
| S1 | deepen-modules registered | EP | L1 | automated | `packages/eng-disciplines/package.json` + `.pi/skills/deepen-modules/` dir | read `pi.skills` and `keywords`; check files | `pi.skills` contains `.pi/skills/deepen-modules`; `keywords` includes `deepen-modules`; `SKILL.md`, `REFERENCE.md`, `REPORT.md` exist in the dir | PW | package-wiring + deepen-glossary-skills | 1 |
| S2 | README row (deepen-modules) | EP | L1 | automated | `packages/eng-disciplines/README.md` | read | a skills-table line (starts with `|`) contains `deepen-modules`; row authored in 1.2 (GAP-1) | ST | deepen-glossary-skills | 1 |
| S3 | description budget (deepen-modules) | BVA | L1 | automated | YAML-parsed `description` of `.pi/skills/deepen-modules/SKILL.md` (`yaml` package); helper fixtures of length 399/400/401 | `isWithinBudget(desc)` | real description `.length <= 400`; fixtures 399 => true, 400 => true, 401 => false | ST | deepen-glossary-skills | 1 |
| S4 | no trigger verbs (deepen-modules) | decision-table | L1 | automated | fixtures `Speculative survey of OpenSpec projects`, `ship the plan`, `Review area`, `doubt-driven-review pointer`; real deepen-modules description | `/\b(spec|plan|build|ship|review)\b/i.test(desc)` | fixtures => false, true, true, true (hyphen is a word boundary); real description => false and names no skill whose name contains such a word (D4) | ST | deepen-glossary-skills | 1 |
| S6 | never edits code | EP | L1 | automated | `.pi/skills/deepen-modules/SKILL.md` | read | contains `no source files`, `interview-me`, `OpenSpec` and `change` (continuation of a picked candidate) | ST | deepen-glossary-skills | 1 |
| S7 | glossary/ADR/(durable) read first | state-transition (order) | L1 | automated | `.pi/skills/deepen-modules/SKILL.md` | locate first workflow step (case-insensitive) | `indexOf("glossary") < indexOf("git log")` and `indexOf("docs/adr/") < indexOf("deletion test")`; text contains `(durable)` | ST | deepen-glossary-skills | 1 |
| S8 | architecture vocabulary | EP | L1 | automated | `.pi/skills/deepen-modules/REFERENCE.md`, `.pi/skills/deepen-modules/SKILL.md` | read | REFERENCE.md contains `module`, `interface`, `depth`, `seam`, `adapter`, `leverage`, `locality`, `deletion test`, `one adapter`; SKILL.md contains `REFERENCE.md` and `glossary terms` | ST | deepen-glossary-skills | 1 |
| S9 | contradicting candidate flagged | decision-table | L1 | automated | `.pi/skills/deepen-modules/SKILL.md`, `.pi/skills/deepen-modules/REPORT.md` | read | SKILL.md surfaces a contradicting candidate only when the friction warrants revisiting it; SKILL.md or REPORT.md contains `warning` callout naming the decision | ST | deepen-glossary-skills | 1 |
| S10 | hot-spot scoping | EP (named area vs none) | L1 | automated | `.pi/skills/deepen-modules/SKILL.md` | read | contains `git log` and `file frequency` in a sentence conditioned on the user naming no area; no window length asserted (GAP-8) | ST | deepen-glossary-skills | 1 |
| S11 | deletion test + verdict | EP | L1 | automated | `.pi/skills/deepen-modules/SKILL.md` | read | requires `deletion test` per suspected shallow module and a verdict using `concentrates` and `moves` | ST | deepen-glossary-skills | 1 |
| S13 | report in private temp dir | decision-table | L1 | automated | `.pi/skills/deepen-modules/SKILL.md`, `.pi/skills/deepen-modules/REPORT.md` | read | contains `mkdtemp`; `$TMPDIR` appears before `/tmp` before `%TEMP%`; forbids writing the report inside the repository; names `timestamp` as not an acceptable file name on its own | ST | deepen-glossary-skills | 1 |
| S14 | OS opener + print-only fallback | decision-table (mac/linux/win/no-opener/headless) | L1 | automated | `.pi/skills/deepen-modules/REPORT.md` | read the opener table | rows `open`=macOS, `xdg-open`=Linux, `start`=Windows; missing opener or headless => only print the absolute path | ST | deepen-glossary-skills | 1 |
| S15 | report content contract | EP | L1 | automated | `.pi/skills/deepen-modules/REPORT.md` | read | contains card fields `files`, `problem`, `solution`, `benefits`, `before/after`; badges `Strong`, `Worth exploring`, `Speculative`; `top recommendation`; `no interfaces proposed yet` | RP | deepen-glossary-skills | 1 |
| S16 | CDN versions pinned | BVA (pinned vs floating) | L1 | automated | every `https://` `<script src>` URL for tailwind and mermaid in `.pi/skills/deepen-modules/REPORT.md` | regex scan | each URL matches `@\d+\.\d+\.\d+` (pattern, not a literal version); none contains `@latest`, `@next` or an unversioned package; text contains `raw Mermaid` | RP | deepen-glossary-skills | 1 |
| S17 | HTML-escape + names only | EP | L1 | automated | `.pi/skills/deepen-modules/REPORT.md`, `.pi/skills/deepen-modules/SKILL.md` | read | REPORT.md contains `HTML-escape` for file and module names; SKILL.md permits file/module names and diagrams and forbids `source code`, `snippets`, `secrets` | RP | deepen-glossary-skills | 1 |
| S18 | canvas tool not used | EP (negative) | L1 | automated | `.pi/skills/deepen-modules/SKILL.md`, `.pi/skills/deepen-modules/REPORT.md` | scan for `canvas` | no instruction to call the dashboard `canvas` tool: `canvas` is absent or appears only in a do-not-use clause (traces to spec scenario "Skill does not call the canvas tool", GAP-5) | RG | deepen-glossary-skills | 1 |
| S19 | handoff after pick | EP | L1 | automated | `.pi/skills/deepen-modules/SKILL.md` after-pick step | read | names `interview-me` and `domain-glossary` (written in 1.2, name reference only); states a rejected candidate's reason is `offered` as a record only when a future survey would need it | ST | deepen-glossary-skills | 1 |
| S20 | cross-pointers (simplification) | EP | L1 | automated | `code-simplification/SKILL.md`, `code-simplification/SKILL.agent.md`, `.pi/skills/deepen-modules/SKILL.md` | read each | the first two contain `deepen-modules` under `When NOT to use`; deepen-modules SKILL.md contains `code-simplification` under `When NOT to use` | ST | deepen-glossary-skills | 1 |
| S21 | cross-pointers (interview-me) | EP | L1 | automated | `interview-me/SKILL.md` section `Interaction with Other Skills` | read | contains both `deepen-modules` and `domain-glossary` | ST | deepen-glossary-skills | 2 |
| S22 | domain-glossary registered | EP | L1 | automated | `packages/eng-disciplines/package.json` + `.pi/skills/domain-glossary/` dir | read `pi.skills` and `keywords`; check files | `pi.skills` contains `.pi/skills/domain-glossary`; `keywords` includes `domain-glossary`; `SKILL.md`, `GLOSSARY-FORMAT.md`, `DECISION-FORMAT.md` exist | PW | package-wiring + deepen-glossary-skills | 2 |
| S23 | README row (domain-glossary) | EP | L1 | automated | `packages/eng-disciplines/README.md` | read | a skills-table line contains `domain-glossary`; row authored in 2.2 (GAP-1) | ST | deepen-glossary-skills | 2 |
| S24 | description budget + no trigger verbs (domain-glossary) | BVA + decision-table | L1 | automated | YAML-parsed `description` of `.pi/skills/domain-glossary/SKILL.md`; same helpers as S3/S4; frontmatter script | length, regex, `spawnSync(node, scripts/check-skill-frontmatter.mjs)` | `.length <= 400`; regex `/\b(spec|plan|build|ship|review)\b/i` => false; script exit code 0 with no `error` line naming `domain-glossary` | ST | deepen-glossary-skills + check-skill-frontmatter | 2 |
| S25 | glossary location order | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read ordered rules | mentions in this order: reuse existing `GLOSSARY.md`/`docs/GLOSSARY.md`, then create `docs/GLOSSARY.md` when `docs/` exists, then root `GLOSSARY.md` | ST | deepen-glossary-skills | 2 |
| S25b | both glossary files exist | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read (case-insensitive) | when both `GLOSSARY.md` and `docs/GLOSSARY.md` exist the skill prefers `docs/GLOSSARY.md` and contains `duplicate` warning (one glossary per repo) (GAP-4) | ST | deepen-glossary-skills | 2 |
| S26 | lazy creation, first term only | state-transition | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | contains `lazily` and ties creation to the first resolved term | ST | deepen-glossary-skills | 2 |
| S27 | no implementation detail; one glossary per repo | EP | L1 | automated | `.pi/skills/domain-glossary/SKILL.md`, `.pi/skills/domain-glossary/GLOSSARY-FORMAT.md` | read | contains `no implementation detail` and `one glossary per repo`; states multi-context glossaries are out of scope | ST | deepen-glossary-skills | 2 |
| S29 | GLOSSARY-FORMAT rules | EP | L1 | automated | `.pi/skills/domain-glossary/GLOSSARY-FORMAT.md` | read | contains bold-term rule (`**`), `_Avoid_:`, other terms in bold, `project-specific`, `general programming concepts`, `subheading`, `no implementation detail`, one-to-two sentence definition | ST | deepen-glossary-skills | 2 |
| S30a | docs convention: delegation mandated | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | reads `AGENTS.md` and `CLAUDE.md` before writing under `docs/`; when delegation is mandated, batches the terms resolved in a turn into one write at `end of the turn` | ST | deepen-glossary-skills | 2 |
| S30b | docs convention: none | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | otherwise writes the glossary file directly when the term is resolved | ST | deepen-glossary-skills | 2 |
| S31 | gate canonical sentence | EP | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` (whitespace-normalised) | substring check | contains exactly: A decision gets full treatment only when it is hard to reverse, surprising without context, and the result of a real trade-off; mark it `(durable)`. Every other decision gets at most one line. | ST | deepen-glossary-skills | 2 |
| S32 | gate rejects reversible choice | decision-table (3 criteria x met/not met) | L1 | automated | `.pi/skills/domain-glossary/SKILL.md`, `.pi/skills/domain-glossary/DECISION-FORMAT.md` | read | states all three criteria are required; a decision failing any (for example easy to reverse) is not recorded and gets at most one line | ST | deepen-glossary-skills | 2 |
| S33a | record location: active change | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | a gated record goes into the named change's `design.md` marked `(durable)` | ST | deepen-glossary-skills | 2 |
| S33b | record location: no change | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | contains `docs/adr/NNNN-<slug>.md`, created lazily, with the next free number | ST | deepen-glossary-skills | 2 |
| S33d | ADR numbering and format | BVA (empty / gap / next) | L1 | automated | `.pi/skills/domain-glossary/DECISION-FORMAT.md` | read | states `NNNN` is `zero-padded` to 4 digits, `highest existing` number + 1 (`0004` when `0001` and `0003` exist; `0001` when none); holds a skeleton with title, status, context, decision, consequences (GAP-6) | ST | deepen-glossary-skills | 2 |
| S34 | record offered, never auto-written | EP | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | contains `offer` a record and writes it only on a yes; no unasked write | ST | deepen-glossary-skills | 2 |
| S35 | NOTICE attribution | EP | L1 | automated | `packages/eng-disciplines/NOTICE` | read | contains `mattpocock/skills`, `MIT`, `f72828b`, `deepen-modules`, `domain-glossary`; the URL `https://github.com/mattpocock/skills` occurs exactly once (idempotent, no duplicate credit) | PW | deepen-glossary-skills | 3 |
| S36 | package AGENTS.md rows | EP | L1 | automated | `packages/eng-disciplines/AGENTS.md` | read | contains a row for each of the 6 new files: `deepen-modules/SKILL.md`, `deepen-modules/REFERENCE.md`, `deepen-modules/REPORT.md`, `domain-glossary/SKILL.md`, `domain-glossary/GLOSSARY-FORMAT.md`, `domain-glossary/DECISION-FORMAT.md` | PW | deepen-glossary-skills | 3 |
| S37 | docs/features.md skill list | EP | L1 | automated | `docs/features.md` line starting `eng-disciplines skills:` | read | contains `deepen-modules` and `domain-glossary` | PW | deepen-glossary-skills | 3 |
| S38 | regression: existing package tests | EP | L1 | automated | whole eng-disciplines package after both skills are added | `npx vitest run packages/eng-disciplines` | summary `Tests N passed`, 0 failed; `package-wiring.test.ts` is unmodified (empty `git diff`) and its generic `it.each` finds `SKILL.md` for both new entries | PW | package-wiring | 3 |

### Error-handling

| id | requirement | technique | level | disposition | input | trigger | expected observable | exemplar | seam | group |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|----------|------|-------|
| S5 | frontmatter guard passes (deepen-modules) | EP | L1 | automated | repo with the `deepen-modules` skill dir | `spawnSync(node, scripts/check-skill-frontmatter.mjs)` | exit code 0; no output line of severity `error` naming `deepen-modules` | SC | check-skill-frontmatter | 1 |
| S12 | subagent when available | fault-injection (dependency absent) | L1 | automated | `.pi/skills/deepen-modules/SKILL.md` | read | contains `fresh-context subagent`, `when available` (or `when one is available`) and an `inline` fallback | ST | deepen-glossary-skills | 1 |
| S28 | term-drift challenge | decision-table (glossary/docs/code conflict) | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | directs naming the conflict with the glossary, docs or code and asking which meaning holds before proceeding | ST | deepen-glossary-skills | 2 |
| S33c | record location: several changes, none evident | decision-table | L1 | automated | `.pi/skills/domain-glossary/SKILL.md` | read | asks which change (via `interview-me` or `ask_user`); uses `docs/adr/` when the user names none | ST | deepen-glossary-skills | 2 |

### Manual checks (post-merge)

| id | requirement | technique | level | disposition | input | trigger | expected observable | group |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|-------|
| M1 | never edits code (behaviour) | visual/judgment | — | manual-only | real survey run in a repo with a clean tree | invoke `deepen-modules` without an area | [judgment: model follows the skill — `git status` shows no source change; only a temp-dir `report.html` is written] | 4 |
| M2 | report renders | visual/judgment | — | manual-only | generated `report.html` opened in a browser | human looks | [judgment: cards, badges and the before/after Mermaid diagram render legibly; offline it is unstyled with raw Mermaid] | 4 |
| M3 | OS opener | visual/judgment | — | manual-only | macOS, Linux, Windows and headless CI | run the skill | [hardware/OS: the report opens via `open`/`xdg-open`/`start`; headless prints the path only] | 4 |
| M4 | HTML-escape in practice | visual/judgment | — | manual-only | repo containing a file named `<img src=x onerror=alert(1)>.ts` | survey including that file | [judgment: the opened report executes no script and shows the name escaped] | 4 |
| M5 | term-drift and glossary quality | visual/judgment | — | manual-only | conversation using an overloaded term | design chat | [judgment: agent names the conflict, resolves it, appends an entry in the documented format] | 4 |
| M6 | DocScribe batching in this repo | visual/judgment | — | manual-only | several terms resolved in one turn | end of turn | [judgment: exactly one DocScribe delegation; glossary lands at `docs/GLOSSARY.md`] | 4 |

## Coverage summary

- Requirements covered: 12/12 (7 codebase-deepening-skill + 5 domain-glossary-skill `### Requirement:` blocks)
- Scenarios by class: edge 42 · perf 0 · frontend 1 · error 6
- Scenarios by level: L1 43 · L2 0 · L3 0
- Scenarios by disposition: automated 43 · manual-only 6

## New infra needed

none. The `yaml` package is a root dependency (hoisted, used by `scripts/check-skill-frontmatter.mjs`); task 1.1 adds it as an `eng-disciplines` devDependency only if it does not resolve from the package.
