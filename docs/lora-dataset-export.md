# LoRA dataset export (on-demand)

Exports SFT dataset from pi session JSONL. Output feeds external LoRA trainer. No training, no GPU, no server.

- Skill: `.pi/skills/build-lora-dataset/SKILL.md`
- Research: `docs/research/lora-dataset-from-pi-logs.md` Parts 1–6 (pipeline), 4.6 (success detector), 9 (why on-demand)
- Code: `packages/session-distiller/src/lora/`
- CLI: `packages/session-distiller/bin/build-lora-dataset.mjs`

## Invocation

- On-demand only. Operator or agent request → run.
- Not wired to hook, watcher, cron, goal loop, lifecycle trigger. Auto KB index = separate path.
- Skill asks scope / quality / mixture choices before run (`ask_user` batch).

## Pipeline: stage → module

Reuses `packages/session-distiller` (`readSession`, `buildTrajectory`, `segment`, `episodeVerifiedGood`). No JSONL re-parse.

| # | Stage | Module | Entry | Drop reason (`stats.dropped`) |
|---|---|---|---|---|
| 0 | Read + trajectory | `../jsonl-reader.ts`, `../trajectory.ts` | `readSession`, `buildTrajectory` | — |
| 0 | Scope filter | `export.ts` | `inScope` | `session:out-of-scope` |
| 1 | Segment | `../segment.ts`, `examples.ts` | `segment`, `buildExamples` | `example:target-too-long`, `example:empty-target`, `example:corrected-target` |
| 2 | Quality filter | `quality.ts` | `assessEpisode` | `episode:correction-tail`, `episode:no-prompt`, `episode:unverified-terminal`, `episode:low-score` |
| 3 | Scrub | `scrub.ts`, `export.ts` (`admit`) | `scrubMessages`, `residualSecrets`, `scrubMeta` | `scrub:residual-secret`, `scrub:over-budget` |
| 4 | Reserved-token check | `template.ts` | `findReservedToken` | `format:reserved-token` |
| 5 | Dedup | `dedup.ts` | `Deduper.accept` | counted in `stats.dedup` (not `dropped`) |
| 6 | Mixture caps | `export.ts` (`admit`) | per-type / per-tool counters | `mixture:task-type`, `mixture:tool` |
| 7 | Format | `template.ts` | `chatml.render`, `assertLossMask` | — |
| 8 | Split | `split.ts` | `splitBySession` | — |
| 9 | Golden subset | `export.ts` | `pickGolden` | — |
| — | Stats | `stats.ts` | `StatsAccumulator` | — |
| — | Types | `types.ts` | `LoraExample`, `LoraMessage`, `ExampleMeta` | — |
| — | Chat template | `template.ts` | `TEMPLATES`, `chatml` | — |
| — | CLI | `main.ts`, `bin/build-lora-dataset.mjs` | `main` | — |

Per-session flow (`processSession` → `processEpisode` → `admit`):

1. `readSession` → `buildTrajectory` → `inScope`.
2. `segment` → episodes. Each episode → `assessEpisode`.
3. `buildExamples`: one candidate per assistant turn (target).
4. `admit`: scrub → residual scan → budget recheck → reserved-token → dedup → mixture caps.
5. Keep → append `.spool.jsonl` (signatures only in memory).
6. `splitBySession` → `writeSplits` streams spool → `train|val|test.jsonl`.
7. `pickGolden` → `golden.jsonl`. `stats.json` written last.

Step 1 details (`examples.ts`):

- Target = one assistant turn. Context = `[system, first user prompt, ...recent turns]`.
- `fit()` keeps system + first user prompt + newest turns within `--context-tokens`. Drops middle. Skips orphan `tool` leading message.
- Target never truncated. Target that does not fit → dropped (`target-too-long`).
- Assistant `thinking` capped 2000 chars, context turns only. Target `thinking` kept whole.
- Tool results capped 4000 chars (`…[truncated]` marker). Target `content` / `tool_calls` never capped.
- Default system prompt when `--system-prompt-file` absent: `You are a coding agent. Use the available tools to complete the user's task.`

Step 2 details (`quality.ts`):

- `trimCorrectionTail`: drops final assistant action + tool results when last user turn matches correction lexicon.
- Keep requires: first turn `user`; `episodeVerifiedGood(turns)`; `score >= --min-score`.
- Label: `recovery` (error → same tool → success) > `user-confirmed` (last turn user) > `clean`.
- `hasRecovery`: tool name = `toolName`, else call name via `toolCallId`. Unknown name never counts as recovery.
- `score` = `min(toolCalls, 10)` + `3` if recovery + `min(floor(thinkingChars / 1000), 3)`.
- `taskType` = most-called tool in episode, else `chat`.
- `badTargets`: assistant turn immediately corrected by user → never a target (`corrected-target`).

Step 3 details (`scrub.ts`):

- Patterns: `TOKEN_SECRET_PATTERNS` + `VALUE_SECRET_PATTERNS` from `@blackbelt-technology/pi-dashboard-shared/secret-patterns.js`.
- `scrubText` applied to every string leaf AND object key (incl. `tool_calls[].arguments` keys).
- Key collision after scrub → `#n` suffix. No arg lost.
- Metadata strings scrubbed too: `project`, `meta.model`, `meta.taskType`, `meta.tools`.
- `secretScan` runs after scrub. Match not containing `[REDACTED:` → residual → drop example (`scrub:residual-secret`).
- Budget rechecked after scrub. Over budget → drop (`scrub:over-budget`).

Step 5 details (`dedup.ts`):

- Stage a: exact hash of normalized text (lowercase, collapse whitespace).
- Stage b: MinHash/LSH over 3-word shingles. Defaults: 64 perms, 16 bands, Jaccard threshold 0.85. Always on (no CLI flag disables).
- Shingles: text > 8000 chars → first 4000 + last 4000 chars. Shared prefix cannot hide differing suffix.
- Stage c: optional embedding cosine. Only with `--embed-module`. Threshold 0.97. Brute force, O(n²).
- Dedup text = last user msg (2000 chars) + message before target (2000 chars) + `---` + target content + target `tool_calls` JSON.

## CLI

Launcher `bin/build-lora-dataset.mjs` → `process.execPath` + `tsx/cli` on `packages/session-distiller/src/lora/main.ts`. No `npx`, no shell. `tsx` is a dependency.

| Flag | Req | Default | Meaning |
|---|---|---|---|
| `--out <dir>` | yes | — | output dir (created) |
| `--context-tokens <n>` | yes | — | token budget per example (chars/4) |
| `--min-score <n>` | yes | — | complexity floor; `0` keeps all verified-good |
| `--sessions-root <dir>` | no | `~/.pi/agent/sessions` | scanned 1 level deep for `*.jsonl` |
| `--project <substr>` | no | all | repeatable; substring of session `cwd` |
| `--model <substr>` | no | all | repeatable; substring of model id |
| `--since <iso>` / `--until <iso>` | no | — | bounds on session start |
| `--cap-task-type <n>` | no | uncapped | max examples per `taskType` |
| `--cap-tool <n>` | no | uncapped | max examples per tool called by target; each distinct tool counted once per example |
| `--template <name>` | no | `chatml` | only `chatml` built in (`TEMPLATES`) |
| `--system-prompt-file <path>` | no | default prompt | system message text |
| `--val <f>` / `--test <f>` | no | `0.05` each | held-out session fractions in `[0,1]`; `0` holds nothing out; outside `[0,1]` → `RangeError` |
| `--seed <s>` | no | `lora` | split hash seed |
| `--golden <n>` | no | `20` | hand-check subset size |
| `--embed-module <file>` | no | off | default export `embed(text) => Promise<number[]>` |

Exit codes: `0` ok. `2` missing required flag or unknown template (no silent defaults for `--out`, `--context-tokens`, `--min-score`). `1` thrown error.

On success prints JSON: `outDir`, `files`, `examples`, `dedup`.

## Output files

`<out>/`:

| File | Content |
|---|---|
| `train.jsonl` | train records |
| `val.jsonl` | val records |
| `test.jsonl` | test records |
| `golden.jsonl` | ≤2 per (project, taskType) test stratum, round-robin, size `--golden`; from test split only; empty when `--test 0` or <3 sessions |
| `stats.json` | report (see below) |

`.spool.jsonl` = temp, deleted after split write.

## Record schema

One JSON object per line. Base `LoraExample` + rendered fields (`...run.template.render`).

```jsonc
{
  "id": "16-hex",                      // sha256(sessionId:episode:turn) prefix
  "sessionId": "…",
  "project": "/cwd",
  "messages": [                        // chat input, native structured tool calls
    { "role": "system", "content": "…" },
    { "role": "user", "content": "…" },
    { "role": "assistant", "content": "…", "thinking": "…", "tool_calls": [{ "id": "…", "name": "bash", "arguments": {} }] },
    { "role": "tool", "content": "…", "tool_call_id": "…", "name": "bash" },
    { "role": "assistant", "content": "…" }  // TARGET = last message
  ],
  "loss_mask": [false, false, false, false, true],  // one bool/message; true only on target
  "text": "<|im_start|>system\n…",     // messages rendered with template
  "loss_spans": [[1234, 1301]],        // [start,end) UTF-16 code-unit offsets (`text.length`/`slice` units, not code points) in text carrying loss
  "meta": {
    "episode": 0, "turn": 4, "taskType": "bash", "tools": ["bash"],
    "label": "recovery|user-confirmed|clean", "score": 7, "tokens": 812, "model": "…"
  }
}
```

ChatML rendering (`chatml.render`):

- Each message: `<|im_start|>{role}\n` + body + `<|im_end|>\n`.
- Assistant body: `<think>\n…\n</think>\n` (if thinking) + content + `\n<tool_call>{json}</tool_call>` per call.
- Tool body: `<tool_response id="…" name="…">\n…\n</tool_response>`.
- `loss_spans` cover body + end token of unmasked messages only.

`stats.json` keys: `template`, `contextTokens`, `examples{train,val,test}`, `sessions{train,val,test}`, `taskTypes`, `tools`, `scanned{sessions,episodes}`, `lengthHistogram` (buckets `<=512` … `>32768` tokens), `successLabels`, `dedup{kept,exact,near,embedding,ratio}`, `dropped`.

## Invariants

- Never auto-triggered. No hook/cron/lifecycle wiring. Enforced by skill policy + CLI header.
- Target never truncated; `thinking` kept whole (thinking cap = context turns only). Over-budget target → dropped (`target-too-long`), never truncated.
- Split by session. `splitBySession`: each `sessionId` in exactly one of train/val/test.
- Held-out: strata = (project, dominant taskType), round-robin. `n < 3` sessions or fraction `0` → no held-out. Fraction outside `[0,1]` → `RangeError`.
- Scrub gate mandatory. Residual secret after scrub → example dropped (`scrub:residual-secret`). Runs before dedup and write.
- Reserved tokens in any string (content, thinking, tool names/ids/args) → dropped (`format:reserved-token`).
- `assertLossMask` runs per record before write. Fails loudly (`LossMaskError`) when: length mismatch; non-assistant unmasked; final message not unmasked assistant target.
- Deterministic: same inputs + options → same files (hash-based ids, sorted stats keys, seeded split).

## Known limits

- Scrub = secrets only. Not PII (names, emails, paths). Review `golden.jsonl` + `stats.json` before sharing.
- Scrub seam: `src/lora/scrub.ts` is local. Shared `scrub.ts` from `context-manager-lessons-and-cues` not shipped. Swap point: `ExportOptions.scrub` / `ExportOptions.scan`.
- Token estimate = `ceil(chars / 4)` (`estimateTokens`). Model-agnostic, not tokenizer-exact.
- Embedding dedup O(n²): brute-force `vectors.some` cosine. Off by default.
- Dedup state in memory: exact-hash set, MinHash signatures, embedding vectors. Example bodies not retained.
- Single chat template (`chatml`). Other models need entry in `TEMPLATES` (`template.ts`).
- Mixture caps first-come in chronological session order.
- User confirmation turn (e.g. "thanks") starts new episode (`segment.ts`). Tool-less answer confirmed only that way → not exported as `user-confirmed`.

See change: add-lora-dataset-export-skill
