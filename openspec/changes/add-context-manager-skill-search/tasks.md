# Tasks

Test tasks are folded from `test-plan.md` (one task per manifest row). Each names its seam, its file (L1 glob `packages/*/**/__tests__/*.test.ts`, L3 glob `tests/e2e/*.spec.ts`), a harness exemplar and the scenario Triple (input · trigger · observable). `CM` = `packages/context-manager/src`.

## 1. Skills settings resolution

Blocked by: none

- [x] 1.1 Implement `resolveSkills(cwd) → {enabled, pinned, hint, sources}` and `DEFAULT_PINNED` (design D7 list) in `CM/config.ts`: per-key layering env `PI_CONTEXT_MANAGER_SKILLS` → project → global → default, wrong types treated as absent with the existing warn-once machinery, invalid-JSON layers absent. Verify the group 1 tests pass with `npx vitest run --project context-manager config`.
- [x] 1.2 Test (test-plan #E1, seam `resolveSkills(cwd)`), file `CM/__tests__/config.test.ts` (extend; exemplar itself): global `{skills:{enabled:true,pinned:["a"]}}` + project `{skills:{pinned:["b"]}}` · `resolveSkills(cwd)` · `{enabled:true,pinned:["b"],hint:true}` with sources global / project / default.
- [x] 1.3 Test (test-plan #E2, seam `resolveSkills(cwd)`), file `CM/__tests__/config.test.ts`: global `skills.enabled:true` with `PI_CONTEXT_MANAGER_SKILLS` `0` / `1` / `false` / unset · `resolveSkills` · `enabled` false / true / false / true, source `env` for the set values.
- [x] 1.4 Test (test-plan #E5, seam `resolveSkills(cwd)`), file `CM/__tests__/config.test.ts`: project `skills.enabled:"yes"`, global `true`, two calls in one process · `resolveSkills` twice · `enabled` true both times and exactly one warning naming the project path and `skills.enabled`.
- [x] 1.5 Test (test-plan #E6, seam `resolveSkills(cwd)`), file `CM/__tests__/config.test.ts`: project `skills.pinned:"ship-it"`, then `[1]`, plus unknown `skills.foo:1` · `resolveSkills` · invalid `pinned` falls through with one warning each; `foo` logs nothing.
- [x] 1.6 Test (test-plan #X4, seam `resolveSkills(cwd)`), file `CM/__tests__/config.test.ts`: project file bytes `{bad`, global `skills.enabled:true` · `resolveSkills` · `enabled` true and no throw.
- [x] 1.7 Update the `config.ts` row in `CM/AGENTS.md` (`resolveSkills`, `DEFAULT_PINNED`, env var). Verify the row names both symbols.

## 2. Skill ranker

Blocked by: none

- [x] 2.1 Port `spike/skill-search-retrieval/extension-snapshot/rank.ts` to `CM/skills/rank.ts` as pure functions (`tokenize` with the Unicode `\p{L}\p{N}` ≥ 2 class, `rank`, `bodySnippet` with an injected per-path session cache), per design D4. Verify the group 2 tests pass.
- [x] 2.2 Test (test-plan #E27, seam `rank()`), file `CM/__tests__/skills-rank.test.ts`, exemplar `CM/__tests__/calibrate.test.ts`: 20-skill fixture incl. `release-cut` ("cut and tag a release") · `rank("bump version tag publish npm")` · `release-cut` among the hits.
- [x] 2.3 Test (test-plan #E29, seam `rank()`), file `CM/__tests__/skills-rank.test.ts`, exemplar `CM/__tests__/calibrate.test.ts`: description `Развертывание приложения` · query `развертывание` · that skill returned.
- [x] 2.4 Test (test-plan #E30, seam `rank()`), file `CM/__tests__/skills-rank.test.ts`, exemplar `CM/__tests__/calibrate.test.ts`: all descriptions empty, one body contains `deploy` · query `deploy` · that skill returned.
- [x] 2.5 Test (test-plan #P1, seam `rank()`), file `CM/__tests__/skills-rank.perf.budget.test.ts`, exemplar `CM/__tests__/chassis.perf.budget.test.ts`: 200 queries vs a synthetic 500-skill catalogue, snippets pre-cached · one budget run (`RUN_BUDGET_TESTS=1`) · p95 ranking time ≤ 25 ms; excluded from the default run by `BUDGET_TEST_EXCLUDE`.
- [x] 2.6 Add `CM/skills/AGENTS.md` with the `rank.ts` row and the new test rows. Verify with `kb agents packages/context-manager/src/skills/rank.ts`.

## 3. Lazy entry and kernel split

Blocked by: 1

- [x] 3.1 Move today's `createKernel` body from `CM/extension.ts` to `CM/kernel.ts` unchanged; make `extension.ts` a thin async default factory importing only `config.ts` and `skills/*`, which `await import("./kernel.js")` when the kernel flag is on and otherwise registers `skills/host.ts` (one `pi.on` each for `session_start`, `before_agent_start`, `turn_start`, `session_shutdown`, plus `/context`) when only skills is on, and nothing when both are off (design D1). Verify `npx vitest run --project context-manager` passes.
- [x] 3.2 Rewrite every `createKernel` importer (22 files, incl. `packages/kb-extension/src/__tests__/helpers/kernel-rig.ts` and the blackhole `fork-rig.ts`) to import from `src/kernel.js`; no re-export from the entry. Verify `rg "createKernel.*extension\.js" packages` returns nothing and the kb-extension and blackhole suites pass.
- [x] 3.3 In kernel mode, call the skills bodies from the chassis on the four hooks after `gate()` and the kernel's own handler, outside the gate, passing the session's kernel state. Verify the group 3 tests pass.
- [x] 3.4 Test (test-plan #E7, seam package entry factory + module-graph probe), file `CM/__tests__/skills-entry.test.ts`, exemplar `CM/__tests__/chassis-structured.test.ts`: the 4 combinations of kernel `enabled` × `skills.enabled` · call the entry factory with a recording `pi` · off/off registers 0 hooks, tools and commands; off/on exactly the 4 hooks + `/context` and no `chassis`/`registry`/`state`/`scopes`/`blackhole` module loaded; kernel on loads `kernel.js`.
- [x] 3.5 Test (test-plan #E3, seam real pi + entry factory), file `CM/__tests__/skills-default-off.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: no env and no file set `enabled` or a `skills` key, sessions with and without the package · one user turn · system prompt, active tool names, tool results and messages byte-identical.
- [x] 3.6 Test (test-plan #E9, seam chassis dispatch + kernel state), file `CM/__tests__/skills-refusal.test.ts`, exemplar `CM/__tests__/refusal-tools.test.ts`: kernel `enabled` off, `skills.enabled` on, catalogue 40 · first user turn · `skill_search` active, `context_search` not registered, `skills` section is the pinned block.
- [x] 3.7 Test (test-plan #E8, seam chassis dispatch + kernel state), file `CM/__tests__/skills-refusal.test.ts`, exemplar `CM/__tests__/refusal-tools.test.ts`: kernel `active`, skills on, a pi-hermes-memory tool source appears · state becomes `refused` · `context_search`/`context_get` leave the active set, `skill_search` stays, `skills` section still the pinned block.
- [x] 3.8 Update the `extension.ts`, new `kernel.ts` and `skills/host.ts` rows in `CM/AGENTS.md`. Verify each row states its load condition.
- [x] 3.9 Delegate to DocScribe: promote durable decision D1 (lazy entry; skills-only mode never loads the kernel graph; load-cwd gate limitation) into `docs/context-manager.md`. Verify the doc has a skills subsection naming D1.

## 4. Pinned block replaces the skill index

Blocked by: 1, 3

- [x] 4.1 Implement `CM/skills/section.ts`: block renderer (catalogue size, `skill_search`, pinned entries in pin order with descriptions truncated to 110 characters and file paths) and the enumerable, configurable accessor on `systemPromptOptions.sections.skills` installed only when unset, rendering from the live `systemPromptOptions.skills` at read time, setter replacing it, step-aside check (D5: `< 30` visible after `disableModelInvocation`, or pi's reader rule) before a memo keyed by a content hash of entries plus settings (design D2, D5). Verify the group 4 tests pass.
- [x] 4.2 Implement the shared per-session forced-prompt latch (design D10): the kernel keeps its verbatim line; the skills body logs its own line only when the latch is unset and sends no hint once a forced prompt is visible. Verify `CM/__tests__/pinned-forced.test.ts` still passes unchanged.
- [x] 4.3 Test (test-plan #E15, seam real pi `buildSystemPromptSections` + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: 190 skills, 9 pins of which 5 installed · render · no `<available_skills>`; section contains `190`, `skill_search` and exactly the 5 names in pin order.
- [x] 4.4 Test (test-plan #E16, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: same catalogue and settings · two consecutive user turns · `skills` section byte-identical.
- [x] 4.5 Test (test-plan #E4, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: session A started with global `pinned:["a"]` · rewrite the file to `["b"]`, run A's 2nd turn, start session B · A still names `a`, B names `b`.
- [x] 4.6 Test (test-plan #E10, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: sessions A (`alpha-*` ×35) and B (`beta-*` ×35) in one process · `skill_search("alpha")` in B and both renders · B returns no `alpha-*`; each section names only its own size and pins.
- [x] 4.7 Test (test-plan #E11, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: visible catalogue 29 / 30, and 31 with 2 `disable-model-invocation` · render · 29 → full `<available_skills>` and no hint; 30 → pinned block; 31−2 → full index.
- [x] 4.8 Test (test-plan #E12, seam real pi + skills body + earlier guard), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: a guard registered before the context manager leaves 6 skills, feature on · user turn with a matching prompt · full index of the 6 rendered, no hint item.
- [x] 4.9 Test (test-plan #E13, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: tools neither declare nor select `read`/`bash`, catalogue 190 · render · `sections.skills` not set by the feature, no hint.
- [x] 4.10 Test (test-plan #E14, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: `read` selected but hidden, catalogue 190 · render · `skills` section is the pinned block.
- [x] 4.11 Test (test-plan #E17, seam real pi + skills body + earlier writer), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: an extension registered before the context manager sets `sections.skills = "y"` · render · section is `y`, no hint.
- [x] 4.12 Test (test-plan #E18, seam real pi + skills body + later writer), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: an extension registered after assigns `sections.skills = "x"` · render · no error, section is `x`.
- [x] 4.13 Test (test-plan #E19, seam real pi + skills body + later guard), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: pinned `implement` installed; a later guard removes it by (a) splice (b) new-array assignment · render · the section omits `implement` in both variants.
- [x] 4.14 Test (test-plan #E20, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: pinned `release-cut` not installed · render · block omits it and 0 `[context-manager]` warnings.
- [x] 4.15 Test (test-plan #E21, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/agent-session.contract.test.ts`: pinned descriptions of 110 / 111 characters · render · 110 whole, 111 truncated to 110.
- [x] 4.16 Test (test-plan #X5, seam real pi + skills body), file `CM/__tests__/skills-section.contract.test.ts`, exemplar `CM/__tests__/chassis-faults.test.ts`: a catalogue entry with a missing `filePath` file and an undefined description · render + hint + search in one turn · the turn completes, the section renders, no exception escapes.
- [x] 4.17 Test (test-plan #E22, seam real pi + skills body, forced prompt), file `CM/__tests__/skills-forced.test.ts`, exemplar `CM/__tests__/pinned-forced.test.ts`: kernel `refused`, feature on, an earlier extension forces the prompt · two user turns · exactly 1 `[context-manager]` forced-prompt line.
- [x] 4.18 Test (test-plan #E23, seam real pi + skills body, forced prompt), file `CM/__tests__/skills-forced.test.ts`, exemplar `CM/__tests__/pinned-forced.test.ts`: skills-only, an earlier extension returns `systemPrompt: "F"` · user turn with a matching prompt · request system text `F`, no hint, 1 forced line.
- [x] 4.19 Test (test-plan #E24, seam real pi + skills body, forced prompt), file `CM/__tests__/skills-forced.test.ts`, exemplar `CM/__tests__/pinned-forced.test.ts`: kernel `active` logs its verbatim forced line, feature on · two user turns · exactly 1 forced line in total, the kernel's text.
- [x] 4.20 Add the `skills/section.ts` row in `CM/skills/AGENTS.md`. Verify it names the accessor and the step-aside rule.
- [x] 4.21 Delegate to DocScribe: promote durable decision D2 (render-time `sections.skills` accessor, options-object binding, why eager strings leak) into `docs/context-manager.md`. Verify the skills subsection names D2.
- [x] 4.22 Add a line to the `plan-pi-core-bump` skill checklist pointing at `CM/__tests__/skills-section.contract.test.ts` (the D2 accessor seam). Verify the line is present. (The `plan-pi-core-bump` skill is a project-memory skill outside this repo: `~/.pi/agent/projects-memory/pi-agent-dashboard/skills/plan-pi-core-bump/SKILL.md`; the line is Verification item 5 there.)

## 5. skill_search tool

Blocked by: 2, 4

- [x] 5.1 Implement `CM/skills/tool.ts`: typebox schema `(query, limit?, load?)`, default limit 5 clamped 1..15, never throws, single no-match line with the catalogue size, `load` reads only the top hit's bound-catalogue `filePath` capped at 2000 lines / 50 KB with a truncation line; catalogue read from the bound `systemPromptOptions` object at call time (design D2, D8). Verify the group 5 tests pass.
- [x] 5.2 Implement the lifecycle (design D8): register in `session_start` or the lazy first event only for enabled sessions, re-register on resume and reload, remove a restored `skill_search` in off sessions only when present (kernel ownership check), reserve the name in a new `SKILLS_TOOL_NAMES` list consulted next to the unchanged `KERNEL_TOOL_NAMES`. Verify the group 5 tests and `CM/__tests__/extension-points.test.ts` pass.
- [x] 5.3 Test (test-plan #E25, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: team policy grants only `ship-it` · `skill_search({query:"release"})` · only `ship-it` may be returned and size 1 reported.
- [x] 5.4 Test (test-plan #E26, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: a later handler reassigns `options.skills` without `release-cut` · `skill_search({query:"release cut"})` · `release-cut` absent, size equals the reassigned length.
- [x] 5.5 Test (test-plan #E28, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: 40 matching skills · `limit` omitted / 0 / 1 / 15 / 16 / 100 · 5 / 1 / 1 / 15 / 15 / 15 hits.
- [x] 5.6 Test (test-plan #E31, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: catalogue 40 · queries `zzqx`, empty, spaces, `$(rm -rf)`, a 10 000-character string · each returns 1 line with the query and `40`, no throw.
- [x] 5.7 Test (test-plan #E32, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: top hit `release-cut` with a 30-line `SKILL.md` · `load:true` · hit list followed by the full file text.
- [x] 5.8 Test (test-plan #E33, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: `SKILL.md` of 2000 / 2001 lines and 50 KB / 50 KB + 1 byte · `load:true` · the limits pass unchanged; over-limit files truncated with one truncation line.
- [x] 5.9 Test (test-plan #X1, seam `skill_search` execute), file `CM/__tests__/skills-tool.test.ts`, exemplar `CM/__tests__/context-get.test.ts`: the top hit's `SKILL.md` deleted after session start · `load:true` · hit list plus exactly 1 failure line, no throw.
- [x] 5.10 Test (test-plan #E35, seam chassis dispatch + kernel state), file `CM/__tests__/skills-tools.contract.test.ts`, exemplar `CM/__tests__/tools-registration.contract.test.ts`: global enables, the process loaded it, session project file `skills.enabled:false` · session start · `skill_search` not active.
- [x] 5.11 Test (test-plan #E36, seam chassis dispatch + kernel state), file `CM/__tests__/skills-tools.contract.test.ts`, exemplar `CM/__tests__/tools-registration.contract.test.ts`: session started with `--tools read,grep`, feature on · session start · `skill_search` not active.
- [x] 5.12 Test (test-plan #E37, seam chassis dispatch + kernel state), file `CM/__tests__/skills-tools.contract.test.ts`, exemplar `CM/__tests__/resume.contract.test.ts`: feature on, session persisted and resumed · first run after resume · `skill_search` active.
- [x] 5.13 Test (test-plan #E38, seam chassis dispatch + kernel state), file `CM/__tests__/skills-tools.contract.test.ts`, exemplar `CM/__tests__/resume.contract.test.ts`: transcript has `skill_search` active, session now resolves off, another tool pending · resume · `skill_search` removed, the pending tool untouched.
- [x] 5.14 Test (test-plan #E39, seam chassis dispatch + kernel state), file `CM/__tests__/skills-tools.contract.test.ts`, exemplar `CM/__tests__/tools-registration.contract.test.ts`: a consumer registers a tool named `skill_search` · consumer tool registration · rejected as reserved; `KERNEL_TOOL_NAMES` unchanged.
- [x] 5.15 Add the `skills/tool.ts` row in `CM/skills/AGENTS.md`. Verify the row lists the parameters, clamp and load cap.

## 6. Per-prompt hint

Blocked by: 2, 4

- [x] 6.1 Implement `CM/skills/hint.ts` (design D3, D6): rank the first 300 prompt characters on name and description against `systemPromptOptions.skills` at handler time; skip prompts under 6 words, `/` prompts, `<skill name=` blocks, forced-prompt runs, `hint:false` and step-aside runs; floor `HINT_MIN_SCORE = 6`; up to 3 unpinned names, no paths, ≤ 300 characters. Verify the group 6 tests pass.
- [x] 6.2 Implement delivery (design D3): kernel active → a message provider in the session registry slot with its own `hint` item kind and budget outside the cue budget, included by the deferred and `injectLate` paths; kernel not active → the skills body returns the single `context-manager` message itself; dropped beside a displayed onboarding item; user runs only. Verify the group 6 tests and the existing injection suites pass.
- [x] 6.3 Test (test-plan #E40, seam skills `before_agent_start` hint path), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: prompt `I want to cut a new release of the dashboard: bump versions, tag and publish`, `release-cut` installed and unpinned · user turn · one `context-manager` message whose hint names `release-cut`.
- [x] 6.4 Test (test-plan #E41, seam hint path), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: matching prompts of 5 and 6 words · user turn · 5 → no hint, 6 → hint.
- [x] 6.5 Test (test-plan #E42, seam hint path), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: matching prompt with (a) `skills.hint:false` (b) `/review` prefix (c) pi-expanded `<skill name="release-cut">` (d) top score 5.9 · user turn · no hint in any case; score ≥ 6.0 → hint.
- [x] 6.6 Test (test-plan #E43, seam hint path), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: 5 unpinned skills above the floor with long names and 1 pinned above it · user turn · ≤ 3 names, ≤ 300 characters, no file path, pinned name absent.
- [x] 6.7 Test (test-plan #E34, seam hint path + `skill_search` execute), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: a later guard removes `release-cut`, the prompt matches it · user turn then `skill_search({query:"release cut", load:true})` · the hint may name `release-cut` (documented leak); the tool returns no `release-cut` and loads nothing from its path.
- [x] 6.8 Test (test-plan #E44, seam hint path), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: first-contact nudge pending, matching prompt · first user turn · one displayed message with the whole nudge and no hint.
- [x] 6.9 Test (test-plan #E45, seam hint path through chassis dispatch), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/first-run-injection.test.ts`: kernel active, two 300-character lessons cues plus a hint · user turn · exactly 1 `context-manager` message holding both cues and the hint.
- [x] 6.10 Test (test-plan #E46, seam hint path through chassis dispatch), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/refusal-tools.test.ts`: kernel `refused`, hint on, score ≥ floor · user turn · exactly 1 `context-manager` message holding only the hint.
- [x] 6.11 Test (test-plan #E47, seam hint path), file `CM/__tests__/skills-hint.test.ts`, exemplar `CM/__tests__/retry-run.contract.test.ts`: feature on, matching previous prompt · Retry dispatch (`customType: "pi-dashboard:retry"`) · no `context-manager` message on that run.
- [ ] 6.12 Calibrate the hint floor on the replay set before ship: measure the false-hint rate across floors and record the chosen value in design D6 (test-plan #M3, test-plan: manual-only).
- [x] 6.13 Add the `skills/hint.ts` row in `CM/skills/AGENTS.md` and update the `injection.ts` row in `CM/AGENTS.md`. Verify both rows mention the hint item kind.
- [x] 6.14 Delegate to DocScribe: promote durable decision D3 (persisted `before_agent_start` hint, one message per user run in every kernel state, the accepted guard-order leak) into `docs/context-manager.md`. Verify the subsection names D3 and the leak.

## 7. Status and logging

Blocked by: 3, 4

- [x] 7.1 Add `CM/skills/status.ts` (skills block: state, catalogue size or `not yet bound`, resolved and missing pins, hint, source layer per key) printed by the kernel's `status.ts` in every kernel state before its early returns and by the skills-only `/context`; write the once-per-session `[context-manager]` skills log line at the session's first `turn_start` (design D2, D10). Verify the group 7 tests pass.
- [x] 7.2 Test (test-plan #E48, seam status and log module), file `CM/__tests__/skills-status.test.ts`, exemplar `CM/__tests__/status.test.ts`: first run `custom`, 190 visible after all handlers, pins `a`,`b` with `b` absent · that run then a 2nd run · exactly 1 log line with `active`, `190`, pinned `a`, missing `b` and the source layer per key.
- [x] 7.3 Test (test-plan #E49, seam status and log module), file `CM/__tests__/skills-status.test.ts`, exemplar `CM/__tests__/status.test.ts`: skills-only after one turn, 190 skills · `/context status` · kernel `disabled`, skills `active`, `190`, pinned names.
- [x] 7.4 Test (test-plan #E50, seam status and log module), file `CM/__tests__/skills-status.test.ts`, exemplar `CM/__tests__/status.test.ts`: (a) a refused session (b) skills-only before any run · `/context status` · (a) `refused` lines plus the skills block (b) `catalogue: not yet bound`.
- [x] 7.5 Update the `status.ts` row in `CM/AGENTS.md` and add `skills/status.ts` to `CM/skills/AGENTS.md`. Verify both rows mention the skills block.

## 8. context-budget reports the pinned section

Blocked by: none

- [x] 8.1 Add a fallback in `packages/context-budget/src/analyze.ts` that measures the `<skills>` section when no `<available_skills>` block is present. Verify 8.2 passes and the existing analyze suite stays green.
- [x] 8.2 Test (test-plan #E60, seam context-budget `analyze()`), file `packages/context-budget/src/__tests__/analyze.test.ts` (extend; exemplar itself): a system prompt with a `<skills>` pinned section and no `<available_skills>` · `analyze()` · skills category bytes equal the `<skills>` section length, non-zero.
- [x] 8.3 Update the `analyze.ts` row in the context-budget `AGENTS.md`. Verify the row names the fallback.

## 9. Settings plugin package and routes

Blocked by: none

- [x] 9.1 Scaffold `packages/skill-search-settings-plugin` per the `add-new-plugin-package-checklist` skill and `context-mode-settings-plugin` (design D9): id `skill-search-settings`, `hostApi: "^2.10.0"`, `requires.piExtensions: ["@blackbelt-technology/pi-dashboard-context-manager"]`, claim `settings-section` with `module` and `placement: {kind: "embed", page: "library", title: "Skill search"}`, manifest `routeTiers` (tier `operate`) and `mcpDenylist`, server and client entries, i18n catalog, vitest registration, `piDashboard.bundledPlugins`, client workspace dependency and `.github/workflows/publish.yml`. Verify the manifest contract test and `client/src/__tests__/lazy-plugin-claims.test.ts` pass.
- [x] 9.2 Implement `src/server/`: fixed path `~/.pi/dashboard/context_manager.json`; GET effective values with `corrupt`, `contextManagerInstalled` (null when unknown), server env override and the global-scope picker list (global skills plus packages with `scope !== "local"`, names failing pi's `validateName` flagged with a reason, `scanFailed` on scan failure); PUT accepting `{enabled?, pinned?, hint?}` only, replacing `skills` with a pid-plus-random temp file and rename, 409 on a non-object file; `preHandler: ctx.networkGuard` and the context-mode-settings rate limit. Verify the group 9 tests pass.
- [x] 9.3 Test (test-plan #E51, seam plugin GET/PUT via fastify `inject`), file `packages/skill-search-settings-plugin/src/server/__tests__/routes.test.ts`, exemplar `packages/context-mode-settings-plugin/src/server/__tests__/routes.test.ts`: file `{"enabled": false, "git": {"searchWaitMs": 40}}` · `PUT {enabled:true}` · file keeps `enabled:false` and the same `git`, adds `skills.enabled:true`.
- [x] 9.4 Test (test-plan #E52, seam plugin GET/PUT), same file and exemplar: no file · `PUT {enabled:true}` · file is exactly `{"skills":{"enabled":true}}`.
- [x] 9.5 Test (test-plan #E53, seam plugin GET/PUT), same file and exemplar: file bytes `{"enabled": tru` · `PUT {enabled:true}` then `GET` · PUT 409 naming the file with bytes unchanged; GET 200 defaults with `corrupt: true`.
- [x] 9.6 Test (test-plan #E54, seam plugin GET/PUT), same file and exemplar: body with a `path` field, and with a `cwd` field · `PUT` · 400 and no file written.
- [x] 9.7 Test (test-plan #E55, seam plugin GET/PUT), same file and exemplar: pinned entries 64-char, 65-char, `../etc/passwd`, `a--b`, `-a`, `a-`, `A`, a duplicate pair; 50 vs 51 entries; `enabled:"yes"` · `PUT` · 64 and 50 accepted; every other case 400 with an error keyed to its field and the file unchanged.
- [x] 9.8 Test (test-plan #E56, seam plugin GET/PUT), same file and exemplar: file `skills.pinned:["a"]` · `PUT {enabled:true}` · `skills` has no `pinned` key.
- [x] 9.9 Test (test-plan #E57, seam plugin GET/PUT), same file, exemplar `packages/gmail-plugin/src/server/__tests__/routes.test.ts`: a non-loopback client without authorisation · `PUT` · 403 and the file unchanged.
- [x] 9.10 Test (test-plan #E58, seam plugin GET/PUT), same file, exemplar `packages/context-mode-settings-plugin/src/server/__tests__/routes.test.ts`: scan with global `web-scraper`, cwd-local `release-cut`, user-scope package `browser`, invalid installed `Bad_Name` · `GET` · offers `web-scraper`, `browser` and `Bad_Name` flagged invalid with a reason; not `release-cut`.
- [x] 9.11 Test (test-plan #E59, seam plugin GET/PUT), same file and exemplar: server env `PI_CONTEXT_MANAGER_SKILLS=0` · `GET` · response reports the env override and its value.
- [x] 9.12 Test (test-plan #X2, seam plugin GET/PUT), same file and exemplar: `isPiExtensionInstalled` absent or rejecting, `getPiResources` rejecting · `GET` · 200, `contextManagerInstalled: null`, empty list with `scanFailed: true`.
- [x] 9.13 Test (test-plan #X3, seam plugin GET/PUT), same file and exemplar: two concurrent `PUT`s with different `pinned` · both resolve · the file is valid JSON equal to one body's `skills`, and no `*.tmp` file remains.
- [x] 9.14 Add the package `AGENTS.md`, `src/server/AGENTS.md` rows and a README. Verify with `kb agents packages/skill-search-settings-plugin/src/server/index.ts`.

## 10. Settings section UI

Blocked by: 9

- [x] 10.1 Finish the mockup loop for Settings ▸ Library ▸ Skill search: the mock `mockups/2026-12-10-skill-search-settings` and `mockups/ui-plan.md` exist (switch, hint switch, pinned chips with the APG combobox and free names, DEFAULT/Changed pills, scope / env / not-installed / corrupt / scan-failed states, phone). Load budget raised to 1,200 requests; accepted with `mock-decide` (`decision.json` `accepted`).
- [x] 10.2 Implement `src/client/` from the accepted mock: runtime field kit (`ToggleField`, `FieldShell`), `SettingsNotice`, the APG combobox, `useSettingsDraftSource` for the host Save bar, all strings in the plugin i18n catalog. Verify the group 10 tests pass and `npm run build` succeeds.
- [x] 10.3 Test (test-plan #F1, seam rendered Settings ▸ Library page), file `tests/e2e/skill-search-settings.spec.ts`, exemplar `tests/e2e/context-mode-settings.spec.ts`: plugin installed · open Settings ▸ Library (Skills tab) · a `Skill search` section is visible after the Skill Atlas section.
- [x] 10.4 Test (test-plan #F2, seam rendered Library page), same file and exemplar: global file without `skills` · open the section · switch Off with a Default pill and 9 built-in pin chips with a Default pill.
- [x] 10.5 Test (test-plan #F3, seam rendered Library page), same file and exemplar: file `{"enabled": false}` · toggle Search-only skills and click the host Save · Save bar gone, file holds `enabled:false` and `skills.enabled:true`, pill reads Changed after reload.
- [x] 10.6 Test (test-plan #F4, seam rendered Library page), same file and exemplar: the scan lacks `release-cut` · type `release-cut`, Enter, Save · a `release-cut` chip and the file's `skills.pinned` ends with it.
- [x] 10.7 Test (test-plan #F5, seam rendered Library page), same file and exemplar: picker input · type `Release_Notes`, then press Enter · no error while typing; after Enter an error naming the fix and no chip.
- [x] 10.8 Test (test-plan #F6, seam rendered Library page), same file and exemplar: GET stubbed with `contextManagerInstalled` false, then null · open the section · false shows the not-installed notice; null shows none.
- [x] 10.9 Test (test-plan #F7, seam rendered Library page), same file and exemplar: GET stubbed with the env override, then with `corrupt:true` · open the section · env notice naming `PI_CONTEXT_MANAGER_SKILLS`; corrupt shows an error notice and disables all controls.
- [x] 10.10 Test (test-plan #F8, seam rendered Library page), same file and exemplar: section loaded · Tab through, Space on the switch, Enter on a chip remove, type + Enter in the input, Save · each control receives focus and changes state; the file reflects the edit.
- [x] 10.11 Test (test-plan #F9, seam rendered Library page), same file, exemplar `tests/e2e/access-grant-dialog.spec.ts`: viewport 375 × 760 · open Settings ▸ Library · the section has no horizontal overflow (`scrollWidth ≤ clientWidth`) and the switch sits below its label.
- [ ] 10.12 Check the Skill search section in the dark theme against the accepted mock (test-plan #F10, test-plan: manual-only).
- [x] 10.13 Add `src/client/AGENTS.md` rows. Verify each client file has a row.

## 11. User documentation

Blocked by: 10

- [x] 11.1 Update `packages/docs-site/src/content/docs/mobile-sharing-settings/settings-pi-library.mdx` with the Skill search section (what search-only skills does, the trade-off, pins, hint, scope and precedence). Add or update its capture target with `covers` ids so frames are re-recorded via `capture`/`capture:try` into `packages/docs-site/frames/`; delegate the `docs/user-features.md` bullet to DocScribe and map it in `packages/docs-site/src/user-features-map.json`. Verify `pnpm --filter ./packages/docs-site build`, `check-frames` and `check-inventory` pass. (Done without a new frame: the docker capture harness crash-looped, so the section is covered by the existing `settings-library` target; re-record it with a full `capture` run.)

## 12. End-to-end verification

Blocked by: 5, 6, 7, 10

- [ ] 12.1 In a real pi session in this repo with `PI_CONTEXT_MANAGER_SKILLS=1`, capture the provider request and compare with the feature off: system part ≥ 80K characters smaller and no `<available_skills>` (test-plan #M1, test-plan: manual-only).
- [ ] 12.2 Re-run `N=300 node --experimental-strip-types spike/skill-search-retrieval/scripts/big.mts llm` against `CM/skills/rank.ts`: recall@3 ≥ 42.0% (test-plan #M2, test-plan: manual-only).

## Workflow follow-up

- `context-manager-plugin-cutover` (phase 6) must fold `skill-search-settings-plugin` into the unified `context-manager-plugin`. Add it to that change's scope when it is drafted.
- Archive after review requirements are satisfied (`ship-change`).
