# SKILL.md — ship-it index

Pull-only condensed map. Source: SKILL.md (this dir). Implementation orchestrator for an OpenSpec change, config-driven (`.pi/openspec-pipeline.json` via resolver), isolated per `isolation.mode`: apply → integrate `{baseRef}` → test gate → enforcers → CodeQL → review → ship-change.

Triggers: "ship it", "build and ship this change", "run ship-it", "implement + test + land this change". Twin of `plan-proposal`.

## CLI + config rules
- `cli` = `node "<skill directory>/../../../dist/cli.js"`. Never a package runner (no unpinned copy).
- Settings only from `cli config --json` (`cfg.*`). Never read the config file by hand.
- Config commands only as `cli exec <configKey>` (`tests.levels.<n>.cmd`, `verify.*`, `harness.up/down`, `gates.enforcers.<i>`, `gates.codeql.*`), after `trust --check`.
- `{baseRef}` = `git.baseRef`; in-place = `startRef` from entry record.
- Mode steps: `references/{worktree,branch,in-place}.md`.
- Interactive iff `ask_user` available; else headless.

## Pure logic (package `src/`)
- `manifest.ts`: `parseManifest`, `deferDecision`, `filesystemRealityCheck`. `no-weakening.ts`: `assertNoWeakening`.
- `review-gate.ts`: `reviewRoundDecision`, `parseReviewReply`, `classifyFindings`. `fix-ledger.ts`: `validateFixLedger`. `review-state.ts`: `deriveReviewState`.
- `review-prompt.ts`: `buildReviewPrompt` + CLI. `review.ts`: subprocess reviewer. `openspec-deps-gate.ts`: `runGate`.

## Step 1 — Config, trust, enter, entry gate, orient
- 1. `config --json` FIRST. Exit 3 → STOP, name `setup-openspec-pipeline`.
- 2. `trust --check`; exit 4: headless → `SHIP_IT_BLOCKED.md`, run nothing; interactive → human runs `trust --grant`.
- 3. `isolate enter [--change] [--mode]`. `--mode` only `worktree`→`branch`. Refuses: detached HEAD, dirty tree on first entry, missing `--change` (in-place / unparseable branch).
- 4. `<changesDir>/<change>/SHIP_IT_BLOCKED.md` exists → headless exit non-zero; interactive `ask_user` resume/abort (resume: copy to run dir, remove).
- 5. `openspec status` = orientation only. Never trust `- [x]`. `automated` row satisfied only if test file exists AND passes in test gate.

## Step 1.5 — Dependency gate
- After entry gate, before implementation. Skip + "dependencies not checked" when `gates.deps.enabled` false.
- `cli deps-gate --change <c>` from isolation root, 60 s timeout.
- Crash/timeout/unparseable → "dependencies not checked", continue. `blocked` → `SHIP_IT_BLOCKED.md`. Open blockers: interactive `ask_user` continue/stop; headless continue + report. Offline → cycles not checked.

## Step 2 — Apply
- Non-`manual-only` tasks → `openspec-apply-change`. Inject exemplar path per folded test task; no exemplar → Triple only.

## Step 2.5 — Integrate `{baseRef}`
- `isolate integrate --change <c>` (merge remote ref, not rebase). Conflict → abort + STOP. In-place → skipped, no PR.

## Step 3 — Test gate
- Commands only from `tests.levels.*.cmd` (no default runner); `verify.build` first, `verify.test` after.
- `needsHarness` level runs after `exec harness.up` when `harness.enabled`; disabled → run levels directly, no `harness.up/down`.
- Port from `harness.stateFile` / `harness.portKey`. Never hardcode.
- `trap` → `exec harness.down` always.

## Step 4 — Red-test fix loop (ship-it owns it)
- Never re-invoke `apply` on checked task. No-change cycle → STOP → escape.
- Test edit: `assertNoWeakening` on `git diff -- <test-file>`; `ok:false` → REJECT.

## Step 4.4 — Enforcers (no model call)
- Each `exec gates.enforcers.<i>` in order (`{baseRef}` expanded). Empty list → none.
- `gates.codeql.enabled` → also baseline-diff check `exec gates.codeql.script -- --check-baseline-diff <baseRef>`.
- Non-zero → fix loop; 4.5 skipped.

## Step 4.4b — CodeQL ratchet (only if `gates.codeql.enabled`; no model call)
- `exec gates.codeql.cmd`: exit 0 pass/skipped · 1 new alerts · 2 error.
- `CODEQL SKIPPED:` → record, closing check, continue.
- `staleEntries` → `--prune`; `git add` baseline file.
- New alerts headless → `SHIP_IT_BLOCKED.md`. Interactive → `ask_user` per alert (>5 → batch): fix / `accepted-risk:` / `false-positive:` / `operator-authz` (ONLY `js/path-injection`, `js/command-line-injection`, `js/shell-command-constructed-from-input`). Accepts before fixes.
- Exit 2 → interactive retry/abort; headless block. Closing `--check-baseline-diff <baseRef>` (`--no-growth` headless).
- Baseline edits only via `--prune` / `--accept`.

## Step 4.5 — Local review (unconditional except `review.local.enabled: false`)
- Disabled → no reviewer; name it in report + run record.
- Run dir `$(git rev-parse --git-dir)/ship-it/<change>/<run-id>/`; `RUN=$(cli review-prompt --new-run --change <c>)`. Files: `review-r<N>.md`, `.attempt-<k>.md`, `fix-ledger-r<N>.json`, `ledger-failures.log`, `approvals.log`.
- 1. `review.local.model` REQUIRED (alias or `provider/model`). No session-default fallback (self-review).
- 2. `review-prompt --state "$RUN"` → `reviewRoundDecision`.
- 3. Commit before each round: `git commit -- <paths>`.
- 4. Reviewer: `Agent` exists AND `CodeReviewer` resolves → generate prompt (`review-prompt --change <c> --round N [--prior --ledger --since]`), pass verbatim, `model` = `review.local.model`, `subagent_type: "CodeReviewer"`. Else `cli review --subprocess --change <c> --round N ... --run "$RUN"` (exit 0 pass · 1 block · 2 config · 3 timeout · 4 fault · 5 malformed). Never inline. Never remote-gate CLI. Diff `{baseRef}...HEAD`.
- 5. Timeout `review.local.timeoutMs` → checkpoint failure.
- 6. Parse: well-formed → `review-r<N>.md`; malformed → `.attempt-<k>.md`; retry once; second = halt. Missing sweep table or missing `## Spec conformance` block (`hasConformanceBlock` false) → noted in round record + step-4.5 report, not a failure; `none` block = present.
- 7. Only `issue(blocking)` `B<n>` re-enters fix loop.
- 8. Per `B`: reproducing test (or ≥20-char reason) → smallest fix → sibling sweep → re-read hunk → test gate + 4.4.
- 9. Ledger `{id, test:{path}|{untestable}, siblings:{searched, sites}, fixedIn}`; `review-prompt --validate-ledger`.
- 10. `reviewRoundDecision`: cap `review.local.maxRounds` (≤2); `ask` → `ask_user` one more / hand back (`approvals.log`); `escape` → 5.
- 11. `assertNoWeakening` on review fixes; unsatisfiable → escape.

## Step 5 — Escape hatch
- Triggers: `apply` design issue; dep gate `blocked`; fix bound exhausted; review `escape`; headless 4.4b stop.
- Leave isolation intact; write `<changesDir>/<change>/SHIP_IT_BLOCKED.md`; exit non-zero. Never headlessly rewrite proposal/design.

## Step 6 — ship-change inline
- Defer: `cli manifest defer --write --tasks --test-plan` (exit 0 = deferred and ticked, 1 stop, 2 error; never tick by hand). No `test-plan.md` → `defer.legacyKeywords`.
- Hold at `ship-change` step 8.5: archive committed + specs synced. Failed → STOP.
- `harness.down` BEFORE worktree removal (step 10). In-place: no PR/push/CI; one archive commit.

## `ask_user` brief
- `message` ≥ 240 chars (`interactive.minBriefChars`): task, why asking, per-option outcome.

## Guardrails
- Config first via resolver; untrusted → nothing runs. Filesystem reality over checkbox. ship-it owns fix loop. No test weakening. Enforcers before reviewer. CodeQL gates 4.5 when enabled. Review unconditional, `review.local.model` required, never inline. Round cap; +1 per human approval only. Prompt generated. Integrate `{baseRef}` before test gate. No merge/branch delete/worktree removal before archive+sync. Teardown before worktree removal. No hardcoded port. No package runner. Drive ship-change inline.
