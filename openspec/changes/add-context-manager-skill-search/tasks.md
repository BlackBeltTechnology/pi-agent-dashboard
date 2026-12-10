# Tasks

## 1. Skills settings resolution

Blocked by: none

- [ ] 1.1 Write failing tests in `packages/context-manager/src/__tests__/config.test.ts` (seam: `resolveSkills(cwd)`). Cover:
  - per-key layering (project `pinned` over global `pinned`)
  - `PI_CONTEXT_MANAGER_SKILLS` `1`/`0` overriding `enabled`
  - defaults (`enabled` false, `pinned` = `DEFAULT_PINNED`, `hint` true)
  - wrong-type keys falling through with one warning per process naming file and key
  - an unknown env value warned once

  Verify they fail.
- [ ] 1.2 Implement `resolveSkills(cwd) → {enabled, pinned, hint, sources}` and `DEFAULT_PINNED` (design D6) in `config.ts`, reusing the warn-once machinery. Verify the 1.1 tests pass with `npx vitest run --project context-manager config`.
- [ ] 1.3 Update the `config.ts` row in `packages/context-manager/src/AGENTS.md` (`resolveSkills`, `DEFAULT_PINNED`, env var). Verify the row names both symbols.

## 2. Skill ranker

Blocked by: none

- [ ] 2.1 Write failing tests `src/__tests__/skills-rank.test.ts` (seam: `rank()`) on a fixture catalogue of about 20 skills. Cover:
  - name-token bonus
  - body snippet weighted 0.3
  - stop words ignored
  - `bump version tag publish npm` ranks a `release-cut` fixture in the top 3
  - an empty query returns `[]`
  - frontmatter stripped from the body snippet

  Verify they fail.
- [ ] 2.2 Port `spike/skill-search-retrieval/extension-snapshot/rank.ts` to `src/skills/rank.ts` as pure functions (`tokenize`, `rank`, `bodySnippet` with a per-path session cache injected), per design D4. Verify 2.1 passes.
- [ ] 2.3 Add `src/__tests__/skills-rank.perf.budget.test.ts` (seam: `rank()`): 200 queries over a synthetic 500-skill catalogue, p95 ≤ 25 ms, snippets pre-cached. Verify it passes with `RUN_BUDGET_TESTS=1` and is excluded from the default run by `BUDGET_TEST_EXCLUDE`.
- [ ] 2.4 Add the `skills/rank.ts` row (and `skills/AGENTS.md` if the directory is new) and the test rows. Verify with `kb agents packages/context-manager/src/skills/rank.ts`.

## 3. Pinned block replaces the skill index (gating outside the kernel gate)

Blocked by: 1, 2

- [ ] 3.1 Write failing tests `src/__tests__/skills-section.test.ts` (seam: real pi `buildSystemPromptSections` + skills hook + a splicing guard). Cover:
  - an active feature renders no `<available_skills>` and the pinned block names the catalogue size, `skill_search` and the installed pinned skills only
  - a guard registered after the context manager that removes a pinned skill leaves it out of the rendered section; also run with the guard registered before
  - byte-identical section text across two turns
  - an empty catalogue leaves pi's section untouched
  - a forced `systemPrompt` is left unchanged with one log line per session

  Verify they fail.
- [ ] 3.2 Implement `src/skills/section.ts`: block renderer plus the render-time enumerable getter on `systemPromptOptions.sections.skills` over the live `systemPromptOptions.skills` array, memoised per (catalogue hash, settings hash), per design D2. Verify 3.1 passes.
- [ ] 3.3 Write failing tests in `src/__tests__/chassis.test.ts` and an extension-load test (seam: chassis `before_agent_start` dispatch). Cover:
  - kernel off + skills off: registers nothing and the prompt is byte-identical to no package ("Default is off")
  - kernel off + skills on: the chassis is registered, the kernel state stays `disabled`, no consumer is dispatched, the skills hook runs
  - kernel `refused` + skills on: the skills hook still runs

  Verify they fail.
- [ ] 3.4 Wire it: `extension.ts` registers the chassis when `resolveEnabled` OR `resolveSkills().enabled`; the chassis calls the ungated skills hook body before the gated dispatch on `session_start`, `before_agent_start` and `session_shutdown` (design D1). Verify 3.3 and the existing chassis/state suites pass with `npx vitest run --project context-manager`.
- [ ] 3.5 Update the `extension.ts`, `chassis.ts` and new `skills/section.ts` rows in `src/AGENTS.md`. Verify each row mentions the skills gating.
- [ ] 3.6 Delegate to DocScribe: promote durable decisions D1 (ungated skills hook inside the single subscription) and D2 (render-time `sections.skills` accessor and why eager strings leak) into `docs/context-manager.md`. Verify the doc has a skills subsection naming both decisions.

## 4. skill_search tool

Blocked by: 2, 3

- [ ] 4.1 Write failing tests `src/__tests__/skills-tool.test.ts` (seam: `skill_search` tool `execute`). Cover:
  - ranked hits with name, description and path
  - default limit 5; `limit: 100` clamped to 15
  - no match and empty query return a single line with the catalogue size
  - a policy-filtered catalogue never returns a hidden skill and reports size 1
  - `disable-model-invocation` skills excluded
  - `load: true` appends the top hit's full `SKILL.md`
  - a deleted file yields a failure line and no throw
  - a path not in the catalogue cannot be loaded

  Verify they fail.
- [ ] 4.2 Implement `src/skills/tool.ts` (typebox schema, never throws, reads only catalogue `filePath`s) and register it from the skills hook at `session_start`, or lazily on the first event when `session_start` did not reach it. Registration is independent of kernel state and untouched by refusal. Verify 4.1 passes.
- [ ] 4.3 Add a test in `src/__tests__/state.test.ts` (seam: chassis dispatch + state) that a session refused by package identity keeps `skill_search` in the active tool set while `context_search` and `context_get` are removed ("Skills survive refusal"). Verify it passes.
- [ ] 4.4 Add the `skills/tool.ts` row in `src/AGENTS.md`. Verify the row lists the parameters and the load boundary.

## 5. Per-prompt hint in the single context-manager message

Blocked by: 3

- [ ] 5.1 Write failing tests `src/__tests__/skills-hint.test.ts` (seam: `hintItem(prompt, entries)`). Cover:
  - a release prompt names `release-cut`
  - pinned skills excluded
  - nothing below the score floor 6
  - at most 3 skills
  - a prompt under 8 words adds the previous 2 user prompts (weight 1.0) and the last 400 characters of assistant text (weight 0.5) from session entries
  - slash prompts and `hint: false` give no item

  Verify they fail.
- [ ] 5.2 Implement `src/skills/hint.ts` (design D5), returning a `cue` `MessageItem` with priority below lessons cues. Verify 5.1 passes.
- [ ] 5.3 Write failing tests in `src/__tests__/injection.test.ts` (seam: chassis `before_agent_start` dispatch). Cover:
  - kernel active: the hint joins lessons cues in one `context-manager` message within the 2-item / 600-character budget
  - kernel `refused` or `disabled`: exactly one `context-manager` message with only the hint, `display: false`
  - a `custom` run (Retry): no message, and the item stays eligible
  - no item: no message

  Verify they fail.
- [ ] 5.4 Implement the delivery: the injection owner collects `hintItem` while `active`; the skills hook body emits the message itself otherwise (design D3). Verify 5.3 and the existing injection suite pass.
- [ ] 5.5 Add the `skills/hint.ts` row and update the `injection.ts` row in `src/AGENTS.md`, then delegate to DocScribe the promotion of durable decision D3 (single-message delivery across kernel states) into `docs/context-manager.md`. Verify the doc states the single-message rule for the hint.

## 6. Status and logging

Blocked by: 1, 3

- [ ] 6.1 Write failing tests in `src/__tests__/status.test.ts` (seam: `statusReport`). Cover:
  - a `skills:` block (state, catalogue size, resolved and missing pins, hint, source layer per key) in `active`, `refused` and `disabled` kernel states
  - `/context status` registered when only skills is enabled, showing kernel `disabled` and skills `active`

  Verify they fail.
- [ ] 6.2 Extend `status.ts` and add the once-per-session `[context-manager]` skills state log line. Verify 6.1 passes and the log line appears once across two turns in a chassis test.
- [ ] 6.3 Update the `status.ts` row in `src/AGENTS.md`. Verify the row mentions the skills block.

## 7. Settings plugin package and routes

Blocked by: none

- [ ] 7.1 Scaffold `packages/skill-search-settings-plugin`, following the `add-new-plugin-package-checklist` skill and `context-mode-settings-plugin`:
  - manifest id `skill-search-settings`; claim `settings-section` with nav `{group: "resources"}`
  - `server` and `client` entries; no bridge
  - `requires.piExtensions` naming the context-manager package
  - `configSchema`, i18n catalog, tsconfig, vitest config, root vitest/workspace registration

  Verify `npx vitest run --project skill-search-settings-plugin` runs (empty suite ok) and the manifest contract test passes.
- [ ] 7.2 Write failing route tests `src/server/__tests__/routes.test.ts` (seam: plugin `GET/PUT` via fastify `inject`). Cover:
  - GET returns global values with DEFAULT markers and the built-in pinned list when unset
  - PUT merge-writes only `skills`, preserving `enabled` and other keys
  - a missing file is created with only `skills`
  - an invalid-JSON file gets 409 and stays byte-identical
  - per-key validation errors (types, 50-entry cap, name pattern, unknown keys, `path`/`cwd` fields)
  - an omitted key removes it
  - the atomic write leaves no partial file (temp file plus rename)
  - an unauthorised remote write is refused

  Verify they fail.
- [ ] 7.3 Implement `src/server/` (fixed path `~/.pi/dashboard/context_manager.json`, read-modify-write with atomic rename, the same rate limit and guard as context-mode-settings, picker list from `GetPiResourcesFn()` without cwd, and the server env `PI_CONTEXT_MANAGER_SKILLS` flag), per design D7. Verify 7.2 passes.
- [ ] 7.4 Add package `AGENTS.md`, `src/server/AGENTS.md` rows and a README. Verify with `kb agents packages/skill-search-settings-plugin/src/server/index.ts`.

## 8. Settings section UI

Blocked by: 7

- [x] 8.1 Finish the mockup loop for Settings ▸ Library ▸ Skill search: the mock `mockups/2026-12-10-skill-search-settings` and `mockups/ui-plan.md` exist (switch, hint switch, pinned chips with the APG combobox and free names, DEFAULT/Changed pills, scope / env / not-installed / corrupt / scan-failed states, phone). Load budget raised to 1,200 requests; accepted with `mock-decide` (`decision.json` `accepted`). Dark theme still to check by eye during implementation.
- [ ] 8.2 Write failing jsdom tests `src/client/__tests__/SkillSearchSettings.test.tsx` (seam: `SkillSearchSettings` component). Cover:
  - DEFAULT badge and built-in pins when unset
  - discovered skills offered with descriptions
  - a typed name `release-cut` added as a chip and saved
  - chip removal
  - reset per field
  - notices rendered, including the env override notice
  - the 409 error shown
  - every control reachable and operable by keyboard with an accessible name

  Verify they fail.
- [ ] 8.3 Implement `src/client/` with the shared settings field components, `SettingsGroup` and `SettingsNotice`, and all strings in the i18n catalog, matching the accepted mock. Verify 8.2 passes and `npm run build` succeeds.
- [ ] 8.4 Add `src/client/AGENTS.md` rows. Verify each client file has a row.

## 9. End-to-end verification

Blocked by: 4, 5, 6, 8

- [ ] 9.1 In a real pi session in this repo with `PI_CONTEXT_MANAGER_SKILLS=1`, capture the provider request (`spike/skill-search-retrieval/scripts/payload-log.ts` or `context-budget`) and compare with the feature off. Verify the system part shrinks by at least 80K characters and the request contains no `<available_skills>`.
- [ ] 9.2 With pi-hermes-memory loaded (kernel `refused`), run a prompt asking to cut a release. Verify the turn's `context-manager` message names `release-cut`, `skill_search` is callable and returns it, and `/context status` shows kernel `refused` and skills `active`.
- [ ] 9.3 Toggle the feature in the dashboard Settings section, then start a new session. Verify the file holds only the changed `skills` keys next to untouched keys, and the new session follows the toggle while the old one does not.
- [ ] 9.4 Re-run `N=300 node --experimental-strip-types spike/skill-search-retrieval/scripts/big.mts llm` against the shipped ranker (point the import at `packages/context-manager/src/skills/rank.ts`). Verify implemented recall@3 stays at or above 42.0% (the dossier baseline).
- [ ] 9.5 Add a line to the `plan-pi-core-bump` skill's checklist pointing at `skills-section.test.ts` (the D2 accessor seam). Verify the line is present.

## Workflow follow-up

- `context-manager-plugin-cutover` (phase 6) must fold `skill-search-settings-plugin` into the unified `context-manager-plugin`. Add it to that change's scope when it is drafted.
- Archive after review requirements are satisfied (`ship-change`).
