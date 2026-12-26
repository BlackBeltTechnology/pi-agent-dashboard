# DOX — packages/sim-extension/src/__tests__

Vitest for SIM (test-plan ids in each file header). See change: add-self-improvement-memory.

| File | Purpose |
|------|---------|
| `classify.test.ts` | E13 classification decision table, skill_manage key, failed edit, subdir cwd; E14 glob validation. |
| `cli.test.ts` | E17 `pi-sim drafts/link/mark/dismiss` (+ refused link keeps draft); E34 CLI vs worker entry identical outcomes, changed count. |
| `delivery.test.ts` | F9 framing + 8 rules + withheld line, budget boundary (budget / budget−1), tier-1 20 KB full + first, 25 KB newest full + older summarised, `@project` tier-1 scoping. |
| `extension-quiet.test.ts` | F1: non-harness session — inactive tool, no setActiveTools/sendMessage/appendEntry, no `.jsonl` read (live `node:fs` spy). |
| `extension.test.ts` | Fake-pi wiring: F2–F8 (activation, once per epoch, compaction, agent_end reconcile, fork/tree/reload, other repo), E15 config reload, E16 draft resolution, E6/X2 via tool, X9–X11 read-time screen / web-derived withholding. |
| `grouping.test.ts` | E10 group/state decision table, current attempt, least favourable result. See change: redesign-sim-page-and-agent-checks. |
| `hardening.test.ts` | Task 3.7/9.1 fixes: write/read field caps, glob caps, NFKC/zero-width/fullwidth bypasses, provenance/trust/backfilled validation, unknown kinds/types/results, event whitelist + judged prediction, NFC problem ids, repo-level projectName across worktrees, store `.gitignore`, delivery caps. |
| `hit-rate.test.ts` | E31 hit rate (moved from the plugin client). |
| `observe-incremental.test.ts` | E29 with a `node:fs` spy: 0 JSONL reads on an unchanged corpus, exactly 1 after an append. E5 `&&` check stored as pending; P1 with a check session; cache version 3. |
| `observe-perf.budget.test.ts` | P1 (6,100 files, empty cache ≤ 15 min) + P2 (warm + 10 new ≤ 30 s). Nightly lane; deletes its ~6 GB corpus. |
| `observe.test.ts` | E19 decision table, E20 windows, E21 signatures, E22 pooling, E24/E25 oracle, E26 machine-local, E27 manual override, E28 lifecycle/freeze/redo, E30 enumeration. E6/E7 check sessions are no evidence, retries are. |
| `oracle.test.ts` | E23 oracle decision table (+ redirections, quotes). E1–E4 checks joined with `&&`. |
| `record-validation.test.ts` | E6 provenance, E7 frequency warning, X1–X6 refusals, X7/X8/E18 D8 screen. |
| `screen-linear.budget.test.ts` | ReDoS guard: 10 KB `KEY…` / 40 KB input screens < 200 ms. Nightly budget lane. |
| `sim-job.test.ts` | E15, E19–E22, E25: exact command, claim/reload/other process, suggest refusals, no `sim` in a check, retry problem id, instructions text. See change: redesign-sim-page-and-agent-checks. |
| `store.test.ts` | E1/E2 scope roots, E3 concurrent writers (child processes), E4 git merge, E5 revert, E8 problem ids, E9–E12 merge resolution / cycle refusal. E8/E9 share / don't share, unknown decision, clock skew, screen precedence. |
| `helpers/corpus.ts` | Synthetic session corpus (size deciles of the local corpus) for P1–P3. |
| `helpers/fake-pi.ts` | Fake ExtensionAPI + ctx (branch / context entries, sent messages, `persistSent`). |
| `helpers/fixtures.ts` | tmp dirs, tmp git repos, `ctxFor`, `baseRecord`. |
| `helpers/record-child.ts` | Child process for E3 (records one attempt, prints id). |
| `helpers/sessions.ts` | `writeSession` JSONL fixture (errors, bash runs, timestamps). |
