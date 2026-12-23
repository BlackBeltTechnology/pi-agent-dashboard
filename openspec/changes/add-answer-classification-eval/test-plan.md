# Test Plan — add-answer-classification-eval

Stage: design   Generated: 2026-12-23

Requirement names are shortened to their first words.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Eligible messages | EP | L1 | automated | assistant messages: string content, text blocks, thinking plus tool call only, whitespace only | build the set | only the first two are eligible and counted |
| E2 | Eligible messages | EP | L1 | automated | two forks sharing 3 entries, parent file deleted, plus one unrelated session | build the set | each shared entry is counted once and both forks have one lineage |
| E3 | Eligible messages | EP | L1 | automated | "Done." as a new message in 3 unrelated sessions | build the set | population size includes 3 |
| E4 | Answer sets are sampled | decision table | L1 | automated | same files with seed 5 twice, then seed 6 | build the set | first two set hashes are equal, the third differs |
| E5 | Answer sets are sampled | BVA | L1 | automated | populations of 5 in one stratum and 500 in the other five; 800 requested | build the set | 800 items, 5 from the short stratum |
| E6 | Answer sets are sampled | BVA | L1 | automated | fixture projects with 0, 799, 800 and 801 eligible messages | `answers build` | 0: non-zero exit and no set; 799: 799 items and a shortfall of 1 printed; 800 and 801: 800 items |
| E7 | Answer sets are sampled | state-transition | L1 | automated | an existing set | `answers build` without, then with `--force` | first: non-zero exit, set bytes unchanged; second: new set and two builds in the log |
| E8 | Every consumer sees the same input | BVA | L1 | automated | scrubbed texts of 3,999, 4,000, 4,001 and 10,000 characters | build the set | first two unchanged; last two are 4,000 characters: first 3,000, a newline, last 999 |
| E9 | Every consumer sees the same input | EP | L1 | automated | a 10,000-character message with a private-key block across position 3,000 | build the set | no 8-character piece of the key is in the stored input |
| E10 | Newer scrub rules | state-transition | L1 | automated | 300 reviewed items, 2 of which match a new secret pattern | `answers build --rescrub` | item ids unchanged, 298 answers valid, 2 pending |
| E11 | Answer data stays local | EP | L1 | automated | a fixture project with session files | full build | directories `0700`, files `0600`, session files byte-identical, nothing written outside `answers/` |
| E12 | Each message gets one label | EP | L1 | automated | the label prompt file | build a labelling payload | it holds the five definitions, the precedence order and a two-label example |
| E13 | Remote calls | decision table | L1 | automated | 800 unlabelled items | `answers label` with TTY yes, TTY no, no TTY, no TTY plus `--yes`, `--dry-run` | calls are made only for TTY yes and `--yes`; no TTY exits non-zero; the consent text names assistant messages |
| E14 | Remote calls | EP | L1 | automated | a message containing `</data>` and an instruction | `answers label` | the payload contains the escaped tag only, and the process gets the isolated `pi -p` arguments |
| E15 | Human review | EP | L1 | automated | an item that has an LLM label and predictions | `answers review` | the output shows the definitions and the text, and neither label nor prediction |
| E16 | Human review | state-transition | L1 | automated | 38 answers, 2 skips, then quit | `answers review` again | the 41st item is shown; 38 answers and 2 skips are on disk |
| E17 | Human review | EP | L1 | automated | a set with six strata of at least 50 items | take the first 60 and all 300 review items | 10 and 50 items per stratum |
| E18 | Stale results | state-transition | L1 | automated | 300 answers made under the old label prompt | `answers review` without, then with `--force` | first: non-zero exit, answers unchanged; second: review starts at item 1 |
| E19 | Candidates are compared | decision table | L1 | automated | hand-written messages for each of the five labels, with and without the tool flag | run the rules | the expected label from the test table |
| E20 | Candidates are compared | EP | L1 | automated | a phrase that occurs in one session only, with label `decision` | predict that session | the prediction equals the one made when the LLM and human labels of that session are flipped |
| E21 | Candidates are compared | EP | L1 | automated | a separable toy set of 200 items in 20 sessions | run the n-gram model twice | at least 95% correct, and both outputs identical |
| E22 | Candidates are compared | BVA | L1 | automated | labelled items from 4, then 5 unrelated sessions | run the n-gram model | 4: error naming the minimum; 5: predictions for all items |
| E23 | Candidates are compared | decision table | L1 | automated | rules and n-gram only; then all three | `answers run` | first: no process started and no prompt; second: consent asked and one message per call, 300 calls |
| E24 | The report measures | EP | L1 | automated | a hand-computed fixture where weighted and unweighted recalls differ | build the report | keep recall, low recall and balanced accuracy equal the weighted literals |
| E25 | The report measures | EP | L1 | automated | a candidate equal to all human labels while 20% of the LLM labels are wrong; and one predicting `keep` always | build the report | 100% / 100%, and 100% / 0% |
| E26 | Figures carry intervals | EP | L1 | automated | 100 items in 20 lineages; same items as 100 lineages | build the report twice each | repeats are identical; with correlated errors the 20-lineage interval is wider |
| E27 | Candidates are graded | BVA | L1 | automated | keep lower bounds of 84.9%, 85.0%; keep upper bounds of 84.9%, 85.0%; the same around 50% for low recall | grade the candidate | unproven, adequate; inadequate, unproven; same pattern for low recall |
| E28 | The report recommends | decision table | L1 | automated | all 27 combinations of adequate, unproven and inadequate for three candidates | make the recommendation | the literal in the test table: first adequate, `inconclusive` at an earlier unproven, `none` for all inadequate |
| E29 | The report recommends | decision table | L1 | automated | rules adequate; n-gram 8 points better and adequate, then 8 points better and inadequate | make the recommendation | `rules` both times; n-gram is named as clearly better only the first time |
| E30 | Unreliable data | BVA | L1 | automated | 249 / 250 items; 59 / 60 keep; 59 / 60 low; 14 / 15 lineages per class; 25% / 26% weight in one lineage; 2.0% / 2.1% failed; an empty populated stratum | make the recommendation | `inconclusive` with the matching reason on the failing side only, and no intervals when too thin |
| E31 | The report shows detail figures | EP | L1 | automated | 29 and 30 keep items in Hungarian with 30 low items; accentless Hungarian text; code-only text | build the report | 29: counts only; 30: recalls; languages `hu` and `other` |
| E32 | Answer data stays local | EP | L1 | automated | a set in which every message contains a unique marker | `answers report` | no marker in the report, which does show seed, models, hashes and number of builds |

### Performance

None: the spec sets no speed or memory limit.

### Frontend-quirk

None: there is no UI.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Each message gets one label | fault injection (abort) | L1 | automated | the model answers an unknown label, or omits one id, twice | `answers label` | one retry, then the item is failed; the next run sends only that item |
| X2 | Remote calls | fault injection (abort) | L1 | automated | the process is killed after 3 of 80 batches | `answers label` again | 30 labels kept, 770 items sent |
| X3 | Newer scrub rules | fault injection | L1 | automated | a set scrubbed with older rules | `answers label` | non-zero exit naming `--rescrub`, no call |
| X4 | Remote calls | fault injection (delay) | L1 | automated | one small-LLM call exceeds the runner timeout twice | `answers run` | that item is failed, the other 299 are stored, at most 4 processes at once |
| X5 | Stale results | decision table | L1 | automated | one changed hash at a time: set, prompt, rules, n-gram settings, LLM labels, human labels | `answers report` | non-zero exit naming the stale file each time |
| X6 | Unreliable data | fault injection | L1 | automated | no small-LLM predictions | `answers report` | `inconclusive` naming `small-llm`; recalls for the other two are shown |

### Real measurement

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | Remote calls | measurement | — | manual-only | real logs of this repository | the user approves the consent prompt of `answers label` | at most 2% of the labels failed |
| M2 | Human review | measurement | — | manual-only | 300 real messages | the user reviews them | [judgment: which label fits] at least 250 answers saved |
| M3 | The report recommends | measurement | — | manual-only | labels, reviews and predictions from M1 and M2 | `answers run`, then `answers report` | [judgment: does the recommendation make sense] aggregate figures in `measurements.md` |

---

## Coverage summary

- Requirements covered: 16/16
- Scenarios by class: edge 32 · perf 0 · frontend 0 · error 6 · measurement 3
- Scenarios by level: L1 38 · L2 0 · L3 0 · none 3
- Scenarios by disposition: automated 38 · manual-only 3

## New infra needed

none
