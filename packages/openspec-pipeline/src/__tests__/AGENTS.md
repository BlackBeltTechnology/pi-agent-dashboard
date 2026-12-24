# DOX — packages/openspec-pipeline/src/__tests__

Tests. One row per file. Subprocess tests run the built `dist/cli.js` (vitest globalSetup builds it when stale). `pack-install.test.ts` is excluded from the fast L1 project.

| File | Purpose |
|------|---------|
| `cli-dispatch.test.ts` | S2. `dist/cli.js --help` + each of 12 subcommands `--help` exit 0 naming it; unknown → non-zero listing valid ones. |
| `config.test.ts` | S132 wizard reference configs exit 0; S9–S32 resolver via `runConfig` (+ subprocess S9/S13/S24): unknown key, key list = schema, version, defaults, categories, in-place implications, template expansion, value regexes, rubric default, hash stability/sensitivity. |
| `deps-gate-wiring.test.ts` | Moved from `.pi/skills/ship-it`. Skill-text wiring of the dependency gate: #X12 order/timeout/failure semantics, #X13 plan-proposal commits `dependencies.yaml`, S116 after entry gate / before implementation, 60 s, `dependencies not checked`, isolation-root cwd, never `npx`. |
| `detect.test.ts` | S120–S129 `detectProject` (in-process, injected env/home) + `detect --json` subprocess: no remote, decision table, trust channel, remote classification, default branch, package manager, tools (stub on PATH never run), no project script run, dashboard health, CLI keys. |
| `extension.test.ts` | Tick guard through context-manager's fake pi: modes #E7, ctx tools #E12, notices #E13 #E14 #X3, not reported #E15–#E17, fail-open #X1 #X2 #X5. See change: guard-task-ticks. |
| `fix-ledger.test.ts` | Moved from `.pi/skills/ship-it`. `validateFixLedger` cases. |
| `fixtures/` | `review-prompt-r{1,2}.snapshot.md` = pre-change generated prompt (S51). |
| `git-shim.test.ts` | `helpers/git-shim.ts`: argv log, failed subcommands, passthrough. |
| `golden-this-repo.test.ts` | S46/S47 this repo's `.pi/openspec-pipeline.json` resolves to the literal table; real CLI exit 0 + 64-hex hash. |
| `isolation.l2.test.ts` | L2 (SEAM-I), S67–S93 (4.2–4.28). `dist/cli.js isolate` subprocess vs temp repos + bare `origin`; sh `git` shim (argv log, optional stopped-`rebase --onto`), `gh`/`glab` stubs on PATH, HOME=tmp trust grant for `harness.down`. Global `afterEach` = S93 (no `reset`/`clean`, `entry.json` in git dir only). |
| `manifest.test.ts` | Moved from root `scripts/__tests__` (`ship-it-manifest`). `parseManifest`, `deferDecision`, `filesystemRealityCheck`, `leftoverTasks`; `manifest defer --write` subprocess #E18–#E20 #X4 (guard-task-ticks). |
| `moved-tests.test.ts` | S8. Runs the 9 moved test files in a child vitest; all green and count ≥ 135 (pre-move literal). |
| `no-stale-paths.test.ts` | S118. Tracked paths matching `skills/(ship-it|plan-proposal|ship-change)` all under the package; old dirs gone; ship-batch stays; no consumer outside the package names the old location. |
| `no-weakening.test.ts` | Moved from root `scripts/__tests__` (`ship-it-no-weakening`). `assertNoWeakening`. |
| `openspec-deps-gate.test.ts` | Moved from `.pi/skills/ship-it` (`runGate` #X9–#X11) + `deps-gate` subprocess CLI S94–S100 (closed port, offline states, invalid file, declared cycle, 503 retries, 5 s timeout, blocker archived on base). |
| `pack-install.test.ts` | S3, L2 project (`vitest.l2.config.ts`). `npm pack` + `npm install` into a temp dir outside the repo; `config --json` exit 3, `deps-gate` verdict JSON, `manifest parse`; no `ERR_MODULE_NOT_FOUND`; #E24 `pi.extensions` file loads via jiti. |
| `package-wiring.test.ts` | S1 manifest (`pi.skills` exactly 4, bin, files, deps `yaml` only, no `pi.agents`, no workspace dep) + S4 no `packages/shared` / `../../../../` in `src/**` minus generated header; shared has no edge to this package. S55 packaged `agents/CodeReviewer.md`. Skill dirs exist, frontmatter name = dir, `files` ships `.pi/skills/`. |
| `plan-push-rule.test.ts` | Skill-text wiring of `plan-proposal` step 4.1: pushes planning commit before isolation, STOP on rejected push, no force, `ask_user` before publishing unrelated commits, skip in-place. |
| `review-cli.test.ts` | Moved from `.pi/skills/ship-it`. `review-prompt` subcommand via `dist/cli.js` (#E33, #X1–#X3). |
| `review-gate.test.ts` | Moved from `.pi/skills/ship-it`. Review-round decisions, reply parsing, reviewer resolution. |
| `review-prompt.test.ts` | Moved from `.pi/skills/ship-it`. `buildReviewPrompt` pure builder (E19–E25, S16–S19) + config-driven CLI: S48 base ref, S49 in-place `startRef`, S50 rubric path, S51 snapshot vs `fixtures/review-prompt-r{1,2}.snapshot.md` (only header differs), S52 injection pins. |
| `review-state.test.ts` | Moved from `.pi/skills/ship-it`. `deriveReviewState` from recorded run files; S53 `maxRounds` cap; S54 `run.json` mode/configHash/packageVersion. |
| `review-subprocess.test.ts` | S56–S64. `review --subprocess` vs stub `pi` on PATH (argv/stdin/cwd, role alias, deadline + process-group kill, tree/HEAD mutation, faults). Real git repos + worktree. |
| `setup-skill-contract.test.ts` | S119 frontmatter of ALL 4 package skills via `scripts/check-skill-frontmatter.mjs` (exact set, no warnings); S130 `setup-openspec-pipeline/SKILL.md` step order + literals. |
| `ship-change-text.test.ts` | Moved from `.pi/skills/ship-it`. ship-change §5 PR-body contract (#S33–#S37) against the packaged skill; archive dir = `<openspec.archiveDir>`. #E23 ship-change + ship-it name `manifest defer --write`. |
| `situation-brief-rule.test.ts` | Moved from `.pi/skills/ship-it`. The 3 orchestrator skills carry the `ask_user` situation-brief rule (task, why asking, per-option outcome, 240 floor). |
| `skill-contract.test.ts` | Moved from `.pi/skills/ship-it`. Part 1: ship-it 4.4/4.5 contract (#F1 #E19 #E20 #X3–#X11 #S28 #S29) vs the config-driven text. Part 2: S6 `../../../dist/cli.js`, S65/S66 reviewer path, S101 deps gate off, S102 `config --json` first, S103/S104 repo-literal scan (+ self-tests), S105 no `npx`, S106 `exec <key>` + `trust --check` first, S107, S108 mode references, S109–S115, S117 one copy. |
| `spec-collateral-wrapper.test.ts` | S7. `scripts/spec-collateral.mjs` vs `spec-collateral` subcommand: byte-identical stdout, same exit code; wrapper re-exports. |
| `spec-collateral.test.ts` | Moved from root `scripts/__tests__` (`spec-collateral`). E1–E26, P1–P2, X1–X5; CLI via `dist/cli.js`. |
| `stale-change-dirs.test.ts` | Moved from `.pi/skills/ship-it`. `findResurrected` + real-git `scanResurrected`. |
| `tick-guard.test.ts` | `inspectCall` / `countTicks` / `readCommands` on temp projects: #E1–#E6 #E8–#E11. See change: guard-task-ticks. |
| `trust-core.test.ts` | `trust-core` source export, in-process: atomic `recordTrust` (#X4 crash keeps old map + unique temp names, #X5 EPERM/EBUSY 3×50 ms retry, symlinked store written through realpath), `<package>/trust-core.js` resolves to `src/trust-core.ts` and `./package.json` exported (#E35), `findMainRootAsync` fail-closed on a hanging git stub, `resolveConfigIn` bounded to the checkout. See change: dashboard-grant-pipeline-trust. Submodule + `--separate-git-dir` main root (sync+async): submodule checkout, its linked worktree (`core.worktree`), two sibling submodules distinct; superproject unchanged. See change: fix-pipeline-trust-submodule-root. |
| `trust-request.test.ts` | `trust --request` via `main(["--request"], deps)` with injected fetch/clock/HOME: #E24 no untrusted value dialled, #E25 host precedence + proof header, #E26 exit codes (0 only when trusted), #E27 refusals incl. `other_trust_file`, #X2 3 consecutive errors, #X3 404; plus a real-subprocess run against a throwaway HTTP server. See change: dashboard-grant-pipeline-trust. |
| `trust.test.ts` | S33–S44 + #E28 trust + `exec` via `dist/cli.js` with temp HOME: hash portability, non-TTY refusal, node-pty human grant, worktree shared trust, corrupt store, key whitelist, exit-code mapping. |
| `vendored-drift.test.ts` | S5 + #E36 (`local-credential-proof.ts` byte-equal after the header). `scripts/sync-vendored.mjs --check` on temp copies of shared sources: appended comment → non-zero naming the vendored file; untouched → 0. |
| `helpers/` | Shared helpers. → see `helpers/AGENTS.md` |
