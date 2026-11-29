# Tasks

Test tasks reference `test-plan.md` rows. Exemplars name the nearest existing
test to copy harness glue from.

## 1. Runtime probes — verify pi behaviour the design relies on (STOP and revise design.md if any probe fails)

- [ ] 1.1 Add faux scenarios to `qa/fixtures/faux-scenarios.ts` that emit an `edit` tool call on `.pi/skills/x/SKILL.md` (and a slow step for abort); verify the catalog test still passes
- [ ] 1.2 Probe steer persistence: a throwaway probe extension sends `sendMessage({customType:"probe"}, {deliverAs:"steer", triggerTurn:true})` from `tool_result`; assert in the JSONL that the `custom_message` lands after the tool result and before the next assistant message, and is absent at that turn's `turn_end` but present at `agent_end` (exemplar `packages/server/src/__tests__/faux-session.integration.test.ts`); record the result in design.md D4
- [ ] 1.3 Probe abort: with the probe extension, abort a run after the steer was queued; assert `agent_end` fires and whether the queued steer is persisted or discarded (same exemplar); record in design.md D4
- [ ] 1.4 Probe tool exposure: register a tool with `defaultActive:false` and no `promptSnippet`; assert it is absent from the faux provider's request tool list until `setActiveTools` adds it, and absent from the system prompt (same exemplar); record in design.md D5
- [ ] 1.5 Probe branch state: `appendEntry("probe-active")` survives `/reload` and is visible via `getBranch()`; `session_tree` fires on `/tree` navigation (same exemplar); record in design.md D4

## 2. Scaffolding and shared prerequisites

- [ ] 2.1 Create `packages/sim-extension` (`pi.extensions: ["src/extension.ts"]`, `./core` export, `bin.pi-sim`, tsconfig, vitest.config.ts mirroring `packages/kb-extension`) and `packages/sim-plugin` (pi-dashboard-plugin manifest id `sim`, claims `shell-overlay-route` `/folder/:encodedCwd/sim`, `settings-section`, `sidebar-folder-section`, mirroring `packages/kb-plugin`); verify `pnpm install` succeeds and both vitest projects run
- [ ] 2.2 Add `AGENTS.md` (DOX table) and `README.md` to both packages; verify `kb dox lint` reports no missing rows for them
- [ ] 2.3 Extract the token-shaped and assignment regexes of `packages/memory-eval/src/scrub.ts` into `packages/shared/src/secret-patterns.ts`; `scrub.ts` builds `SCRUB_RULES` from it; verify `scrubRulesFingerprint()` is unchanged and memory-eval tests pass (exemplar `packages/memory-eval/src/__tests__/judge.test.ts`)
- [ ] 2.4 Export `errorClass` from `packages/session-distiller/src/signals.ts`; verify session-distiller tests pass unchanged

## 3. Core store and problems (self-improvement-memory)

- [ ] 3.1 Test first, then implement `src/core/store.ts` scope roots: project attempt lands under `<toplevel>/.pi/sim/attempts/`, global stays empty (test-plan #E1); `PI_CODING_AGENT_DIR=<tmp>` global attempt lands under `<tmp>/sim/attempts/` (test-plan #E2) — exemplar `packages/shared/src/platform/__tests__/git-checkout-roots.test.ts` (tmp git repos)
- [ ] 3.2 Test: 2 child processes record to the same problem at once → 2 files, first file's mtime unchanged (test-plan #E3); exemplar `packages/session-distiller/src/__tests__/cluster.test.ts`
- [ ] 3.3 Test: branches `a` and `b` each add an attempt to P, `git merge b` → exit 0, no conflict under `.pi/sim/`, P lists 2 (test-plan #E4); exemplar `git-checkout-roots.test.ts`
- [ ] 3.4 Test: revert event → attempt readable with status `reverted` (test-plan #E5); exemplar `cluster.test.ts`
- [ ] 3.5 Test: `problemId` for `"Premature completion "`, `"premature  completion"`, `"PREMATURE COMPLETION"` equal, `"premature completions"` differs (test-plan #E8); exemplar `cluster.test.ts`
- [ ] 3.6 Test: merges A→B→C, record citing A → listed under C only (test-plan #E9); merges A↔B → one problem id min(A,B) with union (test-plan #E10); A→B (`e-01`) and A→C (`e-02`) → two fresh reads both list under C (test-plan #E11); merge B→A over existing A→B refused, no file (test-plan #E12); implement merge resolution; exemplar `cluster.test.ts`
- [ ] 3.7 Run `doubt-driven-review` on the implemented on-disk format before any other package reads it; verify no open blocker

## 4. Harness classification, config and the `sim` tool

- [ ] 4.1 Test: decision table of 10 inputs from test-plan #E13 → project / none / none / project / project / `skill:x@global` / `skill:y@project` / none / `skill:z@project` / none; implement `classifyHarnessEdit` + path normalisation — exemplar `packages/kb-extension/src/__tests__/guard.test.ts`
- [ ] 4.2 Test: project globs `src/**`, `**`, `../x/.pi/**` and global `**` reported invalid; `packages/*/.pi/skills/**`, `README.md`, global `skills/**` valid (test-plan #E14); implement config loading — exemplar `guard.test.ts`
- [ ] 4.3 Test: add `.pi/tools/**` to project config while the extension runs, then edit `.pi/tools/a.md` → classified harness without restart (test-plan #E15); exemplar `packages/kb-extension/src/__tests__/kb-get-tool.test.ts` (fake pi handlers)
- [ ] 4.4 Test: `sim record` in fake ctx (model `faux-1`, project `p`) → provenance model/project set, `backfilled:false`, no homedir/agent-dir/toplevel string in JSON (test-plan #E6); implement `createAttempt()` + `sim` tool `record`/`view` — exemplar `kb-get-tool.test.ts`
- [ ] 4.5 Test: signature in 1/20 cached sessions → stored with warning; 2/20 → no warning; no cache → no warning and zero JSONL reads (test-plan #E7); exemplar `kb-get-tool.test.ts`
- [ ] 4.6 Test: invalid records fail with no file — outside git (error mentions "git repository", test-plan #X1); with `provenance` (test-plan #X2); with `outcomes` (test-plan #X3); `predicted: []` (test-plan #X4); global scope + oracle (test-plan #X5); `src/a.ts` listed, and files spanning both scopes (test-plan #X6) — exemplar `kb-get-tool.test.ts`
- [ ] 4.7 Test: rationale and `predicted` value containing "ignore previous instructions" rejected (test-plan #X7); `sk-abcdefgh1234`, `OPENAI_API_KEY=abc123realkey456`, 13-char assignment, `API_KEY=sk-abcdefgh12345 npm test` oracle and `<homedir>/x` rejected, 11-char assignment accepted (test-plan #X8); "always run tests with pipefail", "agent claimed tests pass: they did not", "primary key: sessionId", "/tmp/pi-test.log" accepted (test-plan #E18); implement the D8 write-time screen on `packages/shared/src/secret-patterns.ts` — exemplar `packages/memory-eval/src/__tests__/judge.test.ts`
- [ ] 4.8 Update both packages' `AGENTS.md` rows for the new files; verify `kb dox lint` is clean for them

## 5. Delivery, activation and unlinked capture

- [ ] 5.1 Test (fake pi): session with only `src/a.ts` edits incl. `session_start` → `sim` registered `defaultActive:false` without `promptSnippet`, never activated, no `sendMessage`, no session JSONL read (test-plan #F1); implement registration — exemplar `packages/kb-extension/src/__tests__/kb-get-tool.test.ts`
- [ ] 5.2 Test: active `[read,bash]` + harness edit → `setActiveTools([read,bash,sim])` and one `appendEntry("sim-active")` (test-plan #F2); branch with `sim-active` + `session_start` reason `reload` → activated (test-plan #F3); implement — exemplar `kb-get-tool.test.ts`
- [ ] 5.3 Test: 3 harness edits in one run → exactly one `sendMessage` `sim-context`, `deliverAs:"steer"`, `triggerTurn:true` (test-plan #F4); compaction without vs with the entry kept → delivered vs not (test-plan #F5); `agent_end` with entry absent vs present → next edit delivers vs not (test-plan #F6); implement the D4 derivation — exemplar `kb-get-tool.test.ts`
- [ ] 5.4 Test with branch fixtures: fork after delivery → none + `sim` active; fork before → delivered; `session_tree` to before → delivered; reload after → none (test-plan #F7); delivered for toplevel A, edit in B → one delivery naming B (test-plan #F8) — exemplar `kb-get-tool.test.ts`
- [ ] 5.5 Test: budgets 12 KB vs 12 KB+1, tier-1 problem at 20 KB and 25 KB (cap 24 KB), one withheld problem → framing + 8 rules, full/one-line/summarised as in test-plan #F9; implement the delivery builder — exemplar `packages/kb-extension/src/__tests__/doctrine-content.test.ts`
- [ ] 5.6 Test: tampered committed attempt with "ignore previous instructions" → absent from delivery, `sim view` shows `{id, date, reason}` only (test-plan #X9); branch with `mcp__pi__ctx_fetch_and_index` before record → `trust:web-derived`, survives reload, withheld until a `review approve` event (test-plan #X10); problem with only a web-derived attempt → no name/description delivered (test-plan #X11) — exemplar `kb-get-tool.test.ts`
- [ ] 5.7 Test: edits to `AGENTS.md` and `.pi/skills/x/SKILL.md` with no shutdown, record listing only `AGENTS.md` → only the skill draft remains under `state/<sha1(toplevel)>/unlinked/` (test-plan #E16); implement draft capture — exemplar `kb-get-tool.test.ts`
- [ ] 5.8 Integration: tmp repo, faux edit of `.pi/skills/x/SKILL.md` → JSONL `sim-context` after the tool result and before the next assistant message; `sim` absent from request 1 tools, present in request 2 (test-plan #F10) — exemplar `packages/server/src/__tests__/faux-session.integration.test.ts`
- [ ] 5.9 Integration: abort after a harness edit → probe log shows `agent_end`; next prompt's harness edit delivers `sim-context` (test-plan #F11) — same exemplar
- [ ] 5.10 Integration: after one delivery, `/reload` then harness edit → no second `sim-context`; `sim` in next request's tools (test-plan #F12) — same exemplar
- [ ] 5.11 `npm run reload` a live session with the extension, edit a scratch skill, and confirm one steer and one draft; then judge the delivered steer by hand (test-plan: manual-only, #M1)

## 6. Observation (self-improvement-observation)

- [ ] 6.1 Test: session fixture with `bash` `isError:true` and no retry → `err:bash:<class>` extracted (test-plan #E21); implement signature extraction on `readSession`/`pairToolCalls` — exemplar `packages/session-distiller/src/__tests__/signals.test.ts`
- [ ] 6.2 Test: sessions under `<agent-dir>/sessions`, `PI_CODING_AGENT_SESSION_DIR` and an absolute project `sessionDir` found; empty-cwd and vanished-cwd sessions dropped (test-plan #E30); implement enumeration — exemplar `packages/session-distiller/src/__tests__/watermark.test.ts`
- [ ] 6.3 Test: windows (3/20,0/20)→fixed; (10/20,2/20)→reduced; (10/20,5/20)→reduced; (10/20,6/20)→missed; (4/20,4/20)→missed; (1/20,0/20)→inconclusive; 30-day attempt with na=5 resolves, na=0 → inconclusive (test-plan #E19); implement the recurrence table — exemplar `packages/session-distiller/src/__tests__/cluster.test.ts`
- [ ] 6.4 Test: recording and spanning sessions in neither window; session with last entry 10 min ago not counted; prediction stays pending (test-plan #E20) — exemplar `cluster.test.ts`
- [ ] 6.5 Test: global attempt over projects P (cb 3), R (cb 2), Q (cb 0, 50 later hits) → Q excluded, pooled P+R counts (test-plan #E22) — exemplar `cluster.test.ts`
- [ ] 6.6 Test: the 12-command oracle table in test-plan #E23 yields fixed / ignored ×4 / no match ×2 / ignored ×2 / fixed / fixed / match; implement the oracle parser — exemplar `packages/kb-extension/src/__tests__/guard.test.ts`
- [ ] 6.7 Test: fail (day 2) then ok (day 5) → `fixed`; no run by day 31 → `inconclusive` (test-plan #E24); recording session's own later `npm test` ok → `fixed` (test-plan #E25) — exemplar `cluster.test.ts`
- [ ] 6.8 Test: observation over project attempts leaves `git status --porcelain` empty and writes outcomes under `<agent-dir>/sim/state/<project-key>/outcomes/` (test-plan #E26) — exemplar `packages/shared/src/platform/__tests__/git-checkout-roots.test.ts`
- [ ] 6.9 Test: recurrence `fixed` + manual `missed` → effective `missed`, both stored (test-plan #E27); two predictions resolve → `observed`, resumed after-window session does not change a frozen `fixed`, `--redo` recomputes (test-plan #E28) — exemplar `cluster.test.ts`
- [ ] 6.10 Test: second run with no changes reads 0 JSONL files; after one append, exactly 1 (test-plan #E29); implement the signal cache — exemplar `packages/session-distiller/src/__tests__/watermark.test.ts`
- [ ] 6.11 Test: `pi-sim observe` and the worker entry produce identical outcome files on the same corpus; CLI prints the changed count (test-plan #E34); implement the CLI and worker entry — exemplar `packages/session-distiller/src/__tests__/main.test.ts`
- [ ] 6.12 Test: `pi-sim drafts`, `link` (creates `trust:user` attempt), `mark`, `dismiss` on an extension-only install (test-plan #E17) — exemplar `main.test.ts`
- [ ] 6.13 Measure `errorClass` stability across pi versions on the local corpus (design Open Question); record the result in design.md
- [ ] 6.14 Budget test: synthetic 6,100-file corpus (sizes sampled from the local corpus), empty cache → full run ≤ 15 min (test-plan #P1); warm cache + 10 new files ≤ 30 s (test-plan #P2) — exemplar `packages/kb-plugin/src/server/__tests__/kb-search-perf.budget.test.ts`

## 7. Plugin server

- [ ] 7.1 Test: link body with `sk-abcdefgh1234` → 400, no attempt, draft kept (test-plan #X12); unknown `cwd` → 403, observe-tier POST events refused, id `../x` → 400 (test-plan #X13); implement routes with `admissionAllows` and the id grammar — exemplar `packages/kb-plugin/src/server/__tests__/kb-routes-admission.test.ts`
- [ ] 7.2 Test: `PUT /api/sim/config?scope=project` adds a glob and keeps unknown key `x:1` in `<toplevel>/.pi/sim/config.json`; `scope=global` writes `<agent-dir>/sim/config.json` (test-plan #E32) — exemplar `packages/kb-plugin/src/server/__tests__/kb-routes.test.ts`
- [ ] 7.3 Add `/api/sim/*` to `ROUTE_TIERS`; test GETs `observe`, mutations `operate`, completeness passes (test-plan #E33) — exemplar `packages/server/src/identity/__tests__/http-road-classification.test.ts`
- [ ] 7.4 Implement the observation worker job (hourly, cancellable, progress) in the plugin server; budget test: `/api/health` p95 < 500 ms over ≥ 200 samples during a P1-corpus run (test-plan #P3) — exemplar `packages/kb-plugin/src/server/__tests__/reindex-runner.test.ts`
- [ ] 7.5 Update `packages/sim-plugin/AGENTS.md` rows; verify `kb dox lint` is clean

## 8. Plugin client (self-improvement-memory-plugin)

- [ ] 8.1 Build a live-component mock of problem list, attempt timeline and review queues via the `frontend-mockup-loop-dashboard` skill; get user sign-off before implementing components
- [ ] 8.2 Test: hit rate 1 fixed + 1 missed + reverted missed → 50%; only pending/inconclusive → `n/a` (test-plan #E31); implement — exemplar `packages/kb-plugin/src/client/__tests__/FolderKbSection.test.tsx`
- [ ] 8.3 Implement the folder overlay (Project/Global toggle, timeline, queues, Settings tab), the `settings-section` and the sidebar row; component tests for each, exemplar `packages/kb-plugin/src/client/__tests__/KbSettings.test.tsx`
- [ ] 8.4 E2E: harness workspace seeded with 2 project problems and 1 global, no session → project tab lists 2, global tab lists 1 (test-plan #F13) — exemplar `tests/e2e/kb-folder-slot.spec.ts`
- [ ] 8.5 E2E: attempts under models `faux-1` and `faux-2` show their own model chips; automatic outcome labelled "local evidence" (test-plan #F14) — exemplar `tests/e2e/skill-atlas.spec.ts`
- [ ] 8.6 E2E: link draft 1 to P with rationale + `err:bash:enoent`, dismiss draft 2 → P shows the attempt, queue empty (test-plan #F15) — exemplar `tests/e2e/skill-atlas.spec.ts`
- [ ] 8.7 E2E: approve a web-derived attempt → leaves withheld queue, shows approved (test-plan #F16) — exemplar `tests/e2e/skill-atlas.spec.ts`
- [ ] 8.8 E2E: mark prediction missed, revert attempt, reload → `missed` (manual) and `reverted` still in timeline (test-plan #F17) — exemplar `tests/e2e/kb-folder-slot.spec.ts`
- [ ] 8.9 E2E: merge A (2) into B (1) → B shows 3, A not listed (test-plan #F18) — exemplar `tests/e2e/skill-atlas.spec.ts`
- [ ] 8.10 E2E: folder with 2 problems, 1 pending, 1 draft shows `2 problems · 1 pending · 1 unlinked`; folder without records shows no SIM row (test-plan #F19) — exemplar `tests/e2e/kb-folder-slot.spec.ts`
- [ ] 8.11 `npm run build` and restart; in an isolated dashboard (isolated-ui-verification skill) check the timeline at 1440 and 375 widths by hand (test-plan: manual-only, #M2)

## 9. Integration

- [ ] 9.1 Security review (`security-hardening`, `Audit` subagent) of delivery framing, write/read-time screens, web-derived withholding and route admission; verify no open high-severity finding
- [ ] 9.2 Run `set -o pipefail; npm test 2>&1 | tee /tmp/pi-test.log` and verify the summary reports no failures

## Workflow follow-up

- Spike for `add-sim-backfill`: backfill ~20 historical harness commits; proceed only if ≥ ~30% yield a usable before/after signal (see `docs/research/self-improvement-memory-adaptation.md`).
- Later: migrate into `packages/context-manager` (`unify-context-manager` D4/D12) with a conversion script.
- Archive the change after review requirements are satisfied.
