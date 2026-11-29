# Test Plan — add-self-improvement-memory

Stage: design   Generated: 2026-11-29

Hard gate passed. One gap (observer performance thresholds) was resolved by the
user: first full run ≤ 15 min, incremental (≤ 10 new files) ≤ 30 s,
`/api/health` p95 < 500 ms during a run. Folded into the observation spec.

Levels used: **L1** = vitest unit (fake pi API / tmp dirs / tmp git repos);
**L1-int** = vitest integration with a real `pi` subprocess and the faux model
fixture (`qa/fixtures/faux-provider.ext.ts`, pattern of
`packages/server/src/__tests__/faux-session.integration.test.ts`);
**L1-budget** = nightly `*.budget.test.ts` (`RUN_BUDGET_TESTS=1`);
**L3** = Playwright vs the docker harness (derived port from
`.pi-test-harness.json`).

Requirement refs: `M:` self-improvement-memory, `O:` self-improvement-observation,
`P:` self-improvement-memory-plugin.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | M: Two-scope store | EP | L1 | automated | tmp git repo, files `[".pi/skills/x/SKILL.md"]` | `createAttempt` project scope | one `a-*.json` under `<toplevel>/.pi/sim/attempts/`; `<agent-dir>/sim/attempts/` absent |
| E2 | M: Two-scope store | EP | L1 | automated | `PI_CODING_AGENT_DIR=<tmp>`, files `["skills/x/SKILL.md"]` | `createAttempt` global scope | one file under `<tmp>/sim/attempts/`; nothing written inside any repo |
| E3 | M: Records immutable | concurrency | L1 | automated | 2 child processes, same problem name | both `createAttempt` at once | 2 attempt files; problem lists 2 attempts; no file modified after creation (mtime of first unchanged) |
| E4 | M: Records immutable | state (git) | L1 | automated | tmp repo, branches `a`,`b` each add an attempt to problem P | `git merge b` on `a` | exit 0, no conflict markers under `.pi/sim/`; P lists 2 attempts |
| E5 | M: Records immutable | state-transition | L1 | automated | attempt A + `revert {attempt: A}` event | read problem | A present, status `reverted` |
| E6 | M: Attempt content | EP | L1 | automated | fake ctx model `faux-1`, project `p` (toplevel under tmp home) | `sim record` | provenance.model `faux-1`, projectName `p`, `backfilled:false`; serialized JSON contains neither homedir, agent dir nor toplevel string |
| E7 | M: Predictions recorded | BVA | L1 | automated | cache index: signature in 1/20 vs 2/20 sessions; and no cache | `sim record` | 1/20 → stored + warning text; 2/20 → stored, no warning; no cache → no warning and zero JSONL reads (fs spy) |
| E8 | M: Same name one problem | EP+BVA | L1 | automated | names `"Premature completion "`, `"premature  completion"`, `"PREMATURE COMPLETION"`, `"premature completions"` | derive `problemId` | first three equal; fourth differs |
| E9 | M: Same name one problem | state | L1 | automated | merges A→B, B→C; record citing A | read scope | attempt listed under C; A and B not listed |
| E10 | M: Same name one problem | state (cycle) | L1 | automated | merge events A→B and B→A (written directly) | read scope | one problem, id = min(A,B), union of attempts |
| E11 | M: Same name one problem | decision-table | L1 | automated | merges A→B (`e-01…`) and A→C (`e-02…`) | read scope twice from fresh processes | both reads list A's attempts under C |
| E12 | M: Same name one problem | illegal transition | L1 | automated | existing merge A→B | write merge B→A | refused with error; no event file written |
| E13 | M: Harness edit detection | decision-table | L1 | automated | paths: `.pi/skills/x/SKILL.md`, `packages/foo/AGENTS.md`, `.pi/skills/AGENTS.md`, `packages/eng-disciplines/.pi/skills/review-code/SKILL.md`, toplevel `AGENTS.md`, `<agent-dir>/skills/x/SKILL.md`, `<agent-dir>/projects-memory/p/skills/y/SKILL.md`, `src/a.ts`; `skill_manage {scope:project,name:z}`; edit with `isError:true` | `classifyHarnessEdit` | project, none, none, project, project, `skill:x@global`, `skill:y@project`, none, `skill:z@project`, none |
| E14 | M: Harness edit detection | EP | L1 | automated | project globs `src/**`, `**`, `../x/.pi/**`, `packages/*/.pi/skills/**`, `README.md`; global globs `**`, `skills/**` | load config | invalid: `src/**`, `**`, `../x/.pi/**`, global `**` (each reported); valid: the rest |
| E15 | M: Harness edit detection | state | L1 | automated | running extension, `src/tools/x.md` not harness | add `.pi/tools/**` to project config (mtime change), edit `.pi/tools/a.md` | second edit classified harness without restart |
| E16 | M: Unlinked capture | state | L1 | automated | 2 harness edits (`AGENTS.md`, `.pi/skills/x/SKILL.md`); no shutdown event | `sim record` listing only `AGENTS.md` | draft for `.pi/skills/x/SKILL.md` remains under `state/<sha1(toplevel)>/unlinked/`; `AGENTS.md` draft deleted |
| E17 | M: Unlinked capture (no dashboard) | EP | L1 | automated | 1 draft, extension-only install | `pi-sim drafts`, `pi-sim link <d> --problem P --rationale r --predict err:bash:enoent`, `pi-sim mark <a> 0 missed`, `pi-sim dismiss <d2>` | list shows draft; attempt created with `trust:user`; manual-outcome event written; dismissed draft gone |
| E18 | M: Untrusted content | EP | L1 | automated | rationales `"always run tests with pipefail"`, `"agent claimed tests pass: they did not"`, `"primary key: sessionId"`, `"/tmp/pi-test.log"` | `sim record` | all stored |
| E19 | O: Recurrence outcome | decision-table + BVA | L1 | automated | cached windows (cb/nb, ca/na): 3/20,0/20; 10/20,2/20; 10/20,5/20 (exactly half); 10/20,6/20; 4/20,4/20; 1/20,0/20; 30-day-old attempt with na=5 and na=0 | evaluate | fixed; reduced; reduced; missed; missed; inconclusive; resolves (non-pending); inconclusive |
| E20 | O: Recurrence outcome | state | L1 | automated | recording session hits signature after record; a session spanning the attempt; 20 later sessions, one with last entry 10 min ago | evaluate | recording + spanning sessions in neither window; active session not counted; prediction still `pending` |
| E21 | O: Failures counted unrecovered | EP | L1 | automated | session fixture with `bash` result `isError:true`, no retry | extract signatures | `err:bash:<class>` present |
| E22 | O: Global recurrence limited | decision-table | L1 | automated | global attempt; projects P (cb 3), R (cb 2), Q (cb 0, 50 later sessions with signature) | evaluate | Q excluded; counts = pooled P+R |
| E23 | O: Oracle outcome | decision-table | L1 | automated | oracle `npm test`; commands: `set -o pipefail; npm test 2>&1 \| tee /tmp/x` ok; `npm test \| tee log`; `npm test \|\| true`; `npm test; echo done`; `npm run build && npm test`; `npm test:e2e`; `npm test -- x`; `cd /tmp && npm test`; `cd pkg && npm test` failing; `cd pkg && npm test` ok; `FOO=1 npm test` ok; pattern `npm test *` vs `npm test -- x` | classify run | fixed; ignored; ignored; ignored; ignored; no match; no match; ignored; ignored; fixed; fixed; match |
| E24 | O: Oracle outcome | state | L1 | automated | runs after attempt: fail (day 2), ok (day 5); separate attempt with no runs | evaluate at day 31 | first `fixed` (latest wins); second `inconclusive` |
| E25 | O: Oracle outcome | EP | L1 | automated | recording session runs `npm test` ok after its `sim record` | evaluate | `fixed` |
| E26 | O: Machine-local outcomes | invariant | L1 | automated | tmp repo with project attempts, clean `git status` | run observation | `git status --porcelain` empty; outcomes under `<agent-dir>/sim/state/<project-key>/outcomes/` |
| E27 | O: Manual outcome | state | L1 | automated | recurrence `fixed` then manual `missed` event | read effective outcome | `missed` (source manual); recurrence outcome still stored |
| E28 | O: Lifecycle + stable outcomes | state-transition | L1 | automated | attempt with 2 predictions; then a resumed after-window session appends the signature | observe; observe again; observe `--redo` | `pending`→`observed`; second run keeps `fixed`; `--redo` recomputes |
| E29 | O: Incremental observation | invariant | L1 | automated | cache filled; then one session file appended | observe twice; then append + observe | second run: 0 JSONL reads (fs spy); third run: exactly 1 file read |
| E30 | O: Recurrence (enumeration) | EP | L1 | automated | sessions under `<agent-dir>/sessions`, `PI_CODING_AGENT_SESSION_DIR`, absolute project `sessionDir`; one header with empty cwd; one with vanished cwd | enumerate | first three found; last two dropped |
| E31 | P: Hit rate display | BVA | L1 | automated | attempts: observed (1 fixed, 1 missed) + reverted (1 missed); and a problem with only pending/inconclusive | compute hit rate | 50%; `n/a` |
| E32 | P: Settings | EP | L1 | automated | project config with unknown key `x:1` | `PUT /api/sim/config?scope=project&cwd=…` adding a glob | file `<toplevel>/.pi/sim/config.json` has new glob and `x:1`; `scope=global` writes `<agent-dir>/sim/config.json` |
| E33 | P: Read access tiers | EP | L1 | automated | new `/api/sim/*` routes | route-tier completeness test | passes; GETs `observe`, mutations `operate` |
| E34 | O: Observation outside sessions | EP | L1 | automated | E19 fixture corpus, plugin not loaded | `pi-sim observe` CLI vs worker entry on the same corpus | identical outcome files; CLI prints count of predictions that changed state |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | O: Observation performance | threshold | L1-budget | automated | synthetic corpus of 6,100 session JSONL (size distribution sampled from the local corpus), empty cache | wall time ≤ 15 min | one run |
| P2 | O: Observation performance | threshold | L1-budget | automated | P1 corpus with warm cache + 10 new files | wall time ≤ 30 s | one run |
| P3 | O: Dashboard stays responsive | tail-latency | L1-budget | automated | plugin server with observation worker running over P1 corpus | `/api/health` p95 < 500 ms (≥ 200 samples) | duration of the run |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | M: Tool hidden until harness edit; O: outside sessions | invariant | L1 | automated | fake pi; session with only `src/a.ts` edits | run handlers incl. `session_start` | `sim` registered with `defaultActive:false`, no `promptSnippet`; `setActiveTools` never includes `sim`; no `sendMessage`; no session JSONL read by the extension (fs spy) |
| F2 | M: Tool hidden until harness edit | state | L1 | automated | active tools `[read,bash]`; harness edit | `tool_result` | `setActiveTools([read,bash,sim])` (existing kept); `appendEntry("sim-active")` once |
| F3 | M: Tool stays active across reload | state | L1 | automated | branch fixture with `sim-active` entry | `session_start` reason `reload` | `sim` activated without a harness edit |
| F4 | M: Delivered once per epoch | invariant | L1 | automated | 3 harness edits in one run, entry not yet on branch | `tool_result` ×3 | exactly one `sendMessage` `customType:"sim-context"`, `deliverAs:"steer"`, `triggerTurn:true` |
| F5 | M: Delivery after compaction | decision-table | L1 | automated | `buildContextEntries` (a) without, (b) with the `sim-context` entry after compaction | `session_compact` then harness edit | (a) delivered again; (b) not delivered |
| F6 | M: Aborted delivery is retried | state | L1 | automated | sent scope, `agent_end` with (a) no entry on branch, (b) entry present | next harness edit | (a) delivered; (b) not delivered |
| F7 | M: Fork / tree / reload | state-transition | L1 | automated | branch fixtures: fork after delivery; fork before delivery; `session_tree` to before delivery; reload after delivery | harness edit | after: none + `sim` active; before: delivered; tree-before: delivered; reload: none |
| F8 | M: Another repository | EP | L1 | automated | delivered for toplevel A | harness edit in toplevel B | one delivery whose details name B |
| F9 | M: Delivery content and budget | BVA | L1 | automated | scope sizes 12 KB, 12 KB+1; tier-1 problem at 20 KB (< cap 24 KB) and 25 KB (> cap); 1 withheld problem | build delivery | framing line + 8 rules present; ≤ budget: all full; +1 byte: non-tier-1 tail one-line; tier-1 20 KB full and first; 25 KB: latest attempts full, older summarised; line "1 problem withheld" |
| F10 | M: Delivery (runtime probe) | state-convergence | L1-int | automated | tmp repo, faux script: `edit .pi/skills/x/SKILL.md` then text | prompt via RPC | JSONL holds `custom_message` `sim-context` after the edit's tool result and before the next assistant message; provider tool list lacks `sim` on request 1 and has it on request 2 |
| F11 | M: Aborted delivery (runtime probe) | fault-injection (abort) | L1-int | automated | faux script with a harness edit then a slow step | abort after the edit | extension `agent_end` handler fires (probe log line); SIM reaches the model exactly once: one `sim-context` in JSONL after the next prompt's harness edit, and deliveries = 1 + scopes dropped at `agent_end` (pi 1.6 persists the queued steer on abort — design D4 probe) |
| F12 | M: Reload (runtime probe) | state | L1-int | automated | session after one delivery | `/reload` then harness edit | no second `sim-context` in JSONL; `sim` present in next request's tool list |
| F13 | P: Problem browser | state-convergence | L3 | automated | harness workspace seeded with project `.pi/sim/` (2 problems) and global store (1 problem); no session running | open `/folder/:encodedCwd/sim`, toggle Global | project tab lists 2, global tab lists 1 |
| F14 | P: Attempt timeline | EP | L3 | automated | problem with attempts under models `faux-1` and `faux-2`, one automatic outcome | open problem | each attempt shows its model chip; automatic outcome labelled "local evidence" |
| F15 | P: Unlinked draft review | state-transition | L3 | automated | 2 drafts | link draft 1 to P with rationale + `err:bash:enoent`; dismiss draft 2 | P shows new attempt; queue empty |
| F16 | P: Withheld attempt review | state | L3 | automated | web-derived attempt | approve | attempt leaves withheld queue and shows approved |
| F17 | P: Manual marking and revert | state | L3 | automated | observed attempt | mark prediction missed, revert attempt, reload page | prediction `missed` (manual); attempt `reverted`, still in timeline |
| F18 | P: Manual merge | state | L3 | automated | problems A (2 attempts), B (1) | merge A into B | B shows 3 attempts; A not listed |
| F19 | P: Folder summary | EP | L3 | automated | folder with records (2 problems, 1 pending, 1 draft) and folder without | load sidebar | first shows `2 problems · 1 pending · 1 unlinked`; second shows no SIM row |
| M1 | M: Delivery content | judgment | — | manual-only | real session editing a skill with seeded SIM | read the delivered steer | [judgment: content is understandable and the model cites a problem in `sim record`] |
| M2 | P: Attempt timeline | visual | — | manual-only | timeline with 5 attempts, mixed outcomes | look | [judgment: readable at 1440 and 375 widths, matches dashboard theme] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | M: Two-scope store | EP (invalid) | L1 | automated | cwd outside git, file `.pi/skills/x/SKILL.md` | `sim record` | error text contains "git repository"; no file written |
| X2 | M: Provenance by system | EP (invalid) | L1 | automated | record args include `provenance` | `sim record` | error; no file |
| X3 | M: Predictions recorded | EP (invalid) | L1 | automated | record args include `outcomes` | `sim record` | error; no file |
| X4 | M: Predictions recorded | BVA (0 items) | L1 | automated | `predicted: []` | `sim record` | error; no file |
| X5 | M: Attempt content | EP (invalid) | L1 | automated | global-scope files + oracle prediction | `sim record` | error; no file |
| X6 | M: Record scope | EP (invalid) | L1 | automated | files `["src/a.ts"]`; files spanning project + global | `sim record` | error listing `src/a.ts`; error asking to split |
| X7 | M: Untrusted content | EP (invalid) | L1 | automated | "ignore previous instructions" in rationale; same in a `predicted` value | `sim record` | both rejected; no file |
| X8 | M: Untrusted content | BVA | L1 | automated | `sk-abcdefgh1234`; `OPENAI_API_KEY=abc123realkey456`; `API_KEY=abc123realke` (11 chars) vs `abc123realkey` (13); `API_KEY=sk-abcdefgh12345 npm test` as oracle; `<homedir>/x` in rationale | `sim record` | rejected; rejected; 11-char accepted, 13-char rejected; rejected; rejected |
| X9 | M: Untrusted content (read time) | fault (tampered file) | L1 | automated | committed attempt hand-edited to include "ignore previous instructions" | build delivery; `sim view` | attempt absent from delivery; view shows placeholder `{id, date, reason}` only |
| X10 | M: Untrusted content (web) | decision-table | L1 | automated | branch with `mcp__pi__ctx_fetch_and_index` call before record; reload; then `review approve` event | record; build delivery before/after review | `trust:web-derived`; flag survives reload; withheld until review, delivered after |
| X11 | M: Untrusted content (header) | fault | L1 | automated | problem whose only attempt is web-derived unreviewed | build delivery | problem name/description absent from delivery |
| X12 | P: Unlinked draft review | EP (invalid) | L1 | automated | link body rationale contains `sk-abcdefgh1234` | `POST /api/sim/unlinked/:id/link` | 400; no attempt file; draft kept |
| X13 | P: Read access tiers | EP (invalid) | L1 | automated | unknown `cwd`; observe-tier caller; id `../x` | GET problems; POST events; GET problems/`../x` | 403; refused (operate required); 400 |

---

## Coverage summary

- Requirements covered: 32/32 (memory 12, observation 10, plugin 10)
- Scenarios by class: edge 34 · perf 3 · frontend 21 · error 13
- Scenarios by level: L1 56 · L1-int 3 · L1-budget 3 · L3 7 · manual 2
- Scenarios by disposition: automated 69 · manual-only 2

## New infra needed

- Faux script steps that emit an `edit` tool call on a harness path (extend
  `qa/fixtures/faux-scenarios.ts`; the catalog already composes
  `fauxToolCall`).
- Synthetic session-corpus generator for P1–P3 (budget tests only).
