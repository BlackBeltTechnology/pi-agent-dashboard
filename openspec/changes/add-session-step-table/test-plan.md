# Test Plan — add-session-step-table

Stage: apply   Generated: 2026-08-06   Updated: 2026-12-05 (re-check D5–D7: E29–E38, X7, C4; C1/C2/C4 resolved: P1, B4, B5, R2, E12, E33)

## Clarifications (0 open, 4 resolved)

- [x] **C1** — RESOLVED 2026-12-05 (option a). Task 9.2a measures the extractor's peak RSS on the largest in-scope session and records it in design.md "Measured cold-pass budget" (M); the bound for P1/P2 and the spec is 2 × M, held in source as `PEAK_RSS_BOUND_BYTES`. P1 is unblocked (authored after 9.2a).
- [x] **C2** — RESOLVED 2026-12-05 (option c). A cell (log-availability stratum × `doctrineEra`) emits behavioural labels only when the Wilson 95% (z = 1.96) half-width of its outer-split precision is strictly below 0.15; otherwise (incl. n = 0) the channel is suppressed in that cell. At p̂ = 1: n = 8 → ≈ 0.162 suppressed, n = 9 → ≈ 0.150 emitted. The banner's earlier "B4/B5" referred to rows not yet written; they are now B4/B5 below, and R2 is unblocked.
- [x] **C4** — RESOLVED 2026-12-05 (option a). The default report excludes only harness arms whose path is not the repo root (and `unknown-arm`); a session whose matched arms all sit at the repo root keeps its label (`arms:A`, `arms.calibration:A+arms:A`) and stays in, counted in the report. E12/E33 now assert inclusion/exclusion.
- [x] **C3** — RESOLVED. The `pipefail` fix is committed as **`d165ca79b`**, and `git log -S "set -o pipefail" -- AGENTS.md` now resolves to exactly that commit. `doctrineEra` pins to it (task 6.5).


---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Corpus filter is a measured parameter | BVA | L1 | automated | fixture sessions with exactly 19, 20, 21 tool calls | extractor runs with default threshold 20 | the 19-call session is excluded; 20 and 21 are included; report states threshold 20 and counts 1 excluded |
| E2 | Corpus filter overridable | EP | L1 | automated | same fixture; `--min-tool-calls 21` | extractor runs | only the 21-call session is included; report states threshold 21 |
| E3 | Scope is this repository's sessions | EP | L1 | automated | sessions with cwd = repo root, repo/`.worktrees/os-x`, repo + `-other` sibling dir, `/private/tmp` | extractor runs | first two included; the sibling whose path merely *prefixes* the repo path is excluded; `/private/tmp` excluded; excluded count = 2 |
| E4 | Missing cwd is excluded, not defaulted | EP | L1 | automated | session file whose first line is a `message`, not a `session` header | extractor runs | session excluded and counted under "missing cwd"; NOT extracted via the `cwd = ""` default in `buildTrajectory` |
| E5 | `isError` tri-state | decision-table | L1 | automated | four paired results: `isError:true`, `isError:false`, property absent (key not present), plus one call with no result | extractor runs | rows are `is_error=true` / `false` / `null`+`errorFieldPresent=false` / `null`+`unpaired=true`; error-rate denominator counts only the first two; the normalized absent result asserts both `toBeUndefined()` and `'isError' in result === false` |
| E6 | `isError` absent is not success in `signals.ts` | decision-table | L1 | automated | episode whose terminal tool result omits `isError` | `episodeVerifiedGood` is evaluated | returns not-verified-good; asserts `!undefined === true` did NOT make it pass |
| E7 | Ambiguous pairing | decision-table | L1 | automated | two tool results carrying the same `toolCallId` | trajectory is built | affected row is `unpaired=true`, `is_error=null`; last-write-wins does NOT yield a confident label |
| E8 | Test invocation at command position only | decision-table | L1 | automated | a `write` call whose file content contains `npm test`; a `bash` call `echo npm test`; a `bash` call `npm test` | extractor runs | only the third records a test invocation; regression against the 5.2× planning inflation |
| E9 | Env-prefixed and chained commands | EP | L1 | automated | `CI=1 npm test -- --run`; `cd pkg && npx vitest run` | extractor runs | both record a test invocation |
| E10 | npm-script indirection | decision-table | L1 | automated | `npm run quality:changed` (whose script body contains `&& npm test`) | extractor runs | classified per the documented rule, and the fixture pins which rule was chosen — a lint run is not silently counted as a test run |
| E11 | General interpreters are not wrappers | EP | L1 | automated | `node scripts/split-large-agents.mjs` | extractor runs | no test invocation recorded |
| E12 | Harness arms exact match | decision-table | L1 | automated | `arms.json` only; sessions with cwd = arm A exactly, arm B path exactly, `.worktrees/os-fix-settings-mobile-layout`, and an unrelated dir | extractor runs | arm A → `arms:A` **and included** (repo-root baseline arm), arm B → `arms:B` **and excluded** (even though that worktree no longer exists on disk), the non-arm worktree → `null` **and included**, unrelated → `null`; report counts 1 excluded harness session and 1 included repo-root-arm session |
| E13 | Arm paths are checkout-independent | EP | L1 | automated | `arms.json` with absolute paths from a different machine root | extractor runs | arms still match via repo-relative suffix; no silent all-`null` outcome |
| E14 | Episode outcome ordering | state-transition | L1 | automated | episode with verdicts [green, red]; another [red, green]; another [red]; another with no test call | labels computed | `red-only`, `red-green`, `red-only`, `no-signal` respectively |
| E15 | Destroyed verdict never inferred green | state-transition | L1 | automated | failing run piped `\| tee log` with no `pipefail`, result `isError:false`, no summary line | labels computed | step is `verdictObservable=false`; episode `unobservable`; never `green` |
| E16 | Empty grep output is not green | EP | L1 | automated | test run piped to `grep FAIL` producing zero output | labels computed | verdict stays unobservable |
| E17 | Doctrine era recorded | state-transition | L1 | automated | sessions timestamped either side of `d165ca79b` (2026-08-06) | extractor runs | rows carry distinct `doctrineEra`; every outcome statistic in the report is broken down by it |
| E18 | Step + episode schema pinned | EP | L1 | automated | any fixture corpus | extractor runs | every step row carries every field of the pinned step-row field table (spec "Step row schema") incl. `errorFieldPresent`, `verdictObservable`, `labelSource`, `extractorVersion`, `doctrineEra`, `contextEra`; every episode row carries its pinned field set |
| E19 | pathKey stability and distinctness | EP | L1 | automated | two different absolute paths sharing a basename; the same path in two sessions | extractor runs twice | same path → identical key across runs; different paths → different keys; normalisation of `src/x.ts` vs `./src/x.ts` vs absolute is pinned by fixture |
| E20 | Row order is total | BVA | L1 | automated | two sessions with identical `startedAt` to the second | extractor runs twice | byte-identical output; `sessionId`+`stepIndex` break the tie deterministically |
| E21 | Version mismatch forces re-extract | state-transition | L1 | automated | output dir populated at `featureSchemaVersion` N | extractor runs at version N+1 | refuses to append; performs a full re-extract; no mixed-version rows persist |
| E22 | Incremental store is version-keyed | state-transition | L1 | automated | store populated at version N with unchanged `(path,size,mtime)` tuples | extractor runs at version N+1 | prior rows are NOT reused despite matching tuples |
| E23 | Out-of-order session not skipped | state-transition | L1 | automated | session file whose filename timestamp precedes the persisted watermark (simulating resume/copy) | incremental run | session is extracted, not permanently skipped by the strict `>` comparison |
| E24 | Recovered verdict not borrowed (id distinct from sim-extension's existing `observe.test.ts` "E24", cited as SIM-E24) | decision-table | L1 | automated | destroyed invocation followed by a *different* test invocation with a readable verdict | labels computed | destroyed one stays `unobservable`; does not inherit the neighbour's verdict (regression against the 71.1% planning error) |
| E25 | Prose claims excluded | EP | L1 | automated | destroyed invocation followed by assistant text "all tests pass" | labels computed | no label produced from the prose |
| E26 | Direct labels win | decision-table | L1 | automated | invocation with a directly readable verdict that also has behavioural signals | labels computed | `labelSource=direct`; behavioural inference not applied |
| E27 | Behavioural never emits green | decision-table | L1 | automated | destroyed invocation with no log inspection, no re-run, no edits | inference runs | remains `unobservable`; no `green` label at any confidence |
| E28 | Unavailable feature is not zero | decision-table | L1 | automated | destroyed invocation whose command wrote no log artifact | inference runs | `readLog` recorded unavailable; scored by the no-log stratum model or abstained — NOT scored as `readLog=0` |
| E29 | Docs-first ordering counts context-manager retrieval (D5) | decision-table (tool × scope) | L1 | automated | 7 episodes, each `[first call, rg foo]`: `context_search` no scope; `context_get` `scope:"docs"`; `context_search` `scope:"git"`; `context_search` `scope:"lessons"`; `context_search` `scope:["docs","lessons"]`; `kb_search`; `context_get` `scope:"git"` | extractor runs | `kbBeforeGrep` = `kb-first`, `kb-first`, `grep-first`, `grep-first`, `kb-first`, `kb-first`, `grep-first` |
| E30 | `kbBeforeGrep` is total (D5) | EP | L1 | automated | episodes: only `rg foo`; only `context_search` (no scope); neither | extractor runs | `grep-first`; `kb-first`; `n/a` |
| E31 | Context-manager era split (D5) | BVA (boundary ±1 s) | L1 | automated | boundary constant set to fixture time T; sessions starting at T−1 s and T+1 s | extractor runs | rows `contextEra` = `pre-context-manager` / `post-context-manager`; report's `kbBeforeGrep` table has one column per `contextEra` |
| E32 | Cutover not yet landed (D5) | EP | L1 | automated | boundary constant unset; sessions across the whole fixture range | extractor runs | every row `contextEra = pre-context-manager` |
| E33 | Every manifest contributes arms (D6) | decision-table | L1 | automated | fixture `arms.json` {A: repo root, B: `.worktrees/ab-trimmed`}, `arms.calibration.json` {A: repo root}; sessions at `.worktrees/ab-trimmed` and at repo root | extractor runs | `arms:B` excluded from the default report; `arms.calibration:A+arms:A` kept in the default report (C4) |
| E34 | `.worktrees/ab-*` catch-all (D6) | EP + BVA (name prefix) | L1 | automated | sessions at `.worktrees/ab-cache-probe`, `.worktrees/ab-cache-probe/packages/kb`, `.worktrees/abc-x`, `.worktrees/os-ab-x`; no manifest names any | extractor runs | first two `unknown-arm`, excluded and counted in the report's harness count; last two `null` and included |
| E35 | Non-path arms reported, not matched (D6) | EP | L1 | automated | fixture `arms.thinking.json` {A: {model: "m1"}, B: {model: "m2"}} beside `arms.json` | extractor runs | no session tagged `arms.thinking:*`; report lists `arms.thinking:A`, `arms.thinking:B` as not cwd-matchable |
| E36 | SIM oracle run verdict is tri-state (D7) | decision-table (`isError` true / false / absent) | L1 | automated | session with three bash `npm test` calls whose results carry `isError:true`, `isError:false`, no `isError` | `extractSignals(file)` | `oracleRuns[].ok` = `false`, `true`, `null` |
| E37 | SIM: unknown verdict produces no oracle outcome (D7) | state-transition | L1 | automated | attempt predicting oracle `npm test` recorded at day 0 (no `redo`; inside the 30-day `MAX_AGE_MS` window, `run.ts`); one later in-project `npm test` run whose result has no `isError` | observation at day 2, then at day 31 | day 2 → `pending` (no outcome); day 31 → `inconclusive`, never `fixed` |
| E38 | SIM signal cache rebuilds after the fix (D7) | state-transition | L1 | automated | signal cache file at `version: 1` holding `ok: true` for a run whose result lacks `isError` | observation run | cache read as empty (version 2 expected); session file re-read; stored run `ok: null` |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Bounded cold-pass cost | threshold | L1 | automated | frozen fixture corpus incl. one deliberately large session, sized ≈ M (task 13.1) so the 2 × M bound is not trivially met | extractor run in a child process; `process.resourceUsage().maxRSS` ≤ `PEAK_RSS_BOUND_BYTES` (= 2 × M, M recorded by task 9.2a in design.md "Measured cold-pass budget") | single full run |
| P2 | Real-corpus cold pass | soak | — | manual-only | the live ~2,264 in-scope sessions (~1.2 GB), unavailable in CI | wall time + bytes scanned + peak RSS reported; peak RSS ≤ 2 × M (C1) | single full run, local |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Harness manifest required | fault-injection (abort) | L1 | automated | `arms.json` missing or unreadable | extractor runs | aborts with an explicit error; does NOT emit rows with every `harnessArm` unset |
| X2 | Malformed JSONL tolerated and counted | fault-injection (corrupt) | L1 | automated | session file with 3 unparseable lines among valid ones | extractor runs | valid events extracted; malformed count surfaced in the report; no crash |
| X3 | Text-free invariant under adversarial input | fault-injection (planted) | L1 | automated | fixture containing an `auth.json`-shaped token, a `/Users/...` absolute path, a file body, and a raw command string | extractor runs | none of those substrings appear in `steps.jsonl`, `episodes.jsonl`, or `report.md` — asserted by content scan, independent of the determinism hash |
| X4 | Emitter guard rejects free text | fault-injection (schema abuse) | L1 | automated | a row field assigned a long non-enum, non-hash string | emit is attempted | fails loudly; the row is not written and is not silently truncated |
| X5 | mtime churn is safe, not silent | fault-injection (VCS) | L1 | automated | fixture corpus whose mtimes are all reset (simulating `git pull` / `tar -x`) | incremental run | full re-extract occurs (wasteful but correct); no stale rows reused |
| X6 | Determinism under repeat | state-convergence | L1 | automated | frozen fixture corpus | extractor runs twice, and against a committed hash | both outputs hash identically and match the committed fixture hash |
| X7 | Every harness manifest must parse (D6) | fault-injection (corrupt) | L1 | automated | `arms.calibration.json` containing `{ "A": ` (truncated JSON) beside a valid `arms.json` | extractor runs | aborts with an error naming `arms.calibration.json`; no rows written |

### Behavioural inference

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| B4 | Behavioural inference: an imprecise cell suppresses the channel (C2) | BVA (Wilson half-width around 0.15) | L1 | automated | three cells with outer-split behavioural `red` predictions: TP/n = 8/8 (half-width ≈ 0.1622), 9/9 (≈ 0.1496), 0/0 | inference applied | 8/8 cell: suppressed, no behavioural labels emitted in it; 9/9 cell: labels emitted; 0/0 cell: suppressed; half-width computed with z = 1.96 matches the fixture's expected values to 4 dp |
| B5 | Behavioural inference: suppression is per cell, not global (C2) | decision-table (stratum × era) | L1 | automated | cell (log, pre-fix) at 9/9 and cell (no-log, post-fix) at 9/18 (half-width ≈ 0.2097) | inference applied | destroyed invocations in the (log, pre-fix) cell receive behavioural `red` where predicted; none in the (no-log, post-fix) cell; report lists both cells with n, p̂, half-width and the suppressed marker on the second only |

### Reporting / methodology

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| R1 | Report states its own limits | EP | L1 | automated | any run whose report contains a correlation section | report generated | the confounding disclaimer is present in the same document and `scripts/ab-context` is named; a report with a correlation and no disclaimer fails the test |
| R2 | Suppression distinguishable from no-signal | decision-table | L1 | automated | behavioural cell with outer-split precision 8/8 (Wilson half-width ≈ 0.162) | report generated | the cell reads "suppressed (Wilson half-width ≥ 0.15)" with n = 8, p̂ = 1.00 and its half-width, never "no signal" |
| R3 | Detector accuracy published | EP | L1 | automated | hand-labelled sample of command strings committed as a fixture | report generated | precision and recall for the test-invocation detector appear in the report |
| R4 | Reconciliation against planning baseline | EP | L1 | automated | the frozen fixture corpus | report generated | a table compares the contaminated detector's counts against the corrected detector's; a run failing to reproduce the ~5.2× gap on the fixture fails the check |
| R5 | Report is decision-useful to a human | judgment | — | manual-only | the real-corpus report | a human reads it looking for a doctrine feature worth an ab-context arm | [judgment: "does this surface a candidate worth testing" — no automatable observable] |

---

## Coverage summary

- Requirements covered: 22/22 session-step-table requirements (incl. "Docs-first ordering counts context-manager retrieval" E29–E30, "Context-manager era is recorded" E31–E32) plus self-improvement-observation "Oracle outcome" (E36–E38) have at least one scenario
- Scenarios by class: edge 38 · perf 2 · error 7 · behavioural 2 · reporting 5
- Scenarios by level: L1 52 · L2 0 · L3 0 · — 2
- Scenarios by disposition: automated 52 · manual-only 2

No L2/L3 rows: this change ships a library module and a CLI flag with no rendered UI
and no cross-OS install surface. Routing a scenario to `qa/` or Playwright here would be
level-inflation, not coverage.

## New infra needed

- **A frozen fixture corpus committed to the repository.** E20/E23/X6/P1/R4 all require a
  session corpus that does not change between runs; the live `~/.pi/agent/sessions`
  directory grows daily and cannot produce a stable hash. This does not exist today and is
  a prerequisite for the determinism contract, not an optional convenience.
- **A hand-labelled command-string sample** (R3) for scoring the test-invocation detector.
