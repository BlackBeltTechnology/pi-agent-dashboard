# research/skill-search-retrieval.md — index

Research dossier. On-demand skill retrieval for pi: replace full `<available_skills>` index with `skill_search`. Extension: `~/.pi/agent/extensions/skill-search/` (index.ts, rank.ts). Result: −40% request (−88K chars/turn), −3 @1 / −8 @3 skill recall on short prompts. Embeddings rejected. Dossier: `research/skill-search-retrieval.md`. Scripts/results: `spike/skill-search-retrieval/`.

## Detail

- Question: replace `<available_skills>` system-prompt index with search-and-load without losing skill usage.
- Hook: `before_agent_start` → `systemPromptOptions.skills`; returns `{systemPrompt, message}`.
- Method parts:
  - Index removal: regex strips `The following skills provide… </available_skills>`.
  - Catalogue: `systemPromptOptions.skills` only (no own dir scan).
  - Pinned block: 13 most-used non-slash skills, desc cut 110 chars, "N skills installed; call `skill_search`".
  - `skill_search(query, limit?, load?)`: BM25-style; name+desc weight 1, body first 700 chars weight 0.3, +1.5 name-token hit; stop-words.
  - Auto-hint: prompt ≥6 words, first 300 chars, ≤3 hits score ≥6, hidden `skill-hint` message (keeps cached prefix).
- Rollback: `rm -r ~/.pi/agent/extensions/skill-search`.
- Datasets: D1 (`mine.py`, 393 eval), D2 (`mine2.py`, prev-turn context), D3 (`mine3.py`, 726 eval, per-project catalogue), Catalogue (455 skills, `data/catalogue.json`).
- Private: `data/` and `llm-raw/` gitignored (real prompts). Do not publish.
- Results:
  - Payload: 220,487 → 132,503 chars (−40%); `results/payload-before-after.jsonl`.
  - Keyword v1 @3: all 30.8, ≥8w 42.1, ≥15w 47.4.
  - Pinned + search@3 ≥8w: 78.7% (in-sample).
  - Embeddings best 43.2 @3 vs 42.1 keywords: rejected.
  - Context-aware short-prompt rule: All @3 35.1 (vs 30.8).
  - D3 keyword: @1 17.6, @3 34.4, pinned∪@3 64.3.
  - LLM sim n=300 (Haiku): current @1 40.0 / @3 49.7; implemented @1 36.7 / @3 42.0; searched 34.3%.
- Open: context-aware hint impl (verify `ctx.sessionManager`); out-of-sample pins; real-model A/B; negation; tool-decl size (~107K chars).
- Reproduce: run from `spike/skill-search-retrieval/`. Scripts hardcode `/tmp/skill-eval*.json`, `/tmp/ev/*`; copy `data/*` back or edit constants. `pi -p` needs `stdio[0]="ignore"`.
