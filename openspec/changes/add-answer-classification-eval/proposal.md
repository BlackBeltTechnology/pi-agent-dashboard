# Proposal

## Why

Context memory grades what it keeps with an LLM observer. A cheap local classifier that types every assistant message could rank messages before that step, at no token cost. Nobody knows yet whether such a classifier is good enough, or whether a few plain rules do the job just as well. This change measures that before anything is wired into the product.

## What Changes

- New `memory-eval answers` command group: `build`, `label`, `review`, `run`, `report`.
- `build` samples assistant messages from a project's pi session logs into a frozen, scrubbed set (default 800).
- `label` has an LLM give each message one of five labels (`decision`, `error`, `fact`, `progress`, `filler`), after a consent prompt. These labels only train the n-gram model.
- `review` lets a human label a blind subset (default 300) in the terminal. These labels are the ground truth.
- `run` classifies the set with three candidates: plain rules, a character n-gram linear model trained locally, and a small LLM (default `@fast`).
- `report` compares them on the question that matters for memory: is a message worth keeping (`decision`, `error`, `fact`) or low value (`progress`, `filler`)? It recommends `rules`, `ngram`, `small-llm` or `none`, or says `inconclusive`, from thresholds fixed in advance.

### Non-goals

- No live wiring: `context-manager`, the observer, compaction and `system-one` stay unchanged. A positive result leads to a separate change that starts in `shadow` mode.
- No dropping of memory content based on a label.
- No SIM integration (`sim-extension`).
- No font or GSUB implementation, and no reuse of ShaperNet weights or code.

## Capabilities

### New Capabilities
- `answer-classification-eval`: offline measurement of how well cheap classifiers type assistant messages, compared with LLM and human labels.

### Modified Capabilities

None. Existing `memory-eval` commands keep their behaviour.

## Impact

- Code: `packages/memory-eval` only (private, unpublished package). No new dependency.
- Data: new files under `~/.pi/dashboard/memory-eval/<project-key>/answers/`. Session logs are only read.
- Privacy: scrubbed message text goes to the labelling provider and to the small-LLM provider, each after consent. The scrub is best-effort.
- Compatibility and rollback: no migration. Rollback is reverting the commit and deleting the `answers/` directory.
- Developer docs: `packages/memory-eval/README.md`, its `AGENTS.md` rows, and one section in `docs/research/unified-context-manager-exploration.md`.
- Docs: none - internal evaluation CLI, nothing user-visible in the dashboard changes.
