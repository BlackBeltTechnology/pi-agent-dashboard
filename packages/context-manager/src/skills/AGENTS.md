# DOX — packages/context-manager/src/skills

Skill-search runtime (search-only skill catalogue). See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `rank.ts` | Pure BM25 ranker. `tokenize` (Unicode `\p{L}\p{N}` ≥ 2, stop words dropped), `rank(query, skills, limit)` (name+description weight 1, first 700 body chars 0.3, +1.5 per name-token hit, k1 1.2 b 0.75), `bodySnippet(path, cache)` (front matter stripped, read once per injected per-session cache). Ported from `spike/skill-search-retrieval/extension-snapshot/rank.ts`. |
| `bodies.ts` | Skills hook bodies shared by both hosts. `SKILLS_HOOKS` (`session_start`,`before_agent_start`,`turn_start`,`session_shutdown`), `SkillsBody(event, ctx, kernelState)`, `createSkillsBodies(pi, loadCwd)`. Type-only import of kernel state: never loads the kernel graph. Bodies are filled by groups 4-7. |
| `host.ts` | Skills-only host. Loaded only when the kernel flag is off and `skills.enabled` is on. `registerSkillsHost(pi, loadCwd)`: one `pi.on` per skills hook (kernel state `disabled`) + `/context` serving `status.ts` only. |
| `status.ts` | `/context status` skills block (`skillsStatusLines(cwd)`); placeholder one-liner until group 7. |

