# DOX — packages/context-manager/src/skills

Skill-search runtime (search-only skill catalogue). See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `rank.ts` | Pure BM25 ranker. `tokenize` (Unicode `\p{L}\p{N}` ≥ 2, stop words dropped), `rank(query, skills, limit)` (name+description weight 1, first 700 body chars 0.3, +1.5 per name-token hit, k1 1.2 b 0.75), `bodySnippet(path, cache)` (front matter stripped, read once per injected per-session cache). Ported from `spike/skill-search-retrieval/extension-snapshot/rank.ts`. |
| `bodies.ts` | Skills hook bodies shared by both hosts. `SKILLS_HOOKS` (`session_start`,`before_agent_start`,`turn_start`,`session_shutdown`), `SkillsBody(event, ctx, kernelState)`, `createSkillsBodies(pi, loadCwd)`. Type-only import of kernel state: never loads the kernel graph. Bodies are filled by groups 4-7. |
| `host.ts` | Skills-only host. Loaded only when the kernel flag is off and `skills.enabled` is on. `registerSkillsHost(pi, loadCwd)`: one `pi.on` per skills hook (kernel state `disabled`) + `/context` serving `status.ts` only. |
| `status.ts` | `/context status` skills block (`skillsStatusLines(cwd)`); placeholder one-liner until group 7. |
| `section.ts` | Pinned block + render-time accessor on `systemPromptOptions.sections.skills` (D2). `installSection(opts, pinned)`: enumerable+configurable accessor installed only when the section is unset; getter renders from the LIVE `opts.skills`, setter replaces it (later writer wins). Step-aside rule (D5) runs on every read before the sha1 memo: fewer than `SKILLS_MIN_CATALOGUE` (30) visible skills (`disableModelInvocation` excluded) or pi would render no skills section (`piRendersSkills`: no declared reader and neither `read` nor `bash` selected) → getter returns `""`, pi's own section stays. `renderBlock`: size, `skill_search` pointer, installed pins in pin order, description cut at `PINNED_DESC_MAX` (110). |
| `session.ts` | Per-session `WeakMap` keyed by `sessionManager`: settings fixed at `session_start` (`startSession`), `options` = `systemPromptOptions` object of the latest run (D2 binding, not the array). `sessionOf` starts lazily on resume; `releaseSession` on shutdown. |
| `latch.ts` | Shared per-session forced-prompt latch (D10). `logForcedOnce(sm, line)` logs one `[context-manager]` line per session; the kernel's injection uses it first, the skills body logs its own line only when unset. |

