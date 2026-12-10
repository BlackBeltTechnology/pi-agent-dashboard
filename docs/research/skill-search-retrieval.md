# Research dossier: on-demand skill retrieval for pi

Question: can the full `<available_skills>` index that pi puts in every system prompt be replaced by
search-and-load without losing skill usage?
Subject: the `skill-search` extension (`~/.pi/agent/extensions/skill-search/` — `index.ts`, `rank.ts`; snapshot in `spike/skill-search-retrieval/extension-snapshot/`).
Date: 2026-07 (pi-coding-agent in pi-agent-dashboard `node_modules`). Router model for the LLM tests: `anthropic/claude-haiku-5-5`.
Artifacts: scripts in `spike/skill-search-retrieval/scripts/`, outputs in `spike/skill-search-retrieval/results/`. Private inputs in gitignored `data/` and `llm-raw/`. Paths in §4 are relative to `spike/skill-search-retrieval/`.

## 1. Background: how pi selects skills today

- `dist/core/skills.js` `formatSkillsForPrompt()` renders every skill without `disableModelInvocation`
  as `<skill><name/><description/><location/></skill>` inside `<available_skills>`. `system-prompt.js` puts this into `promptSections.skills`.
- The main model reads all descriptions on every turn and decides on its own to `read` a `SKILL.md`.
- Built-in levers: frontmatter `disable-model-invocation: true` (hides one skill; `/skill:name` still works),
  the `skills` resource paths in settings (with `!glob`, `+path`, `-path`), and `--no-skills`. There is no built-in search-only mode.
- Extension hook used: `before_agent_start` gives `systemPrompt` and `systemPromptOptions.skills`, and returns `{systemPrompt, message}`.

## 2. Implemented method (`skill-search` extension)

| Part | Behaviour |
|---|---|
| Index removal | Regex strips `The following skills provide… </available_skills>` from the system prompt |
| Catalogue | Taken from `systemPromptOptions.skills`, i.e. exactly what pi loaded (global + project + package + memory skills; no own directory scan) |
| Pinned block | 13 most-used skills that were not triggered by a slash command (mined from history), description cut to 110 characters, plus the line "N skills installed; call `skill_search`" |
| `skill_search(query, limit?, load?)` | BM25-style ranking over name + description (weight 1), first 700 characters of the body (weight 0.3), +1.5 for a name-token hit, stop-word list; `load=true` returns the top SKILL.md |
| Auto-hint | Prompts of 6+ words, first 300 characters ranked, up to 3 hits with score ≥ 6, sent as a hidden `skill-hint` message (keeps the cached system-prompt prefix stable) |

Rollback: `rm -r ~/.pi/agent/extensions/skill-search`.

## 3. Datasets

Mining scripts in `spike/skill-search-retrieval/scripts/`.

| Dataset | Source | Size | Script |
|---|---|---|---|
| D1 | pi sessions < 40 MB; `read` of `*/SKILL.md` paired with the preceding user prompt | 1,165 deduplicated; 393 eval (skill installed in dashboard repo, not a slash prompt) | `mine.py` |
| D2 | D1 plus the previous 2 user prompts and the last 600 characters of the assistant reply | 1,165 / 393 | `mine2.py` |
| D3 | All 4.1 GB of pi sessions (+ `~/.claude/projects`); `read`/`bash`/`skill_read`/`kb_get` of SKILL.md; `edit`/`write` excluded | 1,548 usage loads; 726 eval with a **per-project catalogue** (median 190 skills, 109 distinct target skills, 20 projects) | `mine3.py` |
| Catalogue | Every SKILL.md under `~/.pi/agent`, `~/.claude`, `~/Project` (excluding node_modules, .worktrees, archive), first name wins | 455 skills | inline in session (`data/catalogue.json`) |

Label = the skill the **current pi method** actually loaded in that past turn. Noisy: many prompts are "yes", "1" or "go on with tasks".
Data files in `data/` contain real prompts. They are private, gitignored, and must not be published.

## 4. Experiments and results

### 4.1 Context size (`results/payload-before-after.jsonl`, `scripts/payload-log.ts`)
Measured from `before_provider_request` in the dashboard repo with `pi -p "say hi"`:

| | Total request | System | Tools |
|---|---|---|---|
| Without extension | 220,487 characters | 112,624 | 107,297 |
| With extension | 132,503 characters | 24,051 | 107,886 |
| Change | **−87,984 (−40%)** | −88,573 | +589 |

The offline estimate (`measure.mjs`) was 89,493 → ~1,150 characters for the skills block alone (147 skills): about 22K tokens saved per turn.
Note: the tool declarations (~107K characters) are now the largest prompt cost and are a separate target.

### 4.2 Keyword ranking v1 (D1, `eval.mts`, `results/lexical-v1-*.txt`)

| Set | recall@1 | @3 | @5 |
|---|---|---|---|
| All 393 | 17.6 | 30.8 | 35.4 |
| ≥8 words (183) | 25.1 | 42.1 | 47.0 |
| ≥15 words (97) | 27.8 | 47.4 | 53.6 |

Query truncation (150/300/600 characters) changes the result by less than 1 point; 300 was chosen.
Pinned set + search@3 on ≥8 words: **78.7%**. This number is in-sample (the pins were chosen from the same data).

### 4.3 Embeddings via transformers.js (`embed-eval.mts`, `results/embeddings.txt`)
Best hybrid (bge-small or gte-small + RRF) reached 43.2% @3 against 42.1% for keywords alone, which is within noise.
Costs: 473 MB of node_modules, a 25–120 MB model, 3–13 s cold start. multilingual-e5 was the worst.
**Rejected**: the limit is the information in the prompt, not the ranker.

### 4.4 Context-aware query (D2, `ctx.mts`, `results/context-aware.txt`)
Leak-free variant (target skill name stripped from the context):

| Variant | All @3 | Short <8 words @3 | Long ≥8 words @3 |
|---|---|---|---|
| Prompt only | 30.8 | 21.0 | 42.1 |
| + previous assistant ×0.5 | 32.8 | 29.0 | 37.2 |
| + previous user and assistant ×0.5 | 33.6 | 30.5 | 37.2 |
| **Context only for short prompts** (user 1.0, assistant 0.5) | **35.1** | 29.0 | 42.1 |

Context helps short prompts (+8–10 points) and hurts long ones (−3–5), so the rule is to use it only for short prompts. Not yet implemented in `index.ts`.

### 4.5 Large-history comparison: current vs implemented (D3, `big.mts`)
Keyword ranking on all 726 (`results/lexical-big.txt`; context-aware for short prompts):
@1 17.6, @3 34.4, pinned∪@3 64.3.

LLM simulation on a seeded random 300 (`results/llm-300.log`, raw prompts and answers in `llm-raw/`).
Batches of 25 requests per call; both arms get the same tail of the previous assistant reply and the prompt.
- **Current** arm: full per-project `<available_skills>` index; the router returns the top 3.
- **Implemented** arm: pinned block + auto-hint; the router picks a visible skill or writes a `skill_search` query, which is then ranked with `rank.ts` (top 3).

| Set | Current @1 | Current @3 | Implemented @1 | Implemented @3 | Searched |
|---|---|---|---|---|---|
| All 300 | 40.0 | 49.7 | 36.7 | 42.0 | 34.3% |
| Short (182) | 37.4 | 45.1 | 31.3 | 36.8 | 35.7% |
| Long (118) | 44.1 | 56.8 | 44.9 | 50.0 | 32.2% |

## 5. Conclusions

1. The implemented method costs about **−3 points @1 and −8 points @3** in skill recall in exchange for **−88K characters (~22K tokens, −40% request) per turn**.
2. The gap sits mostly on short prompts. Long prompts have equal top-1 accuracy.
3. Both methods top out around 50%. Most misses come from prompts that carry no information about the skill.
4. The labels favour the current method (they are its historical choices), and Haiku is a weaker router than the Opus/Sonnet used in sessions, so the real gap is uncertain in both directions.
5. Embeddings are not worth the dependency. The context-aware hint for short prompts and a larger pinned set are the cheap levers left.

## 6. Open items
- Implement the context-aware hint for short prompts (needs the `ctx.sessionManager` API for reading prior turns verified) and measure its false-hint rate.
- Out-of-sample pinned selection (pick on older sessions, test on newer ones).
- A single-request A/B with the real session model, not Haiku.
- Negation handling ("Not a… release workflow" still matches "release").
- Tool-declaration size (~107K characters) as the next context target.

## 7. Reproduction
Run from `spike/skill-search-retrieval/`.
Scripts hardcode the absolute paths from the original run (`/tmp/skill-eval*.json`, `/tmp/ev/catalogue.json`, `/tmp/ev/llm`).
Before running: copy `data/*` back to those paths (`/tmp/skill-eval*.json` ← `data/skill-eval*.json`, `/tmp/ev/catalogue.json` ← `data/catalogue.json`), or edit the constants in the scripts.
Run from a directory without a stray `bisect.py` (python `-I`).
```bash
cd spike/skill-search-retrieval
python3 -I scripts/mine3.py                                          # D3
node --experimental-strip-types scripts/big.mts                      # keyword ranking, large set
N=300 node --experimental-strip-types scripts/big.mts llm            # + LLM simulation (~10 min Haiku, 50 calls)
MINW=8 CAP=300 node --experimental-strip-types scripts/eval.mts       # D1 keyword ranking
node --experimental-strip-types scripts/ctx.mts                      # context-aware
node --experimental-strip-types scripts/embed-eval.mts Xenova/bge-small-en-v1.5 "Represent this sentence for searching relevant passages: " ""  # needs @huggingface/transformers installed
```
Gotcha: spawn `pi -p` with `stdio[0]="ignore"`, otherwise it waits on the inherited stdin pipe and returns empty output.
