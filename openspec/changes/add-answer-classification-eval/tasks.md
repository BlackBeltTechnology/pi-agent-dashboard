# Tasks

Within a group, write the test tasks first and see them fail, then do the implementation tasks. Run them with `npm test -w packages/memory-eval`. New files get a row in the nearest `AGENTS.md`.

## 1. Shared LLM call

Blocked by: none

- [ ] 1.1 Pin the judge's current child-process arguments and its consent and refusal messages in tests; verify they pass before any refactoring (seam: existing judge command tests)
- [ ] 1.2 Extract the call, batch and retry code from `packages/memory-eval/src/commands/judge.ts` into a generic runner; verify all judge tests pass unchanged

## 2. Build a frozen answer set

Blocked by: none

- [ ] 2.1 Implement the assistant-text parser, fork lineages, scrub-then-clip, sampling and `--rescrub` behind `answers build`; verify the tests of this group pass and `events.ts` is unchanged
- [ ] 2.2 Document `answers build` in `packages/memory-eval/README.md`; verify the documented command runs on a fixture project
- [ ] 2.3 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: assistant messages: string content, text blocks, thinking plus tool call only, whitespace only · trigger: build the set · observable: only the first two are eligible and counted (test-plan #E1)
- [ ] 2.4 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: two forks sharing 3 entries, parent file deleted, plus one unrelated session · trigger: build the set · observable: each shared entry is counted once and both forks have one lineage (test-plan #E2)
- [ ] 2.5 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: "Done." as a new message in 3 unrelated sessions · trigger: build the set · observable: population size includes 3 (test-plan #E3)
- [ ] 2.6 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: same files with seed 5 twice, then seed 6 · trigger: build the set · observable: first two set hashes are equal, the third differs (test-plan #E4)
- [ ] 2.7 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: populations of 5 in one stratum and 500 in the other five; 800 requested · trigger: build the set · observable: 800 items, 5 from the short stratum (test-plan #E5)
- [ ] 2.8 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: fixture projects with 0, 799, 800 and 801 eligible messages · trigger: `answers build` · observable: 0: non-zero exit and no set; 799: 799 items and a shortfall of 1 printed; 800 and 801: 800 items (test-plan #E6)
- [ ] 2.9 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: an existing set · trigger: `answers build` without, then with `--force` · observable: first: non-zero exit, set bytes unchanged; second: new set and two builds in the log (test-plan #E7)
- [ ] 2.10 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: scrubbed texts of 3,999, 4,000, 4,001 and 10,000 characters · trigger: build the set · observable: first two unchanged; last two are 4,000 characters: first 3,000, a newline, last 999 (test-plan #E8)
- [ ] 2.11 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: answer-set builder; exemplar `packages/memory-eval/src/__tests__/cases.test.ts`): input: a 10,000-character message with a private-key block across position 3,000 · trigger: build the set · observable: no 8-character piece of the key is in the stored input (test-plan #E9)
- [ ] 2.12 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: 300 reviewed items, 2 of which match a new secret pattern · trigger: `answers build --rescrub` · observable: item ids unchanged, 298 answers valid, 2 pending (test-plan #E10)
- [ ] 2.13 Test in `packages/memory-eval/src/__tests__/answers-build.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: a fixture project with session files · trigger: full build · observable: directories `0700`, files `0600`, session files byte-identical, nothing written outside `answers/` (test-plan #E11)

## 3. Rules candidate

Blocked by: 2

- [ ] 3.1 Define the candidate interface; verify it type-checks and the rules test compiles against it
- [ ] 3.2 Implement the rules and `answers run --candidates rules`; verify the tests pass
- [ ] 3.3 Test in `packages/memory-eval/src/__tests__/answers-rules.test.ts` (seam: candidate interface; exemplar `packages/memory-eval/src/__tests__/retrievers.test.ts`): input: hand-written messages for each of the five labels, with and without the tool flag · trigger: run the rules · observable: the expected label from the test table (test-plan #E19)

## 4. LLM labels

Blocked by: 1, 2

- [ ] 4.1 Write `packages/memory-eval/prompts/answer-label.v1.md` with the definitions, precedence, boundary examples and a treat-as-data instruction; verify a test finds all five labels in it
- [ ] 4.2 Implement `answers label` on the shared runner; verify the tests of this group pass
- [ ] 4.3 Document `answers label` and the data it sends in the README; verify `--dry-run` works as written
- [ ] 4.4 Test in `packages/memory-eval/src/__tests__/answers-label.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: the label prompt file · trigger: build a labelling payload · observable: it holds the five definitions, the precedence order and a two-label example (test-plan #E12)
- [ ] 4.5 Test in `packages/memory-eval/src/__tests__/answers-label.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: 800 unlabelled items · trigger: `answers label` with TTY yes, TTY no, no TTY, no TTY plus `--yes`, `--dry-run` · observable: calls are made only for TTY yes and `--yes`; no TTY exits non-zero; the consent text names assistant messages (test-plan #E13)
- [ ] 4.6 Test in `packages/memory-eval/src/__tests__/answers-label.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: a message containing `</data>` and an instruction · trigger: `answers label` · observable: the payload contains the escaped tag only, and the process gets the isolated `pi -p` arguments (test-plan #E14)
- [ ] 4.7 Test in `packages/memory-eval/src/__tests__/answers-label.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: the model answers an unknown label, or omits one id, twice · trigger: `answers label` · observable: one retry, then the item is failed; the next run sends only that item (test-plan #X1)
- [ ] 4.8 Test in `packages/memory-eval/src/__tests__/answers-label.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: the process is killed after 3 of 80 batches · trigger: `answers label` again · observable: 30 labels kept, 770 items sent (test-plan #X2)
- [ ] 4.9 Test in `packages/memory-eval/src/__tests__/answers-label.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: a set scrubbed with older rules · trigger: `answers label` · observable: non-zero exit naming `--rescrub`, no call (test-plan #X3)

## 5. Human review

Blocked by: 2, 4

- [ ] 5.1 Implement `answers review` with the definitions from the label prompt; verify the tests of this group pass
- [ ] 5.2 Document the review keys in the README; verify they match the on-screen help
- [ ] 5.3 Test in `packages/memory-eval/src/__tests__/answers-review.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: an item that has an LLM label and predictions · trigger: `answers review` · observable: the output shows the definitions and the text, and neither label nor prediction (test-plan #E15)
- [ ] 5.4 Test in `packages/memory-eval/src/__tests__/answers-review.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: 38 answers, 2 skips, then quit · trigger: `answers review` again · observable: the 41st item is shown; 38 answers and 2 skips are on disk (test-plan #E16)
- [ ] 5.5 Test in `packages/memory-eval/src/__tests__/answers-review.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: a set with six strata of at least 50 items · trigger: take the first 60 and all 300 review items · observable: 10 and 50 items per stratum (test-plan #E17)
- [ ] 5.6 Test in `packages/memory-eval/src/__tests__/answers-review.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: 300 answers made under the old label prompt · trigger: `answers review` without, then with `--force` · observable: first: non-zero exit, answers unchanged; second: review starts at item 1 (test-plan #E18)

## 6. N-gram and small-LLM candidates

Blocked by: 3, 4, 5

- [ ] 6.1 Implement the n-gram model in plain TypeScript; verify the tests of this group pass, it learns a separable toy set, and `package.json` has no new dependency
- [ ] 6.2 Implement the small-LLM candidate on the shared runner; verify the tests of this group pass
- [ ] 6.3 Test in `packages/memory-eval/src/__tests__/answers-candidates.test.ts` (seam: candidate interface; exemplar `packages/memory-eval/src/__tests__/retrievers.test.ts`): input: a phrase that occurs in one session only, with label `decision` · trigger: predict that session · observable: the prediction equals the one made when the LLM and human labels of that session are flipped (test-plan #E20)
- [ ] 6.4 Test in `packages/memory-eval/src/__tests__/answers-candidates.test.ts` (seam: candidate interface; exemplar `packages/memory-eval/src/__tests__/retrievers.test.ts`): input: a separable toy set of 200 items in 20 sessions · trigger: run the n-gram model twice · observable: at least 95% correct, and both outputs identical (test-plan #E21)
- [ ] 6.5 Test in `packages/memory-eval/src/__tests__/answers-candidates.test.ts` (seam: candidate interface; exemplar `packages/memory-eval/src/__tests__/retrievers.test.ts`): input: labelled items from 4, then 5 unrelated sessions · trigger: run the n-gram model · observable: 4: error naming the minimum; 5: predictions for all items (test-plan #E22)
- [ ] 6.6 Test in `packages/memory-eval/src/__tests__/answers-candidates.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: rules and n-gram only; then all three · trigger: `answers run` · observable: first: no process started and no prompt; second: consent asked and one message per call, 300 calls (test-plan #E23)
- [ ] 6.7 Test in `packages/memory-eval/src/__tests__/answers-candidates.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: one small-LLM call exceeds the runner timeout twice · trigger: `answers run` · observable: that item is failed, the other 299 are stored, at most 4 processes at once (test-plan #X4)

## 7. Report and recommendation

Blocked by: 5, 6

- [ ] 7.1 Implement the weighted figures, lineage bootstrap, language split and recommendation in `answers report`; verify the tests of this group pass
- [ ] 7.2 Delegate the durable decision "Human labels are the ground truth" to DocScribe for `docs/research/unified-context-manager-exploration.md`; verify the section exists
- [ ] 7.3 Document the report and thresholds in the README; verify by test that the README table matches the constants
- [ ] 7.4 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: a hand-computed fixture where weighted and unweighted recalls differ · trigger: build the report · observable: keep recall, low recall and balanced accuracy equal the weighted literals (test-plan #E24)
- [ ] 7.5 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: a candidate equal to all human labels while 20% of the LLM labels are wrong; and one predicting `keep` always · trigger: build the report · observable: 100% / 100%, and 100% / 0% (test-plan #E25)
- [ ] 7.6 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: 100 items in 20 lineages; same items as 100 lineages · trigger: build the report twice each · observable: repeats are identical; with correlated errors the 20-lineage interval is wider (test-plan #E26)
- [ ] 7.7 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: keep lower bounds of 84.9%, 85.0%; keep upper bounds of 84.9%, 85.0%; the same around 50% for low recall · trigger: grade the candidate · observable: unproven, adequate; inadequate, unproven; same pattern for low recall (test-plan #E27)
- [ ] 7.8 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: all 27 combinations of adequate, unproven and inadequate for three candidates · trigger: make the recommendation · observable: the literal in the test table: first adequate, `inconclusive` at an earlier unproven, `none` for all inadequate (test-plan #E28)
- [ ] 7.9 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: rules adequate; n-gram 8 points better and adequate, then 8 points better and inadequate · trigger: make the recommendation · observable: `rules` both times; n-gram is named as clearly better only the first time (test-plan #E29)
- [ ] 7.10 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: 249 / 250 items; 59 / 60 keep; 59 / 60 low; 14 / 15 lineages per class; 25% / 26% weight in one lineage; 2.0% / 2.1% failed; an empty populated stratum · trigger: make the recommendation · observable: `inconclusive` with the matching reason on the failing side only, and no intervals when too thin (test-plan #E30)
- [ ] 7.11 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: report aggregate; exemplar `packages/memory-eval/src/__tests__/report.test.ts`): input: 29 and 30 keep items in Hungarian with 30 low items; accentless Hungarian text; code-only text · trigger: build the report · observable: 29: counts only; 30: recalls; languages `hu` and `other` (test-plan #E31)
- [ ] 7.12 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: a set in which every message contains a unique marker · trigger: `answers report` · observable: no marker in the report, which does show seed, models, hashes and number of builds (test-plan #E32)
- [ ] 7.13 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: one changed hash at a time: set, prompt, rules, n-gram settings, LLM labels, human labels · trigger: `answers report` · observable: non-zero exit naming the stale file each time (test-plan #X5)
- [ ] 7.14 Test in `packages/memory-eval/src/__tests__/answers-report.test.ts` (seam: CLI dispatch; exemplar `packages/memory-eval/src/__tests__/judge.test.ts`): input: no small-LLM predictions · trigger: `answers report` · observable: `inconclusive` naming `small-llm`; recalls for the other two are shown (test-plan #X6)

## 8. Measure

Blocked by: 7

- [ ] 8.1 Commit rules, thresholds, seed and model choices before any real labelling; verify the commit hash is noted in `measurements.md` in this change
- [ ] 8.2 Build the set for this repository, dry-run the labelling, then label it after the user's consent; at most 2% of the labels failed (test-plan: manual-only) #M1
- [ ] 8.3 The user reviews 300 items with `answers review`; at least 250 answers are saved (test-plan: manual-only) #M2
- [ ] 8.4 Run all candidates and the report; record the aggregate figures and the recommendation, without message text, in `measurements.md` (test-plan: manual-only) #M3
