# Design

## Context

See proposal.md for the motivation. `packages/memory-eval` already has these pieces, which this change reuses (paths under `packages/memory-eval/src/`):

- session file listing: `events.ts:106`
- secure work dir: `workdir.ts:92`, `workdir.ts:105`
- secret scrub: `scrub.ts`
- model resolution with role errors: `judge.ts:28`
- isolated `pi -p` arguments: `judge.ts:54`
- consent prompt: `confirm.ts:4`, used by `commands/judge.ts:175`
- seeded RNG: `util.ts:21`

The existing event parser drops the text of assistant messages, so `build` needs its own small parser. `events.ts` stays unchanged, which keeps existing case-set hashes stable.

A probe of this repository's own logs (300 of 970 non-worktree session files, 2026-12-23) found 27,902 assistant messages:

| Kind | Count |
|---|---:|
| Tool-only, no visible text | 17,872 |
| Text plus a tool call | 8,328 |
| Text only | 1,702 |

Median text length is 121 characters, p90 is 1,557. About 0.5% look Hungarian by a crude accent check. The counts are not de-duplicated.

## Goals / Non-Goals

**Goals:**
- An answer that can be trusted either way, including "plain rules are enough".
- Label definitions and thresholds that are fixed before the results are seen.

**Non-Goals:**
- A production model file or a `system-one` backend.
- Judging whether a statement is true or will matter later. The labels describe the type of a message only.

## Decisions

### Decide on keep versus low, not on five labels
The intended use is a ranking, so confusing `error` with `fact` costs nothing, while calling a decision `progress` does. Keep and low recall together also expose a model that keeps everything. The five labels stay for the confusion matrix and for a later change. A five-label macro-F1 verdict was rejected: it rests on rare, overlapping classes.

### Labels

| Label | Group | Meaning |
|---|---|---|
| `decision` | keep | A choice with lasting effect on the design, scope or approach. Not the next step ("I'll read the file"). |
| `error` | keep | A failure, its cause or its fix |
| `fact` | keep | Any other finding about the code, system or user that stays useful |
| `progress` | low | What the agent is doing or has just done |
| `filler` | low | Greetings, offers, empty phrases |

The order is the precedence.

### Extraction and sampling
- All entries in a session file count, abandoned branches included: the observer sees messages when they happen.
- Forks copy history under a new session id (`packages/server/src/session/session-file-reader.ts:204`), keeping entry ids. Sessions belong to one lineage when `parentSession` links them, even if the parent file is gone, or when they share an entry with the same id, timestamp and text. Within a lineage such an entry counts once. Folds and intervals group sessions by lineage. Real repeats such as "Done." stay in, because they are part of the real traffic.
- Item id: hash of lineage and entry id. Six strata: tool-call flag × length tercile. The remainder of 800 / 6 goes to the first strata in a fixed order.
- Equal quotas give the smaller strata enough items for an estimate; weights bring the figures back to real frequencies.

### Human labels are the ground truth (durable)
Context: judging candidates against LLM labels looked cheap, since 800 are available. But a labeller with 90% keep recall and 80% low recall, on 100 keep and 300 low items, produces 60 false `keep` labels. A perfect candidate would then score 90 / 150 = 60% and fail.

Choice: 300 items, 50 per stratum, are labelled by a human, blind, and every verdict uses only these. The LLM labels (`@review` by default, batches of 10) train the n-gram weights and nothing else. `review` is not a default role, so it must be configured or `--labeller` passed.

Rejected: LLM labels as truth with a quality gate on the labeller (the gate would need near-perfect labels), and correcting the figures for labeller error (hard to explain and to test). The cost is review time for the user.

A side effect: a small LLM that shares the labeller's mistakes, or is the same model, gains nothing from it.

### Candidates
- **Rules:** ordered regexes and the tool-call flag, in one file, committed before any real labels exist.
- **N-gram:** character 3-5-grams hashed into 2^16 buckets with log-scaled, L2-normalised counts, plus the flag; multinomial logistic regression with L2 penalty, trained by seeded SGD on stratum-weighted items. A message is `keep` when the summed probability of the keep labels reaches a cut-off. The cut-off is the highest one with 92% weighted keep recall against the human labels in the training folds. The scores used for that come from inner, lineage-grouped cross-validation (at most five folds), because fitted scores would set it too high, and a cut-off tuned on LLM labels would inherit their mistakes. The printed label is the most likely one inside the chosen group. Other constants are fixed in code and not tuned on the set. Plain TypeScript, no dependency. Character n-grams should cope with Hungarian suffixes better than a word list.
- **Small LLM:** `@fast` by default, with the labeller's definitions, on the 300 review items, one message per call, at most four calls at once.

Latency is not compared: `pi -p` start-up would dominate the small LLM's figure.

### Intervals
Percentile bootstrap, 2,000 seeded resamples of session lineages. Item weights are computed once and stay fixed. A resample without any `keep` or any `low` item is redrawn; the minimum counts are checked first, so this ends. The existing Wilson and McNemar helpers assume independent items, so they are not used here.

### Language
`hu`, `en` or `other`, from `ő`/`ű` and short Hungarian and English stop-word lists, ignoring fenced code.

### Sharing the LLM call
`call`, `judgeBatch` and `consent` (`packages/memory-eval/src/commands/judge.ts:124`, `:154`, `:175`) are written for the retrieval judge; `runPi` (`:55`) is already generic. They are extracted into a generic runner that takes the payload builder, the answer parser, the record callback, the log path and the wording of the consent and refusal messages. `resolveJudge` names `--judge` in its errors, so the flag and role wording becomes a parameter too. Tests pin the judge's current arguments and messages first. `ensureWorkDir` re-applies modes to the whole project work dir (`packages/memory-eval/src/workdir.ts:105`); that is existing behaviour and harmless here.

## Seams under test

- `memory-eval` CLI dispatch (`src/cli.ts`): catches wrong flags, exit codes, consent and overwrites. Misses real provider behaviour, since the child process is faked.
- Answer-set builder `(new)`: sampling is pure and needs direct fixtures. Catches duplicates, unstable ids and unscrubbed text. Misses log formats not in the fixtures.
- Candidate interface `(new)`, items in and labels out: one interface for all three. Catches fold leakage and nondeterminism. Misses quality on real data.
- Report aggregate `(new)`: pure figures and recommendation. Catches metric and threshold mistakes. Misses wrong labels.
- Existing judge command tests: catch regressions from the extraction.

## Risks / Trade-offs

- [Shared secret patterns change after the review] → `--rescrub` updates the stored set in place, so unchanged human answers survive.
- [The scrub misses a secret] → Consent names the data sent; a local model ref can be used for labelling.
- [Poor LLM labels make the n-gram model look worse than the method is] → The report shows the labeller's own recalls against the human, so this is visible.
- [One reviewer's judgement is the truth] → Accepted: the memory is for this user. The definitions and boundary examples are shown during review.
- [300 human labels may still leave a candidate `unproven`] → With about 130 keep items, roughly 91% observed keep recall is needed to prove 85%. More items can be reviewed with a larger subset.
- [The 85% and 50% thresholds are judgement calls] → Confirmed by the user on 2026-12-23 and committed before labelling.
- [This project's logs say almost nothing about Hungarian] → A Hungarian conclusion needs a second run with `--project-dir` on a Hungarian-heavy project.
- [One message per call means up to 300 small-LLM calls] → They run four at a time and resume after an interruption.

## Migration Plan

None. The commands are additive. Rollback: revert the commit and delete `answers/` in the work dir.
