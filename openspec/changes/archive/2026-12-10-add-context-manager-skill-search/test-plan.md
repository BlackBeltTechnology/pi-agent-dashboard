# Test Plan — add-context-manager-skill-search

Stage: design   Generated: 2026-12-10

No clarifications: every slot resolves to a spec or design value (hard gate passed with no gaps).
Requirement refs: `CSS` = `specs/context-skill-search`, `SSS` = `specs/skill-search-settings`, `CMR` = `specs/context-manager-runtime` (MODIFIED), `D#` = design decision.
UI rows are L3: the rendered settings page is the browser tier, and the L1 glob (`*.test.ts`) excludes `.tsx`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | CSS settings once per session · Project pins override | decision-table | L1 | automated | global `{skills:{enabled:true,pinned:["a"]}}`, project `{skills:{pinned:["b"]}}` | `resolveSkills(cwd)` | `{enabled:true, pinned:["b"], hint:true}`, sources `enabled: global`, `pinned: project`, `hint: default` |
| E2 | CSS · Env switches off | decision-table | L1 | automated | global `skills.enabled: true`, `PI_CONTEXT_MANAGER_SKILLS` = `0` / `1` / `false` / unset | `resolveSkills(cwd)` | `enabled` false / true / false / true; source `env` for the three set values |
| E3 | CSS · Absent object means off; CMR · Default is off | equivalence | L1 | automated | no env, no file sets `enabled` or any `skills` key; real pi session with and without the package | run one user turn | system prompt, active tool names, tool results and messages byte-identical between the two sessions |
| E4 | CSS · Mid-session edit waits | state-transition | L1 | automated | session A started with global `pinned:["a"]` | rewrite global file to `["b"]`, run a 2nd turn in A, start session B | A's `skills` section still names `a`; B's names `b` |
| E5 | CSS invalid settings · Wrong type falls through | equivalence | L1 | automated | project `skills.enabled: "yes"`, global `skills.enabled: true`; two sessions in one process | `resolveSkills` twice | `enabled` true both times; exactly 1 warning containing the project path and `skills.enabled` |
| E6 | CSS invalid settings | equivalence | L1 | automated | project `skills.pinned: "ship-it"` (string), then `skills.pinned: [1]`, unknown key `skills.foo: 1` | `resolveSkills` | both invalid `pinned` fall to global/default with one warning each; `foo` logs nothing |
| E7 | CMR inert unless enabled · Skills alone / Env overrides; D1 | decision-table | L1 | automated | 4 combos of kernel `enabled` × `skills.enabled` at load cwd | call the entry factory with a recording `pi` and a module-load probe | off/off: 0 `pi.on`, 0 tools, 0 commands; off/on: exactly `session_start`, `before_agent_start`, `turn_start`, `session_shutdown` + `/context`, no module from `chassis`/`registry`/`state`/`scopes`/`blackhole` loaded; on/×: `kernel.js` loaded |
| E8 | CSS independent of kernel · Active beside the old packages; CMR · Skills survive refusal | state-transition | L1 | automated | kernel `active`, `skills.enabled` on, pi-hermes-memory tool source appears | state becomes `refused` | `context_search`/`context_get` leave the active set; `skill_search` stays; `skills` section still the pinned block |
| E9 | CSS independent of kernel · Active with the kernel disabled | decision-table | L1 | automated | kernel `enabled` off, `skills.enabled` on, catalogue 40 | first user turn | `skill_search` active; `context_search` not registered; `skills` section is the pinned block |
| E10 | CSS · Two in-process sessions | equivalence | L1 | automated | session A catalogue {`alpha-*` ×35}, session B {`beta-*` ×35}, one process | `skill_search("alpha")` in B; render both sections | B returns no `alpha-*`; each section names only its own catalogue size and pins |
| E11 | CSS steps aside · small catalogue; D5 | BVA | L1 | automated | visible catalogue 29 / 30; and 31 with 2 `disable-model-invocation` | render with real pi `buildSystemPromptSections` | 29 → pi's full `<available_skills>` and no hint; 30 → pinned block; 31−2 = 29 → full index |
| E12 | CSS · Team session with a small grant set | state-transition | L1 | automated | guard registered before the CM leaves 6 skills, feature on | user turn with a hint-matching prompt | full index of the 6 skills rendered; no `context-manager` hint item |
| E13 | CSS · Session without a reader | decision-table | L1 | automated | tools neither declare nor select `read`/`bash`, catalogue 190 | render | `sections.skills` not set by the feature; no hint |
| E14 | CSS · Hidden reader still counts | decision-table | L1 | automated | `read` selected but hidden, catalogue 190 | render | `skills` section is the pinned block |
| E15 | CSS index replaced · Full index gone | equivalence | L1 | automated | 190 skills, pins 5 installed of 9 | render with real pi | no `<available_skills>`; section contains `190`, `skill_search` and exactly the 5 names in pin order |
| E16 | CSS · Section is byte-stable | state-transition | L1 | automated | same catalogue and settings | two consecutive user turns | `skills` section text byte-identical |
| E17 | CSS · Earlier writer kept | state-transition | L1 | automated | extension registered before CM sets `sections.skills = "y"` | render | rendered `skills` section is `y`; no hint |
| E18 | CSS · Later writer wins | state-transition | L1 | automated | extension registered after CM assigns `sections.skills = "x"` | render | no error thrown; section is `x` |
| E19 | CSS pinned block visible only · Team guard after CM | decision-table | L1 | automated | pinned `implement` installed; later guard removes it by (a) splice (b) new-array assignment | render | in both variants the section omits `implement` |
| E20 | CSS · Pinned skill not installed | equivalence | L1 | automated | pinned `release-cut`, absent from catalogue | render | block omits it; 0 `[context-manager]` warnings |
| E21 | CSS pinned block · description length | BVA | L1 | automated | pinned skill descriptions of 110 / 111 characters | render | 110 kept whole; 111 truncated to 110 characters |
| E22 | CSS forced prompt · Forced prompt with kernel refused | state-transition | L1 | automated | kernel `refused`, feature on, earlier extension forces the prompt | two user turns | exactly 1 `[context-manager]` forced-prompt line in the session |
| E23 | CSS · Forced prompt in skills-only mode | state-transition | L1 | automated | skills-only, earlier extension returns `systemPrompt: "F"` | user turn with a hint-matching prompt | request system text is `F`; no hint; 1 forced-prompt line |
| E24 | CSS forced prompt; D10 latch | state-transition | L1 | automated | kernel `active` logs its verbatim forced line, feature on | two user turns | exactly 1 `[context-manager]` forced line in total (the kernel's verbatim text) |
| E25 | CSS catalogue · Policy-hidden skill unsearchable | equivalence | L1 | automated | team policy grants only `ship-it` | `skill_search({query:"release"})` | only `ship-it` may be returned; reported catalogue size 1 |
| E26 | CSS catalogue; D2 binding | state-transition | L1 | automated | later handler reassigns `options.skills` without `release-cut` | `skill_search({query:"release cut"})` | `release-cut` absent; catalogue size equals the reassigned array length |
| E27 | CSS ranked · Relevant skill ranks first | equivalence | L1 | automated | 20-skill fixture incl. `release-cut` ("cut and tag a release") | `rank("bump version tag publish npm")` | `release-cut` in the returned hits |
| E28 | CSS ranked · Limit is clamped | BVA | L1 | automated | 40-skill catalogue all matching | `limit` omitted / 0 / 1 / 15 / 16 / 100 | 5 / 1 / 1 / 15 / 15 / 15 hits |
| E29 | CSS ranked · Non-Latin query | equivalence | L1 | automated | description `Развертывание приложения` | query `развертывание` | that skill returned |
| E30 | CSS ranked · Empty descriptions | equivalence | L1 | automated | all descriptions empty; one body contains `deploy` | query `deploy` | that skill returned |
| E31 | CSS no match | equivalence | L1 | automated | catalogue 40 | queries `zzqx`, ``, `   `, `$(rm -rf)`, 10 000-char string | each returns 1 line naming the query (or empty) and `40`; no throw |
| E32 | CSS loads only catalogue · Load top hit | equivalence | L1 | automated | top hit `release-cut` with a 30-line `SKILL.md` | `skill_search({query, load:true})` | hit list followed by the full file text |
| E33 | CSS load cap; D8 | BVA | L1 | automated | `SKILL.md` of 2000 / 2001 lines; 50 KB / 50 KB + 1 byte | `load:true` | 2000 lines and 50 KB unchanged; 2001 lines / 50 KB+1 truncated with one truncation line |
| E34 | CSS hint · Guard registered after CM (documented leak) | state-transition | L1 | automated | later guard removes `release-cut`; prompt matches it | user turn, then `skill_search({query:"release cut", load:true})` | hint may name `release-cut`; tool returns no `release-cut`; nothing loaded from its path |
| E35 | CSS active tool set · Off for one project | decision-table | L1 | automated | global enables, process loaded it, session project file `skills.enabled:false` | session start | `skill_search` not in active tools |
| E36 | CSS · Allowlist respected | decision-table | L1 | automated | session started with `--tools read,grep`, feature on | session start | `skill_search` not in active tools |
| E37 | CSS · Resume keeps the tool | state-transition | L1 | automated | feature on, session persisted, then resumed | first run after resume | `skill_search` active |
| E38 | D8 restored tool in an off session | state-transition | L1 | automated | transcript holds `skill_search` active; session now resolves off; another tool pending | resume | `skill_search` removed; the pending tool untouched |
| E39 | CSS no consumer claims the name; D8 | equivalence | L1 | automated | a consumer registers a tool named `skill_search` | consumer tool registration | registration rejected (reserved via `SKILLS_TOOL_NAMES`); `KERNEL_TOOL_NAMES` unchanged |
| E40 | CSS hint · Hint for a release request | equivalence | L1 | automated | prompt `I want to cut a new release of the dashboard: bump versions, tag and publish`; `release-cut` installed, unpinned | user turn | one `context-manager` message whose hint names `release-cut` |
| E41 | CSS hint skip rules; D6 | BVA | L1 | automated | matching prompts of 5 words / 6 words | user turn | 5 → no hint; 6 → hint |
| E42 | CSS hint skip rules · Hint off / slash / Explicit skill invocation / floor | decision-table | L1 | automated | matching prompt with (a) `skills.hint:false` (b) `/review` prefix (c) pi-expanded `<skill name="release-cut">` (d) top score 5.9 | user turn | no hint in any case; (d) with score ≥ 6.0 → hint |
| E43 | CSS hint content; D3 | BVA | L1 | automated | 5 unpinned skills above the floor, long names; 1 pinned above floor | user turn | ≤ 3 names, ≤ 300 characters, no file path, pinned name absent |
| E44 | CSS · Onboarding run; CMR · Hint dropped beside a displayed nudge | state-transition | L1 | automated | first-contact nudge pending, matching prompt | first user turn | one displayed message with the whole nudge and no hint |
| E45 | CMR · Hint beside full cues | decision-table | L1 | automated | kernel active, two 300-char lessons cues + hint | user turn | exactly 1 `context-manager` message holding both cues and the hint |
| E46 | CMR · Hint while refused | decision-table | L1 | automated | kernel `refused`, hint on, score ≥ floor | user turn | exactly 1 `context-manager` message, holding only the hint |
| E47 | CMR one message on user runs (Retry) | state-transition | L1 | automated | feature on, matching previous prompt | Retry dispatch (`customType: "pi-dashboard:retry"`) | no `context-manager` message on that run |
| E48 | CSS state reported · Log line on first turn | state-transition | L1 | automated | first run is `custom`; 190 visible after all handlers; pins `a`,`b` (`b` absent) | run, then a 2nd run | exactly 1 log line: `active`, `190`, pinned `a`, missing `b`, source layer per key |
| E49 | CMR inspectable · Status with only skills enabled | decision-table | L1 | automated | skills-only after one turn, 190 skills | `/context status` | kernel `disabled`; skills `active`, `190`, pinned names |
| E50 | CMR · Status while refused; D10 | state-transition | L1 | automated | (a) refused session (b) skills-only before any run | `/context status` | (a) `refused` lines plus the skills block (b) `catalogue: not yet bound` |
| E51 | SSS write only skills · Kernel flag preserved | equivalence | L1 | automated | file `{"enabled": false, "git": {"searchWaitMs": 40}}` | `PUT {enabled:true}` | file `enabled:false`, same `git`, `skills.enabled:true` |
| E52 | SSS · File created | equivalence | L1 | automated | no file | `PUT {enabled:true}` | file is exactly `{"skills":{"enabled":true}}` |
| E53 | SSS corrupt · Invalid JSON on disk | equivalence | L1 | automated | file bytes `{"enabled": tru` | `PUT {enabled:true}`; `GET` | PUT 409 naming the file, bytes identical; GET 200 defaults with `corrupt: true` |
| E54 | SSS fixed path · Path is fixed | equivalence | L1 | automated | body `{enabled:true, path:"/tmp/x"}`; body with `cwd` | `PUT` | 400; no file written anywhere |
| E55 | SSS validates · Invalid pinned entry; pi name rule | BVA | L1 | automated | pinned entries: 64-char name, 65-char, `../etc/passwd`, `a--b`, `-a`, `a-`, `A`, duplicate pair; 50 vs 51 entries; `enabled:"yes"` | `PUT` | 64 and 50 accepted; each other case 400 with an error keyed to its field; file unchanged on 400 |
| E56 | SSS · Reset to default | equivalence | L1 | automated | file `skills.pinned:["a"]` | `PUT {enabled:true}` (no `pinned`) | file `skills` has no `pinned` key |
| E57 | SSS route guards · Remote write without authorisation | equivalence | L1 | automated | non-loopback client, no auth | `PUT` | 403; file unchanged |
| E58 | SSS picker · Server cwd project skills not offered; D9 | equivalence | L1 | automated | scan: global `web-scraper`, cwd-local `release-cut`, package scope `user` `browser`, invalid installed `Bad_Name` | `GET` | offered: `web-scraper`, `browser`, `Bad_Name` (flagged invalid with reason); not `release-cut` |
| E59 | SSS effective values · Env set on the server | equivalence | L1 | automated | server env `PI_CONTEXT_MANAGER_SKILLS=0` | `GET` | response reports the env override and its value |
| E60 | Migration · context-budget fallback | equivalence | L1 | automated | system prompt with a `<skills>` pinned section and no `<available_skills>` | `analyze()` | skills category bytes equal the `<skills>` section length (non-zero) |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | CSS · Budget on a large catalogue | tail-latency | L1 | automated | 200 queries vs a synthetic 500-skill catalogue, snippets pre-cached | p95 ranking time ≤ 25 ms | one run of 200 queries (budget lane `RUN_BUDGET_TESTS=1`) |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | SSS reachable · Section visible | equivalence | L3 | automated | plugin installed | open Settings ▸ Library (Skills tab) | a section titled `Skill search` is visible after the Skill Atlas section |
| F2 | SSS effective values · Unset pinned list | equivalence | L3 | automated | global file without `skills` | open the section | switch Off with Default pill; 9 built-in pin chips with a Default pill |
| F3 | SSS write · save flow | state-transition | L3 | automated | file `{"enabled": false}` | toggle Search-only skills, click host Save | Save bar gone; file has `enabled:false` and `skills.enabled:true`; pill reads Changed after reload |
| F4 | SSS picker · Project skill typed by name | state-transition | L3 | automated | scan lacks `release-cut` | type `release-cut`, Enter, Save | chip `release-cut` shown; file `skills.pinned` ends with `release-cut` |
| F5 | SSS validates (client); NN/g inline validation | state-transition | L3 | automated | picker input | type `Release_Notes` (no error yet), press Enter | error text names the fix after Enter, not while typing; no chip added |
| F6 | SSS scope · Extension not installed / Installation state unknown | decision-table | L3 | automated | GET stub `contextManagerInstalled` false / null | open section | false → not-installed notice; null → no such notice |
| F7 | SSS scope · Env set on the server; corrupt state | decision-table | L3 | automated | GET stub env override set; GET stub `corrupt:true` | open section | env notice naming `PI_CONTEXT_MANAGER_SKILLS`; corrupt → error notice and all controls disabled |
| F8 | SSS shared components · Keyboard-only edit | state-transition | L3 | automated | section loaded | Tab through; Space on switch; Enter on chip remove; type + Enter in input; Save | each control receives focus and changes state; file reflects the edit |
| F9 | ui-plan phone | equivalence | L3 | automated | viewport 375 × 760 | open Settings ▸ Library | no horizontal overflow in the section (`scrollWidth ≤ clientWidth`); switch below its label |
| F10 | ui-plan theme parity | visual/subjective | — | manual-only | Skill search section, dark theme | human compares against the accepted mock | [judgment: colours and contrast read correctly in dark — no automatable observable beyond the token guard] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | CSS loads only catalogue · Unreadable file | fault-injection (abort) | L1 | automated | top hit's `SKILL.md` deleted after session start | `skill_search({load:true})` | hit list + exactly 1 failure line; no throw |
| X2 | D9 optional host functions | fault-injection (abort) | L1 | automated | `isPiExtensionInstalled` absent / rejects; `getPiResources` rejects | `GET` | 200; `contextManagerInstalled: null`; empty list with `scanFailed: true` |
| X3 | SSS write atomic; Risks: write races | fault-injection (race) | L1 | automated | two `PUT`s issued concurrently with different `pinned` | both resolve | file is valid JSON equal to one of the two bodies' `skills`; no `*.tmp` file left in the directory |
| X4 | CMR invalid JSON layer treated as absent | fault-injection (abort) | L1 | automated | project file bytes `{bad`, global `skills.enabled:true` | `resolveSkills(cwd)` | `enabled` true; no throw |
| X5 | CSS forced/skills body faults; D2 | fault-injection (abort) | L1 | automated | catalogue entry with `filePath` of a missing file and an undefined description | render + hint + search in one turn | turn completes; section rendered; no exception escapes the handler |

### Manual verification (from the plan's end-to-end checks)

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | Proposal · request size | measurement | — | manual-only | real pi session in this repo, `PI_CONTEXT_MANAGER_SKILLS=1` vs off | capture the provider request | system part ≥ 80K characters smaller; no `<available_skills>` [needs a live model session] |
| M2 | Proposal · recall | measurement | — | manual-only | spike replay `N=300 big.mts llm` against the shipped ranker | run | recall@3 ≥ 42.0% [costs model calls; label noise] |
| M3 | D6 hint floor calibration | measurement | — | manual-only | replay set prompts | measure false-hint rate across floors | chosen floor recorded in design D6 [judgment on acceptable false-hint rate] |

---

## Coverage summary

- Requirements covered: 33/33 (CSS 15, SSS 10, CMR 5 modified, plus design D2/D3/D5/D6/D8/D9/D10 and the context-budget migration).
- Scenarios by class: edge 60 · perf 1 · frontend 10 · error 5 · manual 3
- Scenarios by level: L1 66 · L2 0 · L3 9 · manual 4
- Scenarios by disposition: automated 75 · manual-only 4

## New infra needed

- none (L1 budget lane `RUN_BUDGET_TESTS=1` and the L3 docker harness exist).
