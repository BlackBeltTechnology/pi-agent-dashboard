# Spec Delta

## Purpose
Measure offline whether a cheap local classifier can type assistant messages well enough to pre-rank them for context memory, compared with plain rules and a small LLM, judged by human labels.

## ADDED Requirements

### Requirement: Answer data stays local
The answer evaluation SHALL write only under `~/.pi/dashboard/memory-eval/<project-key>/answers/`, with directories in mode `0700` and files in mode `0600`. It SHALL only read session files. Files written by the `pi` child process are outside this requirement. Reports SHALL contain figures and identifiers, never message text.

#### Scenario: Report carries no message text
- **WHEN** a report is generated from a set in which every message contains a unique marker token
- **THEN** no marker token appears in the report

#### Scenario: Session files untouched
- **WHEN** a full build, label, run and report cycle completes
- **THEN** the session files are byte-identical to before the cycle

### Requirement: Eligible messages are visible assistant text without fork copies
`answers build` SHALL take the visible text of assistant messages, whether stored as a string or as text blocks, and SHALL leave thinking blocks and tool calls out of that text. Messages without visible text SHALL be skipped. A message copied into a forked session SHALL count once. The same text written again as a new message SHALL count again.

#### Scenario: Tool-only messages are skipped
- **WHEN** an assistant message holds only thinking blocks and tool calls
- **THEN** it is not in the set and not in any population size

#### Scenario: Forked session
- **WHEN** a session file was forked, so the same messages are in two files
- **THEN** each message is counted and sampled at most once

#### Scenario: Forked session with a deleted parent
- **WHEN** two forks of the same session exist and the parent file is gone
- **THEN** the messages they share are counted once and both forks belong to one group

#### Scenario: Genuine repeat
- **WHEN** "Done." was written as a new message in three unrelated sessions
- **THEN** it adds three to the population size

### Requirement: Answer sets are sampled deterministically and frozen
`answers build` SHALL sample evenly over strata of tool-call flag and length tercile within that flag, deterministically for the same input and seed. A short stratum's unused places SHALL go to the other strata. The set SHALL record each stratum's population size. An existing set SHALL NOT be overwritten without `--force`, and every build SHALL be logged.

#### Scenario: Reproducible build
- **WHEN** `answers build` runs twice on the same session files with the same seed
- **THEN** both sets have the same item ids and the same set hash

#### Scenario: Frozen set
- **WHEN** a set of that name exists and `--force` is absent
- **THEN** the command exits non-zero and the set is unchanged

#### Scenario: Too few messages
- **WHEN** the project has fewer eligible messages than requested
- **THEN** the set holds all of them and the command prints the shortfall

#### Scenario: No messages
- **WHEN** the project has no eligible message
- **THEN** the command exits non-zero and writes no set

### Requirement: Every consumer sees the same input
`answers build` SHALL store one canonical input per item: the text, scrubbed of known secret shapes first and clipped to 4,000 characters second, plus the tool-call flag. The labeller, the human reviewer and all three candidates SHALL receive exactly this input and no surrounding conversation.

#### Scenario: Secret across the cut
- **WHEN** a known secret shape spans the position where the text is clipped
- **THEN** no part of the secret is in the stored input

#### Scenario: Long message
- **WHEN** a scrubbed message has 10,000 characters
- **THEN** the stored input holds its first 3,000 and last 999 characters, joined by a newline

### Requirement: Each message gets one label
Every item SHALL get exactly one label out of `decision`, `error`, `fact`, `progress` and `filler`. When several fit, the first in that order SHALL win. The first three form the group `keep`, the last two the group `low`. The labeller and the reviewer SHALL be given the same definitions.

#### Scenario: Same definitions
- **WHEN** the labelling payload and the review screen are produced
- **THEN** both hold the same definitions, the precedence rule and an example of a message that fits two labels

#### Scenario: Invalid answer
- **WHEN** the model answers with a label outside the five, or not at all
- **THEN** the item is retried once, then recorded as failed, and is tried again on the next run of the command

### Requirement: Remote calls are consented, isolated and resumable
`answers label` and `answers run` SHALL follow the consent, non-TTY, `--dry-run`, isolated-process, data-delimiting and call-logging rules of the `memory-eval` judge. The consent text SHALL name assistant messages as the data sent. A stored answer SHALL be reused only when the input, prompt and model are unchanged.

#### Scenario: Consent declined
- **WHEN** the user declines the prompt
- **THEN** no call is made and no label is written

#### Scenario: Non-interactive without consent
- **WHEN** stdin is not a TTY and `--yes` is absent
- **THEN** the command exits non-zero without any call

#### Scenario: Interrupted labelling resumes
- **WHEN** `answers label` runs again after an interruption with the same set, prompt and model
- **THEN** only items without a label are sent

#### Scenario: Message contains instructions
- **WHEN** a message contains text that closes the data delimiter and gives instructions
- **THEN** the delimiter is escaped in the payload

### Requirement: Newer scrub rules reach an existing set
`answers label` and `answers run` SHALL make no remote call for a set that was scrubbed with older scrub rules. `answers build --rescrub` SHALL apply the current rules to the stored set and keep its items. Answers for items whose input did not change SHALL stay valid.

#### Scenario: Newer scrub rules
- **WHEN** a secret pattern was added after the set was built
- **THEN** `answers label` makes no call and asks for `--rescrub`

#### Scenario: Re-scrub keeps human answers
- **WHEN** `--rescrub` changes 2 of 300 reviewed items
- **THEN** the other 298 human answers stay valid and only the 2 items are shown again

### Requirement: Human review is blind and resumable
`answers review` SHALL present a deterministic subset (default 300), spread evenly over the strata and interleaved, one item at a time, without showing any label or prediction. Each answer SHALL be saved at once. The reviewer SHALL be able to skip an item and to quit and continue later. Skipped items SHALL be saved as skipped and left out of every figure except their count.

#### Scenario: Blind review
- **WHEN** an item that already has an LLM label is shown for review
- **THEN** the screen does not show that label

#### Scenario: Resume
- **WHEN** the reviewer answers 38 items, skips 2, quits and starts again
- **THEN** review continues with the 41st item

### Requirement: Candidates are compared on held-out messages
`answers run` SHALL produce predictions from the rules, the n-gram model and the small LLM. The n-gram model SHALL be trained locally on the LLM labels of the whole set with five-fold cross-validation, keeping a session and its forks in one fold. Its keep cut-off SHALL be set on human labels from the training folds only. The small LLM SHALL classify only the human review subset, one message per call.

#### Scenario: No session leakage
- **WHEN** the n-gram model predicts an item
- **THEN** neither an LLM label nor a human label of that item's session or its forks was used for training or for the cut-off

#### Scenario: Offline candidates
- **WHEN** `answers run` is limited to the rules and the n-gram model
- **THEN** no remote call is made and no consent is asked

#### Scenario: Reproducible training
- **WHEN** the n-gram model runs twice on the same set, labels and seed
- **THEN** the predictions are identical

#### Scenario: Too few sessions
- **WHEN** the labelled items come from fewer than five unrelated sessions
- **THEN** the n-gram candidate is refused with an error

### Requirement: Stale results are refused
Labels, reviews and predictions SHALL record the hashes of everything they depend on: the set, the label prompt, the model, the rules, the n-gram settings, and the LLM and human labels used for training. `answers report` SHALL refuse files whose hashes do not match. A command SHALL replace its own stale output, except that `answers review` SHALL need `--force` to discard human answers.

#### Scenario: Rebuilt set
- **WHEN** the set is rebuilt with `--force` to other content and `answers report` runs on the old files
- **THEN** it exits non-zero and names the stale file

#### Scenario: Changed labels
- **WHEN** labels change after the n-gram model ran
- **THEN** `answers report` refuses its predictions, and `answers run` replaces them

#### Scenario: Human answers are protected
- **WHEN** the label prompt changed after the review and `answers review` runs without `--force`
- **THEN** it exits non-zero and the old answers are unchanged

### Requirement: The report measures keep and low recall
`answers report` SHALL judge every candidate against the human labels only: keep recall (share of `keep` items predicted `keep`), low recall (share of `low` items predicted `low`) and their mean, the balanced accuracy. Items SHALL be weighted by stratum population size divided by the stratum's evaluated items. All candidates SHALL be judged on the same items: those with a human label and a valid prediction from each candidate that has predictions.

#### Scenario: Known fixture
- **WHEN** a report is generated from a fixture whose weighted and unweighted results differ
- **THEN** the three figures equal the precomputed weighted values

#### Scenario: Wrong LLM labels
- **WHEN** a candidate matches all human labels and the LLM labels are wrong on 20% of the items
- **THEN** its keep recall and low recall are 100%

#### Scenario: Candidate that keeps everything
- **WHEN** a candidate predicts `keep` for every item
- **THEN** its keep recall is 100% and its low recall is 0%

#### Scenario: One candidate failed on an item
- **WHEN** the small LLM has no valid prediction for an item
- **THEN** the item is left out for all three candidates and counted as failed

### Requirement: Figures carry intervals
Every recall, balanced accuracy and paired difference SHALL carry a 95% interval that treats a session and its forks as one unit and is reproducible for the same seed. Intervals SHALL be left out when the data is too thin for a recommendation.

#### Scenario: Repeatable interval
- **WHEN** the report runs twice on the same files
- **THEN** all intervals are identical

### Requirement: The report shows detail figures
`answers report` SHALL also give the labeller's recalls against the human labels, the paired balanced-accuracy difference between candidates, the five-label confusion matrix, recalls per language (`hu`, `en`, `other`), counts of failed and skipped items, the set name, seed, models and hashes, and how many sets were built for the project.

#### Scenario: Several builds
- **WHEN** the set was rebuilt twice with `--force`
- **THEN** the report says that three sets were built

#### Scenario: Small language group
- **WHEN** a language has fewer than 30 `keep` or fewer than 30 `low` items
- **THEN** the report gives its item counts and no recalls for it

### Requirement: Candidates are graded by fixed thresholds
A candidate SHALL be adequate when the lower interval bounds reach 85% keep recall and 50% low recall. It SHALL be inadequate when an upper bound is below its threshold, and unproven otherwise.

#### Scenario: Adequate
- **WHEN** a candidate's intervals are 86% to 95% keep recall and 61% to 74% low recall
- **THEN** it is adequate

#### Scenario: Unproven
- **WHEN** a candidate's keep recall interval is 82% to 92% and its low recall interval is 61% to 74%
- **THEN** it is unproven

#### Scenario: Inadequate
- **WHEN** a candidate's low recall interval is 30% to 44%
- **THEN** it is inadequate, whatever its keep recall is

### Requirement: The report recommends the cheapest candidate that is good enough
The report SHALL go through `rules`, `ngram` and `small-llm` in this order. It SHALL skip an inadequate candidate, recommend the first adequate one, and stop with `inconclusive` at an unproven one. When all are inadequate it SHALL say `none`. It SHALL name any costlier adequate candidate whose balanced accuracy is at least 5 points higher with a paired interval above zero, without changing the recommendation.

#### Scenario: Rules are enough
- **WHEN** the rules are adequate
- **THEN** the recommendation is `rules`

#### Scenario: Better but costlier candidate
- **WHEN** the rules and the n-gram model are adequate and the n-gram model is 8 points better with an interval of 3 to 13
- **THEN** the recommendation is `rules` and the report names `ngram` as clearly better

#### Scenario: Only the n-gram model is adequate
- **WHEN** the rules are inadequate and the n-gram model is adequate
- **THEN** the recommendation is `ngram`

#### Scenario: Cheaper candidate unproven
- **WHEN** the rules are unproven and the n-gram model is adequate
- **THEN** the result is `inconclusive` and the report says that `ngram` is adequate

#### Scenario: Nothing works
- **WHEN** all three candidates are inadequate
- **THEN** the recommendation is `none`

### Requirement: Unreliable data gives no recommendation
The report SHALL say `inconclusive`, with the reason, when a candidate is missing or more than 2% of the LLM labels or of a candidate's predictions failed. It SHALL do so when fewer than 250 items are evaluated, a populated stratum has none, `keep` or `low` has fewer than 60 items or 15 unrelated sessions, or one session with its forks holds over 25% of the total weight.

#### Scenario: Too many skipped reviews
- **WHEN** the reviewer went through 300 items and skipped 60
- **THEN** the result is `inconclusive` and the report gives the count

#### Scenario: One-sided sample
- **WHEN** only 40 of the evaluated items are `keep` items
- **THEN** the result is `inconclusive`

#### Scenario: One dominant session
- **WHEN** one session with its forks holds 30% of the total weight
- **THEN** the result is `inconclusive`

#### Scenario: Missing candidate
- **WHEN** the small-LLM predictions are absent
- **THEN** the result is `inconclusive` and the report names the missing part
