# DOX — packages/context-manager/src/skills

Skill-search runtime (search-only skill catalogue). See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `rank.ts` | Pure BM25 ranker. `tokenize` (Unicode `\p{L}\p{N}` ≥ 2, stop words dropped), `rank(query, skills, limit)` (name+description weight 1, first 700 body chars 0.3, +1.5 per name-token hit, k1 1.2 b 0.75), `bodySnippet(path, cache)` (front matter stripped, read once per injected per-session cache). Ported from `spike/skill-search-retrieval/extension-snapshot/rank.ts`. |
