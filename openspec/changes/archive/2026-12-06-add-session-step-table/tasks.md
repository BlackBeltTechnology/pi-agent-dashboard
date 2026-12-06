# Tasks

## 0. Scope gate + shared-type change (do first — both widen beyond one module)

- [x] 0.1 In-scope filter: extract only sessions whose `cwd` resolves under this repo, including `.worktrees/*`. Measured target: **2,264 in scope, 908 excluded, 0 missing `cwd`**. Read the header — do not infer scope from the session directory name (that undercounts by ~340). A session with no `cwd` is excluded, not defaulted to in-scope; `trajectory.ts` defaults a missing header cwd to `""`.
- [x] 0.2 Change `packages/session-distiller/src/types.ts` `ToolResult.isError` from `boolean` (required) to `isError?: boolean` (optional **key**, matching `RawMessage.isError?` at `types.ts:13` — not a required `boolean | undefined`). `trajectory.ts:53` must stop coercing absence to `false` **and omit the key** when the raw field is absent (conditional spread, e.g. `...(m.isError !== undefined && { isError: m.isError })`; never `isError: m.isError`, which always creates the key). Absence is key-level: `'isError' in result` is false. The same definition governs `errorFieldPresent` (task 2.4).
- [x] 0.2a **The coercion does not live only in `trajectory.ts`.** `signals.ts` tests `!r.isError` at lines 50, 62, 71, 75 — with an optional field, `!undefined === true`, so an absent flag reads as **verified-good** in `passingCheck`, `episodeVerifiedGood`, and `detectFaults`. Making the type optional without touching these RELOCATES the bug one call site deeper instead of fixing it. Each site must distinguish `=== false` from absent. Write the failing test at each site first.
- [x] 0.2b `trajectory.test.ts:36` asserts `expect(c3?.result?.isError).toBe(false)` strictly. If that fixture omits `isError`, this assertion flips to `undefined` and fails. Check the fixture and update the assertion deliberately — do not weaken it to `toBeFalsy()`, which is the very conflation being removed. Where a fixture omits the field, assert both `toBeUndefined()` and `'isError' in result === false`.
- [x] 0.2c Audit every external consumer of the `isError` shape and **record a disposition per consumer below** (change / no change + why); 0.2c is not done until every row has one. Verified 2026-12 against code (re-verify at implementation; any row flipping to "change" removes the "no server or client changes" claim in proposal Impact / design Migration Plan):
  - `packages/sim-extension/src/core/observe/sessions.ts:107,111` — **change.** Calls `buildTrajectory`; `ok: !p.result.isError` turns an absent flag into a false-green run (design Decision 12, re-check D7). `OracleRun.ok: boolean | null` (`isError === false`→`true`, `true`→`false`, absent→`null`) at `sessions.ts:111`; `run.ts` skips `ok === null` runs (`ok === null` guard before `classifyOracleRun`, `run.ts:203`), so an unknown verdict yields no oracle outcome; `sessions.ts:107` (`err:` signature only when `isError` is truthy) stays; bump `cache.ts` `VERSION` 1 → 2. `oracle.ts` is **unchanged** (`classifyOracleRun(…, ok: boolean, …)` and `OracleVerdict.run.ok: boolean` stay; `null` never reaches them) — do not "fix" its signature. Spec delta: `self-improvement-observation` "Oracle outcome". Update the `OracleRun`/`cache.ts` rows in `packages/sim-extension/src/core/observe/AGENTS.md` (`See change: add-session-step-table`). → verify: tasks 12.48–12.50.
  - `packages/shared/src/state-replay.ts:203` (`isError: msg.isError ?? false`) — **no change.** Reads raw pi messages, does not import the distiller `ToolResult`; its consumer needs a boolean for the replayed event, and "absent ⇒ not an error" is the intended replay semantics, not a verdict about success.
  - `packages/flows-plugin/src/flow-reducer.ts:283` (`(data.isError as boolean) || false`) — **no change.** Reads event `data`, not the distiller type; a display flag where absent ⇒ not shown as error.
  - `packages/server/src/routes/session-routes.ts:304` (`data.isError === true`) — **no change.** Reads event `data`; the API returns a boolean and absent ⇒ `false` is its documented contract; no success label is derived.
  - `packages/authoring-toolkit/.pi/skills/session-to-guideline/scripts/extract_session.ts:454` (`Boolean(res && res.isError)`) — **no change.** Standalone script over raw JSONL (no distiller import); it only counts errors, and an absent flag is correctly not counted as one.
  - `packages/session-distiller/src/lora/quality.ts:54` `hasRecovery` (landed on develop after planning) — **change.** `else if (failed.has(name)) return true` inferred a "recovery" from a later result with NO `isError` flag (the same silent-green class, +3 complexity). Now `r.isError === false && failed.has(name)`; test in `lora/__tests__/review-fixes.test.ts`. No other `lora/*` file reads `isError`.
  - `packages/cost-estimator/src/telemetry/sessions.ts` — **no change.** Imports only `readSession` from the distiller; never reads `isError` or `ToolResult`.
- [x] 0.3 This is a cross-package change beyond the original single-module scope, taken deliberately: absence is destroyed at the type level, so no care inside the new module can recover it. **Amend the proposal's "no runtime behaviour change" non-goal accordingly** — distiller fault/episode classification genuinely changes for results lacking the field, which is a bug fix, not a neutral refactor.

## 1. Pin the schema before writing the emitter

- [x] 1.1 Add `StepRow`, `EpisodeRow`, and `FEATURE_SCHEMA_VERSION` to `packages/session-distiller/src/types.ts`, matching the delta spec's field table exactly.
- [x] 1.2 Write the failing test first: a fixture session (hand-built `RawEvent[]`) → expected `StepRow[]`. Verify it fails before any emitter exists.
- [x] 1.3 Run `doubt-driven-review` on the field set. The schema is the interface every downstream consumer binds to; changing it later invalidates every fitted model.

## 2. Extractor over the existing trajectory layer

- [x] 2.1 Create `packages/session-distiller/src/steptable.ts`. Drive `readSession` → `buildTrajectory` → `pairToolCalls` → `segment`. No new parsing, no new pairing.
- [x] 2.2 Add a test asserting the module contains no raw-line `JSON.parse` and no local call/result pairing.
- [x] 2.3 Emit one `StepRow` per `ToolPair`. Take `is_error` from `ToolResult.isError`; emit `is_error = null, unpaired = true` when the result is missing.
- [x] 2.4 **Tri-state `isError`.** With task 0.2 landed, emit `is_error = null, errorFieldPresent = false` for a paired result whose `isError` **key** is absent (key-level, per task 0.2). Test first with a fixture result that omits the field; assert `toBeUndefined()` and key absence on the normalized `ToolResult`, so a JSON round-trip cannot mask a regression.
- [x] 2.5 Duplicate `toolCallId`: `pairToolCalls` is a `Map`, so last-write-wins can pair a call to an unrelated result. Detect the collision and mark the row `unpaired = true, is_error = null` rather than labelling it confidently.
- [x] 2.6 Report the `isError` field-presence rate per tool and per `doctrineEra`.

## 3. Features

- [x] 3.1 `argKind` — coarse enum from the tool + arguments (bash head verb, read/write/edit target kind, search vs fetch). Enumerated, never free text.
- [x] 3.2 `pathKey` — stable hash of the normalized target path. Test: two different absolute paths that share a basename hash differently; the same path hashes identically across runs.
- [x] 3.3 Episode-running counters: `stepsSinceEpisodeStart`, `priorErrorsInEpisode`, `repeatPathReadCount`.
- [x] 3.4 `kbBeforeGrep` — per-episode ordering of the first kb-equivalent call vs the first `rg`/`grep` invocation, as the three-valued enum (design Decision 10, re-check D5). kb-equivalent = any `kb_*`; `context_search` with `scope` absent / `"docs"` / an array containing `"docs"`; `context_get` with `scope` absent / `"docs"`. `kb-first` = kb-equivalent before the first grep (or no grep), `grep-first` = grep first, `n/a` = neither. → verify: tasks 12.41–12.42.
- [x] 3.4a `contextEra` column (`pre-context-manager` | `post-context-manager`): boundary = the commit landing `context-manager-plugin-cutover`, pinned as a constant covered by `extractorVersion` (same pattern as task 6.5); unset until that change lands ⇒ every row `pre-context-manager`; setting it bumps `extractorVersion`. Report breaks `kbBeforeGrep` down by `contextEra`. Add `contextEra` to `StepRow`/`EpisodeRow` (task 1.1). → verify: tasks 12.43–12.44.
- [x] 3.5 `isTestInvocation` — shell tools only, `arguments.command`/`code` only, matched at a **command-segment position**. Write the negative test first: a `write` call whose file content contains `npm test` MUST NOT match. This exact bug inflated the planning baseline 5.2×.
- [x] 3.5a Enumerate accepted runners and wrappers explicitly in source. Scoped to this repo: `npm test`, `npm run test:*`, `vitest`, `playwright test`, via `npx`/`pnpm`. **`node` and `pnpm dlx` are NOT wrappers** — `node scripts/*.mjs` is ubiquitous non-test usage here and would produce systematic false positives. Print the list in the report so an unlisted runner is visibly under-counted.
- [x] 3.5b Score the detector against a hand-labelled sample of command strings; publish its precision/recall. Every episode outcome depends on this one function and it is the component that already failed once.
- [x] 3.5c npm-script indirection: `npm run quality:changed` **contains** `&& npm test` in its definition, and this repo's `npm test` expands to `HOME=$(mktemp …) NODE_OPTIONS=… vitest run`. Decide and document whether the detector matches the literal invoked command or the expanded script body, and add both as fixtures — the wrong choice silently mis-classifies a lint run as a test run.
- [x] 3.5d Record that excluding `node` as a wrapper also excludes `node --test` (Node's native runner) and that `bun test` is unlisted. Neither appears in this repo today, so the hand-labelled sample cannot detect the gap — note it as a known limitation of a repo-scoped list rather than a general rule.
- [x] 3.6 `verdictObservable` — false when the command pipes without `set -o pipefail` (exit status severed) and no runner summary line survives in the output.
- [x] 3.7 `thinkingChars`.
- [x] 3.8 Provenance: `model` (honouring mid-session `model_change`), `startedAt`, `project`, `harnessArm`.

## 4. Episode labels

- [x] 4.1 Terminal outcome label: `red-green` / `red-only` / `green-only` / `unobservable` / `no-signal`, ordering-sensitive.
- [x] 4.2 Test: an episode whose passing run precedes its failing run labels `red-only`.
- [x] 4.3 Test: an episode with no test invocation labels `no-signal` and is excluded from success-rate stats.
- [x] 4.4 Test: a failing run piped through `tee`/`tail` with no `pipefail` labels `unobservable`, NOT `green`. Absence of failure output is never evidence of success.
- [x] 4.5 Report the unobservable rate broken down by pipe shape (`tee` / `grep` / `tail` / raw). Planning measurement: 626/629 invocations piped, 0 with `pipefail`, 42.7% of verdicts unrecoverable.
- [x] 4.6 `labelSource` on every label: `direct` | `log-reread` | `none`. Recovery is allowed ONLY from a later re-read of the *same* log artifact.
- [x] 4.7 Negative test: a destroyed invocation followed by a *different* test run with a readable verdict stays `unobservable`. This exact shortcut inflated the planning recovery estimate from 9.1% to 71.1%.
- [x] 4.8 Negative test: an assistant prose claim ("all tests pass") produces no label. Measured agreement with recovered truth was 2/5 — tiny sample, but below chance and mechanistically expected, since the old recipe returned exit 0 + empty grep on failure.
- [x] 4.9 `doctrineEra` field: pre/post the `AGENTS.md` `pipefail` fix. Every outcome statistic in the report breaks down by it.

## 5. Text-free invariant (security gate)

- [x] 5.1 Emitter-level guard: reject any field value that is not an id, enum, hash, number, or bool, or that exceeds a short length bound. Fail loudly, do not silently truncate.
- [x] 5.2 Adversarial test: fixture session carrying an `auth.json`-shaped token, a home-directory absolute path, and a file body. Assert none of those substrings appear in any of the three outputs.
- [x] 5.2a The determinism fixture-hash test proves C1 only — a deterministic extractor that leaks a path still hashes stably. Add a **separate content assertion** over the emitted files: no `/Users`, no `/home`, no recognisable command string. Determinism and sanitisation are independent properties and need independent tests.
- [x] 5.3 Invoke `security-hardening` on the emitter. The corpus is the whole threat surface; this invariant is the only control.

## 6. Corpus selection, harness tagging, incrementality

- [x] 6.1 Inclusion threshold on tool-call count (default 20), flag-overridable. Report included/excluded counts. Do not filter by file size.
- [x] 6.2 **`harnessArm` from the manifest, not a path guess.** Read `scripts/ab-context/arms.json` and match each session's recorded `cwd` against the declared arm paths. Abort loudly if the manifest is missing. Exclude tagged sessions by default and report the count.
- [x] 6.2a Regression test for the planning error: the heuristic "`--private-tmp--` cwd = harness run" was **backwards**. Verified: `arms.json` puts arm B at `.worktrees/ab-trimmed` (26 sessions, would have been tagged `project=pi-agent-dashboard` and *included*), while the 608 `--private-tmp--` sessions are ordinary scratch work (`cwd: /private/tmp`, mixed models) that would have been *excluded*. No arm marker exists in any session JSONL (grep-verified) — cwd matching is the only signal.
- [x] 6.2b **Exact cwd equality, not prefix.** Arm B's path is a subpath of arm A's, so `startsWith` tags arm-B sessions as arm A. But most-specific-first is also insufficient: `.worktrees/ab-trimmed` **no longer exists on disk** (arm B is historical), while unrelated worktrees do (as observed at planning time, 2026-08 — an illustration, not a live assertion; `.worktrees/` contents rotate and the rule below does not depend on them: `os-fit-attachments-for-display`, `os-fix-pi-install-node26-and-omit-dev-build`, `os-fix-settings-mobile-layout`, `os-serialize-bridge-message-pump`, `private-invoicebot-plugin`). Every feature-branch session prefix-matches arm A and would be mislabelled as a harness arm. Require **exact** cwd equality against an arm path; anything else → `harnessArm = null`, included.
- [x] 6.2e **Every manifest + catch-all** (design Decision 11, re-check D6): read all `scripts/ab-context/arms*.json`; a string-valued arm is an exact repo-relative-suffix matcher labelled `<manifest stem>:<arm key>` (several matches → sorted, `+`-joined); a non-path arm (e.g. `arms.thinking.json` `{model}`) contributes no matcher and is listed in the report as not cwd-matchable; a session at or below `.worktrees/ab-*` that no arm matches → `unknown-arm`, excluded and counted; missing `arms.json` or unparsable `arms*.json` aborts naming the file. Default exclusion (test-plan C4, resolved): exclude only arms whose path is not the repo root, plus `unknown-arm`; a session whose matched arms all sit at the repo root keeps its label and stays in, and the report counts those sessions. → verify: tasks 12.45–12.47, 12.36.
- [x] 6.2d Compare arm paths by their **repo-relative suffix**, not the absolute strings in `arms.json` — those are machine-specific, so a different checkout location matches nothing and silently tags every session `null`. Match arm B by path string even though its worktree is deleted; the historical sessions still exist.
- [x] 6.2c Incremental state tracks per-file identity (path, size, mtime), not a single max timestamp. `watermark.ts:83` uses strict `tsMs > sinceMs` and prefers the filename timestamp over mtime (`watermark.ts:80`), so a resumed or copied session is skipped **permanently** — re-anchoring the scan directory does not fix that.
- [x] 6.3 Reuse `watermark.ts` for incremental runs; `--full` forces re-extract; a `featureSchemaVersion` mismatch forces re-extract automatically.
- [x] 6.3b `extractorVersion` on every row; refuse to append across mixed versions. The tables are a pure function of (immutable JSONL × extractor version) — never hand-patched, so any future labelling bug is fixed by re-running, not by repairing data.
- [x] 6.4 Determinism test over a **frozen fixture corpus committed to the repo** — never the live sessions dir, which grows daily and cannot produce a stable hash. Pin JSON key order, number formatting, and a **total** row sort (`startedAt` ties at same-second granularity; add `sessionId` + `stepIndex` tiebreakers).
- [x] 6.5 `doctrineEra` boundary: pin to **`d165ca79b`** (`fix(agents): make test verdicts observable with pipefail + summary pattern`, 2026-08-06) as a constant covered by `extractorVersion`. `git log -S "set -o pipefail" -- AGENTS.md` now resolves to exactly this commit — the referent that was missing during review. Do NOT derive it from live `git log` — output would then depend on repo history rather than on (JSONL × extractorVersion). Well-defined only because task 0.1 scopes the corpus to this repo.
- [x] 6.6 Define the relationship between `featureSchemaVersion` and `extractorVersion` — one governs the field set, the other the derivation logic, and either changing invalidates existing rows. Prefer collapsing to a single monotonic version unless a reason to split survives review.
- [x] 6.7 **Key the incremental store by version.** Per-file identity `(path, size, mtime)` has no version dimension, so after a version bump the tuples still match and prior rows are silently reused — defeating the forced re-extract that the "Deterministic and incremental" requirement promises on a version mismatch. The store must be namespaced or wiped by version.
- [x] 6.8 `mtime` is VCS-fragile: `git pull` / `tar -x` / worktree creation reset it, forcing a wasteful (but safe) full re-extract; a same-size edit with equal mtime is missed (unsafe). Document the trade-off, or hash file content when size is unchanged.
- [x] 6.9 Treat "0 sessions with missing `cwd`" as provisional. `jsonl-reader.ts` `sessionHeader()` returns `undefined` when the first event is not a well-formed `session` record (crash-truncated or hand-edited file), and `buildTrajectory` then defaults `cwd` to `""`. Count and report these rather than assuming zero.

## 7. Reconcile against the exploratory baseline

- [x] 7.1 Run the extractor over the same ~300 substantial sessions the proposal's baseline scan used.
- [x] 7.2 Produce a reconciliation table: exploratory regex estimate vs typed-field truth, per measure. The `is_error` row is expected to move most (regex gave 1.3% strict / ~7.5% loose).
- [x] 7.3 Confirm or refute the headline findings — correction density ≈0.8% of user turns, grep-before-kb ≈69% of sessions, `isError` ≈3.5% of calls, red→green ≈9.7% of sessions, class balance ≈1:1. Record the corrected numbers; if any flips, say so plainly in the report and update the proposal's Why.
- [x] 7.4 Re-run the contaminated detector alongside the correct one and publish both counts. If the corrected extractor does not reproduce the 5.2× gap on test invocations, the detector is still wrong.

## 8. Report

- [x] 8.1 `report.md`: label densities, class balance, per-month and per-model breakdown, threshold in force, included/excluded/harness counts, bytes scanned, wall time.
- [x] 8.2 Univariate correlation of each doctrine feature against the episode outcome label.
- [x] 8.3 Mandatory header: observational, single-subject, non-stationary corpus; not causal; `scripts/ab-context` is the causal instrument. Test asserts the disclaimer is present whenever a correlation section is.

## 9. Performance

- [x] 9.1 Stream per session; never hold the corpus in memory. Invoke `performance-optimization` with the full-corpus cold pass as the measured budget.
- [x] 9.2a **Measure first (test-plan C1, resolved):** run the extractor in a child process on the largest in-scope session (by bytes) and read `process.resourceUsage().maxRSS`. Record the session's path hash + bytes and the peak RSS (M) in design.md "Measured cold-pass budget". Prerequisite for 9.2, 12.29 and 14.1.
- [x] 9.2 Set `PEAK_RSS_BOUND_BYTES = 2 × M` in source (citing the design table), assert it in the cold pass, and print bytes scanned and elapsed time.

## 10. CLI, docs, ship

- [x] 10.1 Add the `--step-table` path to `main.ts` with its flags. Dry-run stays the default posture of the CLI.
- [x] 10.2 Update `packages/session-distiller/src/AGENTS.md` and `packages/session-distiller/AGENTS.md` with a row for `steptable.ts` (purpose, key exports, `See change: add-session-step-table`).
- [x] 10.3 Delegate any `docs/` prose to `DocScribe` in caveman style; the main agent edits only the source-tree rows. (No `docs/` prose was needed: behaviour is documented in the package README, the directory `AGENTS.md` rows and this change's design.md; nothing under `docs/` changed.)
- [x] 10.4 `npm test` green; run `review-code` on the diff before commit. (Done: `session-distiller` 201 / `sim-extension` 123 / consumers 457 tests green; `review-code` round 1 by the isolated `@review` reviewer = 0 blocking. Repo-wide `npm test` shows 17 failing files outside the two touched packages — server CLI start, perf budgets, timeouts — pre-existing/environmental: `cli-start-call-shape` fails identically on the main checkout; none import the touched packages. CI is the authority.)

## 11. Retroactive recovery (bounded — do not over-invest)

- [x] 11.1 Implement `log-reread` recovery only: scan forward within the episode for a call whose arguments reference the same log path, and parse a verdict from its result. Planning yield: 25/275 = 9.1%.
- [x] 11.2 Do NOT implement re-execution-based recovery (checkout + re-run). It is blocked on `make-test-suite-deterministic`; a nondeterministic suite cannot reproduce a historical verdict, and a wrong recovered label is worse than a missing one.
- [x] 11.3 Record but do not act on the two external channels (git commit → CI run for pushed SHAs; per-episode diff). Note them in the report as future work with their coarseness stated.

## 11b. Behavioural inference (red-only, stratified, abstaining)

- [x] 11b.1 Feature `readLog` — a later call within the episode references the log path this invocation wrote. Planning measurement: P(readLog|red) 57.3% vs P(readLog|green) 3.4%, **lift 16.9**. This is the whole signal.
- [x] 11b.2 Do NOT add `editSrc` / `editTest` / `readAny` as red features. Measured lifts 0.77 / 0.92 / 0.92 — the intuition "it failed so it edits code" is refuted by the data.
- [x] 11b.3 Fit and evaluate with **session-level** k-fold CV (no session in both folds). Planning result: accuracy 76.5% vs 51.1% majority baseline, AUC 0.749, precision 94.6%, recall 57.3%.
- [x] 11b.4 Emit `red` only above a threshold calibrated to ≥90% held-out precision; abstain otherwise. Never emit behavioural `green`. Use a **nested** split — threshold on an inner fold, precision on an outer fold never used for tuning.
- [x] 11b.4a Per-cell suppression (test-plan C2, resolved): a cell (log-availability stratum × `doctrineEra`) emits behavioural labels only when the Wilson 95% (z = 1.96) half-width of its outer-split precision p̂ = TP / (TP + FP) is strictly below 0.15; otherwise, including n = 0, the channel is **suppressed** in that cell. Boundary at p̂ = 1: n = 8 suppressed (≈ 0.1622), n = 9 emitted (≈ 0.1496). Compare the **unrounded** half-width against 0.15; the 4 dp values in test-plan B4 are normative (a 3 dp rounding of 0.1496 gives 0.150 and would wrongly suppress n = 9). Nesting fixes the methodology but not the sample: at a few dozen positives split across folds and eras, per-cell counts hit single digits and the interval spans most of [0,1]. Correct-but-useless statistics are their own failure mode.
- [x] 11b.4b Report `readLog` lift separately per `doctrineEra`. The pre-fix `AGENTS.md` recipe *instructs* tee-then-grep, so the lift may reflect recipe compliance as much as failure investigation. State this as an unresolved confound — a post-fix collapse is consistent with the compliance explanation but does not establish it (the "Report states its own limits" requirement forbids the causal claim).
- [x] 11b.4c **Falsification rule, decided in advance:** if the lift is present only in the era where the recipe mandated re-reading the log, the feature is dropped rather than emitted with a hedge. A stated confound is not a substitute for a decision rule.
- [x] 11b.4d Fold **temporally**, not randomly. Random k-fold over one developer's sessions leaks era and learning effects across folds; nested CV corrects threshold overfit but not temporal leakage, so precision would still be overstated.
- [x] 11b.4e The report must distinguish "suppressed (Wilson half-width ≥ 0.15)" — printed with the cell's n, p̂ and half-width — from "no signal found". Suppression biases toward common signals, and silently collapsing the two hides exactly the rare failure modes worth studying.
- [x] 11b.5 **Stratify by log availability.** 63.5% of directly-labelled invocations wrote a log, but only 28.8% of destroyed ones did. Pooling makes `readLog` unfireable on 71.2% of the target set and silently biases it toward green — the original false-green bug, reconstructed statistically. Fit and report per stratum.
- [x] 11b.6 In the no-log stratum, the only usable feature is `rerun` (P(rerun|red) 66.7% vs P(rerun|green) 41.9%, lift 1.59) and the base rate is different (20.5% red vs 51.1% pooled). Pooling hid both facts. Expect low coverage here and accept it.
- [x] 11b.7 Report combined recovery coverage, and state the overlap: behavioural-red and log-reread both require a log artifact, so their coverage is NOT additive.

## 12. Tests folded from test-plan.md (L1 — vitest, `packages/session-distiller/src/__tests__/`)

All rows are `automated` in the manifest. Harness exemplars are existing sibling tests in the same directory.

- [x] 12.1 Inclusion threshold boundary: fixtures with 19/20/21 tool calls · run with default threshold 20 · 19 excluded, 20 and 21 included, report states threshold + 1 excluded. See `main.test.ts`. (test-plan #E1)
- [x] 12.2 Threshold override: same fixtures · `--min-tool-calls 21` · only the 21-call session included. See `main.test.ts`. (test-plan #E2)
- [x] 12.3 Scope filter: cwd = repo root / repo `.worktrees/os-x` / a sibling dir that merely prefixes the repo path / `/private/tmp` · extractor runs · first two included, other two excluded, excluded count 2. See `watermark.test.ts`. (test-plan #E3)
- [x] 12.4 Missing cwd: session whose first line is a `message` not a `session` header · extractor runs · excluded and counted, not admitted via `buildTrajectory`'s `cwd = ""` default. See `trajectory.test.ts`. (test-plan #E4)
- [x] 12.5 `isError` tri-state: results with `true` / `false` / absent property / no result at all · extractor runs · `true` / `false` / `null`+`errorFieldPresent=false` / `null`+`unpaired=true`, denominator counts only the first two. See `trajectory.test.ts`. (test-plan #E5)
- [x] 12.6 Absent `isError` is not verified-good: episode whose terminal result omits the field · `episodeVerifiedGood` evaluated · returns not-verified-good, proving `!undefined` did not pass it. See `signals.test.ts`. (test-plan #E6)
- [x] 12.7 Duplicate `toolCallId`: two results with the same id · trajectory built · row is `unpaired=true`, `is_error=null`, not a confident last-write-wins label. See `trajectory.test.ts`. (test-plan #E7)
- [x] 12.8 Detector position: `write` whose content contains `npm test`; `bash` `echo npm test`; `bash` `npm test` · extractor runs · only the third counts. Regression against the 5.2× planning inflation. See `segment.test.ts`. (test-plan #E8)
- [x] 12.9 Env-prefix and chaining: `CI=1 npm test -- --run`; `cd pkg && npx vitest run` · extractor runs · both count. See `segment.test.ts`. (test-plan #E9)
- [x] 12.10 npm-script indirection: `npm run quality:changed` whose body contains `&& npm test` · extractor runs · classified per the documented rule, fixture pins which rule was chosen. See `segment.test.ts`. (test-plan #E10)
- [x] 12.11 Interpreter is not a wrapper: `node scripts/split-large-agents.mjs` · extractor runs · no test invocation. See `segment.test.ts`. (test-plan #E11)
- [x] 12.12 Arm exact match: `arms.json` only; cwd = arm A exactly / arm B path exactly / `.worktrees/os-fix-settings-mobile-layout` / unrelated · extractor runs · `arms:A` included (repo-root baseline), `arms:B` excluded (despite the deleted worktree), `null`+included, `null`; report counts 1 excluded harness session and 1 included repo-root-arm session. See `watermark.test.ts`. (test-plan #E12)
- [x] 12.13 Checkout independence: `arms.json` holding another machine's absolute roots · extractor runs · arms still match by repo-relative suffix, no all-`null` collapse. See `watermark.test.ts`. (test-plan #E13)
- [x] 12.14 Outcome ordering: verdict sequences [green,red] / [red,green] / [red] / none · labels computed · `red-only` / `red-green` / `red-only` / `no-signal`. See `signals.test.ts`. (test-plan #E14)
- [x] 12.15 Destroyed verdict never green: failing run piped to `tee` without `pipefail`, `isError:false`, no summary line · labels computed · `verdictObservable=false`, episode `unobservable`. See `signals.test.ts`. (test-plan #E15)
- [x] 12.16 Empty grep is not green: test run piped to `grep FAIL` with zero output · labels computed · verdict stays unobservable. See `signals.test.ts`. (test-plan #E16)
- [x] 12.17 Doctrine era split: sessions before and after the pinned boundary · extractor runs · distinct `doctrineEra`, every outcome statistic broken down by it. See `main.test.ts`. (test-plan #E17)
- [x] 12.18 Schema completeness: any fixture corpus · extractor runs · every step row carries the full pinned field set incl. `errorFieldPresent`/`verdictObservable`/`labelSource`/`extractorVersion`/`doctrineEra`/`contextEra`; every episode row carries its pinned set. See `trajectory.test.ts`. (test-plan #E18)
- [x] 12.19 pathKey behaviour: two paths sharing a basename; the same path twice · two runs · stable across runs, distinct across paths, normalisation pinned by fixture. See `segment.test.ts`. (test-plan #E19)
- [x] 12.20 Total row order: two sessions with identical second-granularity `startedAt` · two runs · byte-identical output, ties broken by `sessionId`+`stepIndex`. See `watermark.test.ts`. (test-plan #E20)
- [x] 12.21 Version mismatch: output dir at version N · run at N+1 · refuses to append, full re-extract, no mixed-version rows. See `watermark.test.ts`. (test-plan #E21)
- [x] 12.22 Version-keyed store: store at version N with unchanged `(path,size,mtime)` · run at N+1 · prior rows not reused despite matching tuples. See `watermark.test.ts`. (test-plan #E22)
- [x] 12.23 Out-of-order session: file whose filename timestamp precedes the watermark · incremental run · extracted, not permanently skipped by the strict `>`. See `watermark.test.ts`. (test-plan #E23)
- [x] 12.24 No borrowed verdicts: destroyed invocation followed by a different readable test run · labels computed · stays `unobservable`. Regression against the 71.1% planning error. See `signals.test.ts`. (test-plan #E24)
- [x] 12.25 Prose excluded: destroyed invocation followed by "all tests pass" · labels computed · no label from prose. See `signals.test.ts`. (test-plan #E25)
- [x] 12.26 Direct wins: invocation with both a readable verdict and behavioural signals · labels computed · `labelSource=direct`, inference not applied. See `signals.test.ts`. (test-plan #E26)
- [x] 12.27 Never behavioural green: destroyed invocation with no inspection, re-run, or edits · inference runs · stays `unobservable`, no `green` at any confidence. See `signals.test.ts`. (test-plan #E27)
- [x] 12.28 Unavailable ≠ 0: destroyed invocation whose command wrote no log · inference runs · `readLog` unavailable, scored by the no-log stratum or abstained. See `signals.test.ts`. (test-plan #E28)
- [x] 12.29 Cold-pass bound: frozen fixture corpus incl. one deliberately large session · extractor in a child process after task 9.2a · `process.resourceUsage().maxRSS` ≤ `PEAK_RSS_BOUND_BYTES` (2 × M). See `main.test.ts`; budget-test scaffolding in `packages/sim-extension/src/__tests__/observe-perf.budget.test.ts`; in-process `process.memoryUsage().rss` sampling pattern in `packages/server/src/__tests__/dup-cookie-perf.test.ts`; the child-process `process.resourceUsage().maxRSS` read is new (neither exemplar has it). The fixture's large session is sized relative to M (task 13.1) so the bound stays live. (test-plan #P1)
- [x] 12.30 Manifest required: `arms.json` missing/unreadable · extractor runs · aborts explicitly, no silent all-unset `harnessArm`. See `main.test.ts`. (test-plan #X1)
- [x] 12.31 Malformed lines: session with 3 unparseable lines among valid ones · extractor runs · valid events extracted, malformed count reported, no crash. See `jsonl-reader.test.ts`. (test-plan #X2)
- [x] 12.32 Planted-secret scan: fixture with an `auth.json`-shaped token, a `/Users/...` path, a file body, a raw command · extractor runs · none appear in any output, asserted by content scan independent of the determinism hash. See `main.test.ts`. (test-plan #X3)
- [x] 12.33 Emitter guard: a row field assigned a long non-enum, non-hash string · emit attempted · fails loudly, row not written, not truncated. See `route.test.ts`. (test-plan #X4)
- [x] 12.34 mtime churn: fixture corpus with all mtimes reset · incremental run · full re-extract, no stale rows reused. See `watermark.test.ts`. (test-plan #X5)
- [x] 12.35 Determinism: frozen fixture corpus · two runs plus a committed hash · identical to each other and to the committed hash. See `main.test.ts`. (test-plan #X6)
- [x] 12.36 Manifest parse failure: truncated `arms.calibration.json` beside valid `arms.json` · extractor runs · aborts naming `arms.calibration.json`, no rows written. See `main.test.ts`. (test-plan #X7)
- [x] 12.37 Disclaimer present: report containing a correlation section · report generated · confounding disclaimer present and `scripts/ab-context` named; correlation without disclaimer fails. See `distill.test.ts`. (test-plan #R1)
- [x] 12.38 Suppressed ≠ no-signal: behavioural cell at outer-split precision 8/8 (half-width ≈ 0.162) · report generated · reads "suppressed (Wilson half-width ≥ 0.15)" with n = 8, p̂ = 1.00 and its half-width, never "no signal". See `distill.test.ts`. (test-plan #R2)
- [x] 12.39 Detector accuracy: committed hand-labelled command-string sample · report generated · detector precision and recall appear in the report. See `distill.test.ts`. (test-plan #R3)
- [x] 12.40 Baseline reconciliation: frozen fixture corpus · report generated · contaminated vs corrected detector counts tabled; failure to reproduce the ~5.2× gap on the fixture fails the check. See `main.test.ts`. (test-plan #R4)

- [x] 12.41 kb-equivalence by tool × scope: 7 episodes `[first call, rg foo]` (context_search no scope / context_get docs / context_search git / context_search lessons / context_search [docs,lessons] / kb_search / context_get git) · extractor runs · `kbBeforeGrep` kb-first, kb-first, grep-first, grep-first, kb-first, kb-first, grep-first. See `segment.test.ts`. (test-plan #E29)
- [x] 12.42 `kbBeforeGrep` totality: episodes with only `rg foo` / only `context_search` / neither · extractor runs · grep-first / kb-first / n/a. See `segment.test.ts`. (test-plan #E30)
- [x] 12.43 Context era split: boundary constant = fixture T; sessions at T−1 s and T+1 s · extractor runs · `pre-context-manager` / `post-context-manager`, report `kbBeforeGrep` broken down by `contextEra`. See `main.test.ts`. (test-plan #E31)
- [x] 12.44 Cutover not landed: boundary unset · extractor runs · every row `pre-context-manager`. See `main.test.ts`. (test-plan #E32)
- [x] 12.45 Every manifest: fixture `arms.json` {A: root, B: `.worktrees/ab-trimmed`} + `arms.calibration.json` {A: root}; sessions at ab-trimmed and root · extractor runs · `arms:B` excluded from the default report; `arms.calibration:A+arms:A` kept in it. See `watermark.test.ts`. (test-plan #E33)
- [x] 12.46 Catch-all: sessions at `.worktrees/ab-cache-probe`, its `packages/kb` subdir, `.worktrees/abc-x`, `.worktrees/os-ab-x`, no manifest entry · extractor runs · first two `unknown-arm` excluded + counted, last two `null` included. See `watermark.test.ts`. (test-plan #E34)
- [x] 12.47 Non-path arms: fixture `arms.thinking.json` {A:{model}, B:{model}} · extractor runs · no `arms.thinking:*` tag, report lists both as not cwd-matchable. See `main.test.ts`. (test-plan #E35)
- [x] 12.48 SIM tri-state oracle run: session with three bash `npm test` results (`isError` true / false / absent) · `extractSignals(file)` · `oracleRuns[].ok` = false / true / null. See `packages/sim-extension/src/__tests__/observe.test.ts` (`extractSignals` at line 67). (test-plan #E36)
- [x] 12.49 SIM unknown verdict: attempt predicting `npm test` recorded at day 0 (no `redo`, within the 30-day `MAX_AGE_MS` window, in-project cwd), one later run with no `isError` · observe at day 2 then day 31 · `pending` then `inconclusive`, never `fixed`. See `packages/sim-extension/src/__tests__/observe.test.ts` (the existing sim-extension test `E24 latest run wins`, cited here as **SIM-E24** — a different id space from test-plan #E24, step-table "no borrowed verdicts"). (test-plan #E37)
- [x] 12.50 SIM cache rebuild: cache at `version: 1` with `ok: true` for a flag-less run · observation run · cache treated empty, session re-read, stored `ok: null`. See `packages/sim-extension/src/__tests__/observe-incremental.test.ts`. (test-plan #E38)

- [x] 12.51 Wilson boundary: cells with outer-split behavioural `red` precision 8/8, 9/9, 0/0 · inference applied · 8/8 suppressed (no labels), 9/9 emits, 0/0 suppressed; half-widths ≈ 0.1622 / 0.1496 match fixture to 4 dp (z = 1.96), and the comparison against 0.15 uses the unrounded value (a 3 dp-rounded 0.150 must not suppress 9/9). See `signals.test.ts`. (test-plan #B4)
- [x] 12.52 Per-cell suppression: cell (log, pre-fix) at 9/9, cell (no-log, post-fix) at 9/18 (≈ 0.2097) · inference applied · behavioural `red` only in the first cell; report lists both with n, p̂, half-width, suppressed marker on the second only. See `signals.test.ts`. (test-plan #B5)

## 13. Fixture infrastructure (prerequisite for 12.20 / 12.23 / 12.29 / 12.35 / 12.40 / 12.51 / 12.52)

- [x] 13.1 Commit a **frozen fixture session corpus** under `packages/session-distiller/src/__tests__/fixtures/`. The live sessions directory grows daily and cannot produce a stable hash, so the determinism contract is untestable without this. Include one deliberately large session for the RSS bound, sized (or with its size asserted) to ≈ M once task 9.2a has measured the real largest session — otherwise `2 × M` is never approached by a small fixture and P1 passes trivially, leaving only manual P2 to guard the real cold pass.
- [x] 13.2 Commit a **hand-labelled command-string sample** for scoring the test-invocation detector. Prerequisite for task 12.39.

## 14. QA / manual

- [x] 14.1 Full cold extract over the real ~2,264 in-scope sessions (~1.2 GB, unavailable in CI) · single local run · wall time, bytes scanned and peak RSS reported; peak RSS ≤ 2 × M from task 9.2a. (test-plan: manual-only, P2) — **done 2026-12-06**: 4,007 sessions / 4.3 GB seen (2.19 GB in scope read), 1,001 included, 17 s wall, peak RSS 592 MB ≤ 2 × M = 771 MB.
- [x] 14.2 Read `report.md` looking for a doctrine feature whose correlation with `red-green` is large enough to be worth an ab-context arm — that candidate is the handoff to the next change. Human judgment, no automatable observable. (test-plan: manual-only)
