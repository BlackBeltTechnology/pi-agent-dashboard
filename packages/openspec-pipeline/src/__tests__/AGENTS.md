# DOX — packages/openspec-pipeline/src/__tests__

Tests. One row per file. Subprocess tests run the built `dist/cli.js` (vitest globalSetup builds it when stale). `pack-install.test.ts` is excluded from the fast L1 project.

| File | Purpose |
|------|---------|
| `cli-dispatch.test.ts` | S2. `dist/cli.js --help` + each of 12 subcommands `--help` exit 0 naming it; unknown → non-zero listing valid ones. |
| `config.test.ts` | S9–S32 resolver via `runConfig` (+ subprocess S9/S13/S24): unknown key, key list = schema, version, defaults, categories, in-place implications, template expansion, value regexes, rubric default, hash stability/sensitivity. |
| `fix-ledger.test.ts` | Moved from `.pi/skills/ship-it`. `validateFixLedger` cases. |
| `git-shim.test.ts` | `helpers/git-shim.ts`: argv log, failed subcommands, passthrough. |
| `golden-this-repo.test.ts` | S46/S47 this repo's `.pi/openspec-pipeline.json` resolves to the literal table; real CLI exit 0 + 64-hex hash. |
| `manifest.test.ts` | Moved from root `scripts/__tests__` (`ship-it-manifest`). `parseManifest`, `deferDecision`, `filesystemRealityCheck`. |
| `moved-tests.test.ts` | S8. Runs the 9 moved test files in a child vitest; all green and count ≥ 135 (pre-move literal). |
| `no-weakening.test.ts` | Moved from root `scripts/__tests__` (`ship-it-no-weakening`). `assertNoWeakening`. |
| `openspec-deps-gate.test.ts` | Moved from `.pi/skills/ship-it` (`runGate` #X9–#X11) + `deps-gate` subprocess CLI S94–S100 (closed port, offline states, invalid file, declared cycle, 503 retries, 5 s timeout, blocker archived on base). |
| `pack-install.test.ts` | S3, L2 project (`vitest.l2.config.ts`). `npm pack` + `npm install` into a temp dir outside the repo; `config --json` exit 3, `deps-gate` verdict JSON, `manifest parse`; no `ERR_MODULE_NOT_FOUND`. |
| `package-wiring.test.ts` | S1 manifest (`pi.skills` exactly 4, bin, files, deps `yaml` only, no `pi.agents`, no workspace dep) + S4 no `packages/shared` / `../../../../` in `src/**` minus generated header; shared has no edge to this package. |
| `review-cli.test.ts` | Moved from `.pi/skills/ship-it`. `review-prompt` subcommand via `dist/cli.js` (#E33, #X1–#X3). |
| `review-gate.test.ts` | Moved from `.pi/skills/ship-it`. Review-round decisions, reply parsing, reviewer resolution. |
| `review-prompt.test.ts` | Moved from `.pi/skills/ship-it`. `buildReviewPrompt` pure builder. |
| `review-state.test.ts` | Moved from `.pi/skills/ship-it`. `deriveReviewState` from recorded run files. |
| `spec-collateral-wrapper.test.ts` | S7. `scripts/spec-collateral.mjs` vs `spec-collateral` subcommand: byte-identical stdout, same exit code; wrapper re-exports. |
| `spec-collateral.test.ts` | Moved from root `scripts/__tests__` (`spec-collateral`). E1–E26, P1–P2, X1–X5; CLI via `dist/cli.js`. |
| `stale-change-dirs.test.ts` | Moved from `.pi/skills/ship-it`. `findResurrected` + real-git `scanResurrected`. |
| `trust.test.ts` | S33–S44 trust + `exec` via `dist/cli.js` with temp HOME: hash portability, non-TTY refusal, node-pty human grant, worktree shared trust, corrupt store, key whitelist, exit-code mapping. |
| `vendored-drift.test.ts` | S5. `scripts/sync-vendored.mjs --check` on temp copies of shared sources: appended comment → non-zero naming the vendored file; untouched → 0. |
| `helpers/` | Shared helpers. → see `helpers/AGENTS.md` |
