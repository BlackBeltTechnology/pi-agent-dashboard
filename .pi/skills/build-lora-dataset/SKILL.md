---
name: build-lora-dataset
description: 'Export a LoRA/SFT training dataset from pi session logs on demand: scrubbed, quality-filtered, deduplicated, chat-templated, assistant-only loss-masked, split by session. ON-DEMAND ONLY — never auto-triggered, never wired to a lifecycle/cron. Use on "build a LoRA dataset", "export training data from my sessions", "make a fine-tuning set from pi logs", "SFT dataset from session JSONL".'
---

# Build LoRA dataset (on-demand)

Turns verified pi session trajectories into an SFT dataset for an **external** LoRA trainer.
No training, no GPU, no server. Research basis: `docs/research/lora-dataset-from-pi-logs.md` Parts 1–6 (pipeline), 4.6 (success detector), 9 (why on-demand).

**Invoke only when a human asks.** Never from a hook, watcher, cron, goal loop or another skill. The automatic KB index is a separate path.

## Step 1 — ask the operator (mandatory, before any output)

One `ask_user` batch. These are decisions, not defaults; do not start the export until all are answered.

| Choice | Maps to flag | Notes |
|---|---|---|
| Scope: projects | `--project <substr>` (repeatable) | substring of session `cwd` |
| Scope: date range | `--since` / `--until` (ISO) | session start |
| Scope: models | `--model <substr>` (repeatable) | session model id |
| Quality threshold | `--min-score <n>` | complexity = tool calls (cap 10) + recovery (3) + reasoning depth (cap 3); `0` keeps every verified-good example |
| Mixture caps | `--cap-task-type <n>`, `--cap-tool <n>` | per dominant tool of the episode / per tool called by the target; omit = uncapped |
| Target context length | `--context-tokens <n>` | estimate = chars/4; match the base model |
| Output dir | `--out <dir>` | |
| Chat template | `--template chatml` | only `chatml` built in; add models via `TEMPLATES` in `src/lora/template.ts` |

Also offer: `--system-prompt-file` (sessions carry no system prompt; a generic one is used otherwise), `--val/--test` fractions (default 0.05 each), `--seed`, `--golden <n>` (hand-check subset size, default 20), `--embed-module <file>` (default export `embed(text) => Promise<number[]>`; enables the optional embedding+cosine dedup pass, brute force O(n²), off by default).

## Step 2 — run

```sh
node packages/session-distiller/bin/build-lora-dataset.mjs \
  --out <dir> --context-tokens <n> --min-score <n> \
  [--sessions-root ~/.pi/agent/sessions] [--project …] [--since …] [--until …] [--model …] \
  [--cap-task-type <n>] [--cap-tool <n>] [--template chatml] [--golden <n>]
```

Missing `--out`, `--context-tokens` or `--min-score` exits 2: ask again, do not guess.

## Pipeline (what the CLI does)

Reuses `packages/session-distiller` (`readSession` → `buildTrajectory` → `segment` → `episodeVerifiedGood`); does NOT re-parse JSONL. Code: `packages/session-distiller/src/lora/`.

1. **Segment** — one example per assistant turn: system + the episode's preceding turns + that turn as TARGET. Tool results capped; middle context dropped to fit `--context-tokens` (system + task prompt + latest turns kept). A target that does not fit the budget is **dropped, never truncated** (the target's `thinking` is kept whole; the thinking cap applies to context turns only). Budget is rechecked after scrubbing (`scrub:over-budget`).
2. **Quality filter** — terminal-state detector: keep verified-good terminals and error→same-tool→fix recoveries; drop unresolved-error terminals and correction-terminated tails (the corrected last action is cut). An assistant action a user corrected mid-episode is never a target.
3. **Scrub (mandatory)** — shared `secret-patterns` redaction on every string incl. tool-call argument values AND keys, plus `project`/`model`/`taskType`/tool-name metadata, then a residual secret scan; a survivor **drops the example** (counted `scrub:residual-secret`). Best-effort secrets only — NOT general PII (names, emails, paths); review `golden.jsonl` before sharing the dataset.
4. **Reserved tokens** — text containing template control tokens (`<|im_start|>`, `<tool_call>` …) is dropped (`format:reserved-token`): it would forge structure and corrupt the mask.
5. **Dedup** — exact normalized hash → MinHash/LSH near-dup over prompt+target → optional embedding. Ratio in stats.
6. **Mixture caps** — first-come in chronological session order.
7. **Format** — chat template + `loss_mask`; `assertLossMask` fails loudly if anything but the assistant target is unmasked.
8. **Split by session** — never by turn; test/val drawn round-robin across (project, task-type) strata.

## Output schema (for the external trainer)

`<out>/` contains `train.jsonl`, `val.jsonl`, `test.jsonl`, `golden.jsonl` (subset of test for hand-check), `stats.json`. One JSON object per line:

```jsonc
{
  "id": "…", "sessionId": "…", "project": "/cwd",
  "messages": [                       // chat-template input, native structured tool calls
    { "role": "system", "content": "…" },
    { "role": "user", "content": "…" },
    { "role": "assistant", "content": "…", "thinking": "…(capped)", "tool_calls": [{ "id": "…", "name": "bash", "arguments": {…} }] },
    { "role": "tool", "content": "…", "tool_call_id": "…", "name": "bash" },
    { "role": "assistant", "content": "…" }               // TARGET (last message)
  ],
  "loss_mask": [false, false, false, false, true],        // one bool per message; true ONLY for the assistant target
  "text": "<|im_start|>system\n…",                        // messages rendered with the chosen template
  "loss_spans": [[1234, 1301]],                           // [start,end) UTF-16 code-unit offsets (JS `text.length` / `slice` units, NOT code points) of `text` carrying loss (target body + end token)
  "meta": { "episode": 0, "turn": 4, "taskType": "bash", "tools": ["bash"], "label": "recovery|user-confirmed|clean", "score": 7, "tokens": 812, "model": "…" }
}
```

- Train on `text` with loss restricted to `loss_spans`, or re-render `messages` with your own template using `loss_mask`.
- **Split layout:** every `sessionId` appears in exactly one of train/val/test.
- `stats.json`: example/session counts per split, task-type and tool distribution, length histogram (estimated tokens), dedup counts + ratio, success-label counts, and `dropped` reasons (`episode:*`, `example:*`, `scrub:*`, `format:*`, `mixture:*`). Deterministic: same inputs/options → same files.
- Hand the operator `stats.json` + `golden.jsonl` to eyeball before any training run. `golden.jsonl` is drawn from the test split: with `--test 0` or fewer than 3 sessions it is empty — sample `val.jsonl`/`train.jsonl` by hand instead.
- Known limit: a user confirmation ("thanks") starts a new episode (`segment`), so a tool-less answer confirmed only that way is not exported as `user-confirmed`.

## Not in scope

Training itself, hyperparameters, the automatic KB index, shared-`scrub.ts` swap (`src/lora/scrub.ts` is the seam once `context-manager-lessons-and-cues` ships it).
