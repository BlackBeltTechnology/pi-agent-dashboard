# FORK.md — pi-blackhole fork provenance

Fork of pi-blackhole (MIT, © 2026 k0valik) inside `packages/context-manager`.
Change: `context-manager-blackhole-fork`. Headers, NOTICE and this file are
asserted by `__tests__/provenance.test.ts`.

## Upstream

- Package: `pi-blackhole`. Imported: tag `v0.6.0`, commit `daea673c`. Source is the git tag, not the npm tarball (the tarball ships no tests).
- History: first import `v0.5.20`, commit `72f1d646` (change: context-manager-blackhole-fork); re-based on `v0.6.0` (change: adopt-pi-blackhole-0-6).
- Next re-base: `v0.6.1`, commit `8f2ac8db` (OM fixes #227 and #228). It is on GitHub only, not on npm, so the parity devDependency cannot follow it yet.
- Layout: `src/blackhole/<upstream path>`; root `index.ts` → `src/blackhole/index.ts`; `src/<x>` → `src/blackhole/<x>`; `tests/<x>` → `src/blackhole/__tests__/<x>`.
- devDependency `pi-blackhole@0.6.0` is for the compatibility tests only; nothing imports it at runtime.

## Upstream delta (v0.5.20 → v0.6.0)

One row per path of `git diff --name-only v0.5.20 v0.6.0` (list: `__tests__/upstream-delta.ts`, enforced by `provenance.test.ts`). `adopted`: upstream's change applied in full (removals included). `adapted (<why>)`: applied with a fork-specific difference. `n/a (<reason>)`: not applied.

| Upstream path | Upstream change | Disposition |
|---|---|---|
| `.github/workflows/publish.yml` | modified | n/a (upstream CI) |
| `.gitignore` | modified | n/a (repository file) |
| `CHANGELOG.md` | modified | n/a (upstream changelog) |
| `README.md` | modified | n/a (upstream docs) |
| `docs/APPEND_COMPACTION.md` | modified | n/a (upstream docs) |
| `docs/CONFIG.md` | modified | n/a (upstream docs) |
| `docs/architecture.md` | modified | n/a (upstream docs) |
| `docs/mid-run-compaction.md` | modified | n/a (upstream docs) |
| `docs/observational-memory.md` | modified | n/a (upstream docs) |
| `docs/recall.md` | modified | n/a (upstream docs) |
| `index.ts` | modified | adapted (the fork's `/context` registrations stay; `registerVccRecallCommand` now gets the runtime) |
| `llms.txt` | modified | n/a (upstream docs) |
| `package.json` | modified | n/a (upstream packaging; the fork's manifest is `packages/context-manager/package.json`) |
| `pnpm-lock.yaml` | modified | n/a (upstream packaging) |
| `src/commands/vcc-recall.ts` | modified | adapted (registers `context recall`) |
| `src/core/content.ts` | modified | adopted |
| `src/core/context-window.ts` | added | adopted |
| `src/core/drill-down.ts` | modified | adopted |
| `src/core/format-recall.ts` | modified | adopted |
| `src/core/observation-boundary.ts` | modified | adopted |
| `src/core/recall-budget.ts` | modified | adopted |
| `src/core/recall-refs.ts` | added | adopted |
| `src/core/recall-scope.ts` | removed | adopted |
| `src/core/recall-service.ts` | added | adapted (new file plus the literal-fallback note and `literalTerms` (X1)) |
| `src/core/render-entries.ts` | modified | adopted |
| `src/core/search-entries.ts` | modified | adapted (plus the regex match budget (X1)) |
| `src/core/source-anchors.ts` | added | adopted |
| `src/core/tool-output-budget.ts` | modified | adopted |
| `src/core/unified-config.ts` | modified | adopted |
| `src/hooks/before-compact.ts` | modified | adapted (merged by hand into the extracted `buildCompactionResult`; reads `config` / `ctx.isMemoryEnabled`) |
| `src/om/agents/dropper/agent.ts` | modified | adopted |
| `src/om/agents/reflector/agent.ts` | modified | adopted |
| `src/om/consolidation.ts` | modified | adopted |
| `src/om/inline-compaction.ts` | modified | n/a (dropped module: the fork has no inline-compaction monkeypatch; #225 host discovery only concerns it) |
| `src/om/ledger/aliases.ts` | added | adopted |
| `src/om/ledger/index.ts` | modified | adopted |
| `src/om/ledger/progress.ts` | modified | adopted |
| `src/om/ledger/projection.ts` | modified | adopted |
| `src/om/ledger/render-summary.ts` | modified | adopted |
| `src/om/serialize.ts` | modified | adopted |
| `src/tools/recall.ts` | modified | adopted |
| `tests/append-before-compact.test.ts` | modified | adopted |
| `tests/blackhole-recall.test.ts` | modified | adapted (command name `context recall`) |
| `tests/context-window.test.ts` | added | adopted |
| `tests/fixtures/pi-extension-api.ts` | modified | adopted |
| `tests/inline-compaction.test.ts` | modified | n/a (test of the dropped `om/inline-compaction.ts`) |
| `tests/observer-system-entry-exclusion.test.ts` | added | adopted |
| `tests/recall-alias-rendering.test.ts` | added | adopted |
| `tests/recall-command-parity.test.ts` | added | adopted |
| `tests/recall-refs.test.ts` | added | adopted |
| `tests/recall-rerank.test.ts` | added | adopted |
| `tests/recall-response-budget.test.ts` | modified | adopted |
| `tests/recall-scoped-search.test.ts` | added | adopted |
| `tests/recall-search-robust.test.ts` | modified | adopted |
| `tests/tool-output-budget-recall.test.ts` | modified | adopted |
| `tests/vcc-format-recall.test.ts` | modified | adopted |
| `tests/vcc-recall-drilldown.test.ts` | modified | adopted |
| `tests/vcc-recall-expand.test.ts` | removed | adopted |
| `tests/vcc-recall-scope.test.ts` | removed | adopted |
| `tests/vcc-recall-tool-scope.test.ts` | modified | adopted |
| `tests/vcc-render-entries.test.ts` | modified | adopted |
| `tests/vcc-search-entries.test.ts` | modified | adopted |
| `work_docs/adr-recall-tool.md` | added | n/a (upstream docs) |
| `work_docs/design-recall-off-lineage-fallback.md` | added | n/a (upstream docs) |

## Re-base procedure

1. Clone `k0valik/pi-blackhole`; check out the current and the new tag side by side. List the changed paths (`git diff --name-only <old> <new>`) in `__tests__/upstream-delta.ts` and give each one a row in "Upstream delta" (replace the old table).
2. Normalize both trees into fork style: map the paths (see "Layout"), add the forked header, end relative imports in `.js` (`../src/<x>` → `../<x>` in tests), then run Biome over both with `organizeImports` and `style/useTemplate` applied (`biome check --write --unsafe`). `biome format` changes nothing: the repo config disables the formatter. After this, about 170 of the kept files equal normalized `<old>` exactly; what differs in the others is the fork's own modification.
3. Copy new upstream files from normalized `<new>`; delete the removed ones; skip dropped modules (drop list).
4. For every changed kept file run a three-way merge: `git merge-file <fork file> <normalized old> <normalized new>`. Files without a fork modification merge cleanly.
5. Merge by hand what conflicts, and review every file named in "Modifications to kept files" even when it merged cleanly. Keep the caller-evaluated `isMemoryEnabled`/`config` seam of `buildCompactionResult`, the `/context` command names and texts, and the rule that the fork never writes config. Record every new difference in "Modifications to kept files".
6. Re-stamp all forked headers with the new tag, and update the header pattern and the count constants in `provenance.test.ts`, `upstream-test-list.ts`, `NOTICE`, and here "Upstream", "Headers", the LOC table, `Kept total` and "Test port".
7. Bump the `pi-blackhole` devDependency to the same version; the parity and interop contract tests run against the real package.

## Headers

- `// Forked from pi-blackhole v0.6.0 <upstream path> (MIT, © 2026 k0valik).` — copied upstream file (modified or not). Tests included. The version is the last-synced tag, also for files upstream did not change.
- `// Copied from @earendil-works/pi-coding-agent <version> <dist path> (MIT).` — `pi-vendor/` only (task 4.27).
- `// Part of the pi-blackhole fork; not upstream code.` — files the fork adds.

## Pi version

Design text says pi 1.7.0 (the floor when the design was written). The vendored files were copied from pi **1.8.0**, so the `pi-vendor/` headers and `NOTICE` name 1.8.0. The installed pi and the repo floor in every package peer are now 1.11.0 (`>=1.11.0`); the copied code is byte-identical there (change: update-pi-core-1-11-adopt-apis). Task 4.27 diffs 1.8.0 (not 1.7.0) against 1.3.0.

## LOC per upstream directory (`wc -l`, tests excluded)

Kept LOC counts non-test files with the forked header, minus that header line. "Fork-added" counts new-file-header files. Re-count: sum `wc -l` of `.ts` under `src/blackhole/` (excluding `__tests__/`) whose first line is the forked header, minus one per file. Update `Kept total` whenever a forked file changes.

| Upstream dir | Upstream LOC | Dropped LOC | Imported (upstream) | Kept now (current) | Fork-added now |
|---|---:|---:|---:|---:|---:|
| `(root) index.ts + src/*.ts` | 288 | 0 | 288 | 262 | 122 |
| `commands` | 1350 | 0 | 1350 | 1269 | 0 |
| `core` | 9082 | 10 | 9072 | 9074 | 50 |
| `extract` | 2779 | 0 | 2779 | 2781 | 0 |
| `hooks` | 1841 | 0 | 1841 | 1880 | 79 |
| `om` | 10703 | 1581 | 9122 | 8952 | 69 |
| `om/agents` | 2535 | 0 | 2535 | 2510 | 0 |
| `om/ledger` | 2253 | 0 | 2253 | 2257 | 0 |
| `project-recall` | 3101 | 0 | 3101 | 3103 | 0 |
| `tools` | 107 | 0 | 107 | 108 | 0 |
| `pi-base` | 8447 | 8447 | 0 | 0 | 0 |
| `changelog` | 645 | 645 | 0 | 0 | 0 |
| **total** | 43131 | 10683 | 32448 | 32196 | 320 |

Kept total: 32196

## Drop list (design B2)

| Upstream path | LOC | Why |
|---|---:|---|
| `src/pi-base/**` | 8447 | settings framework; config is read by the plain loader (`core/unified-config.ts`) |
| `src/changelog/**` | 645 | migration notice |
| `src/om/status-bar.ts` | 415 | footer gauges; the dashboard shows state |
| `src/om/inline-compaction.ts` | 1166 | the monkeypatch; `hasTrailingUnpairedToolCall` moved to `om/unpaired.ts` |
| `src/core/settings.ts` | 10 | settings scaffold |

TUI-only command code: no file under `src/commands/` is dropped. `commands/pi-vcc.ts` loses the `configure`/`settings`/`changelog` branches (dynamic `pi-base/blackhole-settings.js`, `changelog/changelog.js`) and the `getCompactionIneligibility` pre-check; `om-off`/`om-on` toggle the session only (the fork never writes config). `commands/cleanup.ts`, `om/clipboard.ts`, `om/key-matcher.ts` and `hooks/cosmetic-output.ts` keep their `pi-tui` use (peer `@earendil-works/pi-tui`).

## Modifications to kept files (beyond header and import paths)

- All relative imports end in `.js` (package tsconfig is `NodeNext`; upstream used bundler resolution). 20 files.
- `core/config-env.ts`: `readBooleanEnv`/`readPositiveIntEnv` now imported from `core/env-readers.ts` (new file, moved from `pi-base/config.ts:542-555`).
- `core/unified-config.ts`: the writers `saveUnifiedConfig`, `saveUnifiedConfigScoped`, `scaffoldConfig` are removed (the fork never writes config; B8). Loader, files, precedence, keys, defaults unchanged.
- `om/agents/agent-context.ts`: legacy `AgentContext.systemPrompt` branch and the capability probe removed; always the transcript system message (B9).
- `om/provider-stream.ts`: provider-streams global symbol is `Symbol.for("pi-dashboard.context-manager.blackhole.provider-streams.v1")`, in new file `om/provider-streams-key.ts` (`PROVIDER_STREAMS_KEY`), shared by `index.ts` and `om/provider-stream.ts`. The undici dispatcher read is kept; with no dispatcher `createProviderFetch` returns `undefined` (no idle timeout).
- `hooks/compact-failed.ts`: `session_compact_failed` subscribed through the typed `pi.on` overload (`SessionCompactFailedEvent`), no widened signature.
- `om/retryable-error.ts`: `WorkerStreamError` uses explicit fields instead of parameter properties (`erasableSyntaxOnly`); behaviour identical.
- `om/runtime.ts`: `inlineCompactionAdapterStatus` and `inlineCompactionWarningEmitted` removed (task 4.25).
- `om/unpaired.ts` (new): `hasTrailingUnpairedToolCall` moved verbatim from `om/inline-compaction.ts:808`.
- `commands/pi-vcc.ts`: `configure`/`settings`/`changelog` branches and the `getCompactionIneligibility` probe deleted (dropped modules). Registers `context compact` (a `/context` subcommand); the `cleanup`/`om-off`/`om-on` branches moved to `commands/memory.ts`. Text after the subcommand stays the follow-up prompt sent once compaction completes. Task 5.9.
- `commands/memory.ts`: registers `context memory`; gains `off|on` (session-only: `runtime.config.memory`; names the dashboard setting; never writes config), `cleanup` (lazy `cleanup.js`) and the "accepts no arguments" guard upstream had for `/blackhole cleanup|om-off|om-on`. Task 5.9.
- `core/regex-budget.ts` (new), `core/search-entries.ts`, `core/recall-service.ts` (change: adopt-pi-blackhole-0-6, X1; upstream issue #232): a model-supplied regex term is first matched against the session under a 75 ms budget (`node:vm` timeout) and may be at most 512 characters. Over either limit, all regex terms of the query are searched as literal text and the output says so (`literalFallback`, `literalTerms`). Terms with neither a quantifier nor a group skip the dry run. Queries within the budget give upstream's output.
- `core/context-window.ts`: unchanged, but coupled to the chassis. It rebuilds the model's window from pi's `buildSessionProjection()` plus the retained-output replay, while the fork's model input goes through the chassis `context` consumers. With the blackhole replay as the only consumer that changes messages the two agree (`recall-fork.test.ts`, E11). A future chassis consumer that drops or replaces messages must extend `context-window.ts`, or `recall` refuses entries the model cannot see.
- `commands/vcc-recall.ts`, `commands/blackhole-export.ts`: register `context recall` / `context export`; headless flag renamed `--context-export` (`BLACKHOLE_EXPORT_FLAG = "context-export"`, same grammar); host assumptions re-verified on pi 1.8.0 (docblock). Tasks 5.9, 5.10.
- `commands/cleanup.ts`, `project-recall/export-options.ts`, `core/compaction-chain.ts`, `core/unified-config.ts`, `om/consolidation.ts`, `om/pending.ts`, `om/runtime.ts`, `om/ledger/progress.ts`, `om/ledger/projection.ts`: user-facing text and comments naming `/blackhole…` now name the `/context` subcommands (same lines, no code change).
- `index.ts`: dropped-module calls cut (`scaffoldSettings`, `registerStatusBar`, `installHostInlineCompactionAdapter`, the migration notice). Every upstream `register*` gets a shim `pi` from `bind.ts` (no `pi.on` of the fork's own); the compaction trigger gets the boundary-first shim; returns the handle the kernel attaches to each session (`extension.ts`, `createKernel({ blackhole: true })`, the default export). Tasks 5.9.
- `bind.ts` (new): the shim `pi`, `publish()` (chassis consumers `owner: "blackhole"`, the kernel tool `recall`, `/context` subcommands) and the per-session routing; see its header.
- `om/compaction-trigger.ts` (task 4.28): rewritten as the boundary consumer. `registerCompactionTrigger(pi, runtime)` keeps its name and shape (the third `inlineCompact` parameter is gone with the adapter). Registers `agent_start` (info-gate reset, run baseline), `agent_end` (notice summary only: the idle-wait loop and its `autoCompactionController` use are gone), `turn_end` and `agent_before_settle`; the last two return `{ entries: [...incoming, draft] }` (never `continue`) and must run before every other boundary consumer (lowest order, design B4). Draft = `buildCompactionResult` output with `details["context-manager.boundary"] = true`; upstream's `""` "compact everything" becomes `firstKeptEntryId: null`. Gates, backoff, `compaction.boundary.failed` debug record and per-session per-cause `[context-manager] compaction skipped: <cause>` warnings (`builder_failed`, `invalid_settings`) as in design B5; a `{ cancel: true }`/yield arms the same backoff quietly. `recordStaleCtxSkip` is kept and now counts a boundary handler that finds its ctx stale (its message no longer names a deferred microtask). Kept unchanged: `autoCompactionSkipReason`, `resetMidRunRetry`, `recordMidRunFailure`, the retry delays.
- `hooks/before-compact.ts` (task 4.26): the `session_before_compact` handler body is extracted as `buildCompactionResult({ preparation, branch, reason, signal, config, ctx, runtime, customInstructions?, source? })` (sync; returns `{ compaction }`, `{ cancel: true }` or `undefined`, as the hook did). `ctx` is `BuildCompactionContext` (`model`, `ui?`, `cwd`, `getSystemPrompt?`, `sessionManager?`, and `isMemoryEnabled` evaluated by the caller). `runtime` holds the attribution/stats the body updates (`compactWasPiVcc`, `lastCompactCancelled`, `compactionStats`, `yieldCooldownNoticeKey`, `appendFallbackNotified`). `source: "boundary"` keeps a yield from being traced as a hand-over to pi's summarizer (`before_compact.yields_to_pi_summarizer` fires only on the pi-announced path). The registered `session_before_compact` consumer is a thin wrapper; `session_compact` skips boundary compactions (marker) and no longer calls `notifyMigrationReminder`; a deferred consumer (`onBoundaryCompactions`) shows the success notice once at the next `turn_start`/`agent_settled` (500 ms timer re-checks the ctx session id before touching it) and resets `compactWasPiVcc`. `notifyMigrationReminder` and its call in `commands/pi-vcc.ts` are removed with `changelog/` (task 5.9); the stray `/tmp/pi-blackhole-debug.json` snapshot (`dbg` and its two call sites) is dropped (design B8). 0.6.0: the session-global index is computed once, before the pressure branch, for the alias render context (`buildMemoryRenderEnvironment`), and reads `config` / `ctx.isMemoryEnabled` like the rest of the body. The ported `vcc-before-compact-hook` test now asserts `debug: true` writes no file.
- `hooks/cosmetic-output.ts` (task 4.29): the `session_compact` body is extracted as `copyDroppedOutput` and shared by the `session_compact` handler (pi-announced compactions, upstream behaviour) and a deferred consumer for boundary compactions (marker in `details`), which runs at the next `turn_start`/`agent_settled`. 0.5.20 form kept: only when the latest eligible assistant text was dropped, `showPreCompactionMessage` from the config file, idempotent per compaction.
- `hooks/boundary-compactions.ts` (new, task 4.29): `BOUNDARY_MARKER`, `isBoundaryCompaction`, `onBoundaryCompactions(pi, name, work)` (registers `agent_start` baseline, `turn_start`, `agent_settled`; runs `work` once per persisted marker compaction; compactions present when a session is first seen are never replayed).
- `hooks/compaction-context.ts` (task 4.30): unchanged. `registerCompactionContextHook` registers `pi.on("context", …)`; the binder makes it the chassis `context` consumer (test: `context-replay-chassis.test.ts`).
- `hooks/compact-failed.ts`: unchanged (its `autoCompactionController` reset is now a defensive no-op; the `compactInFlight` reset still serves persisted `pause`).

## pi-vendor (task 4.27)

`pi-vendor/` holds the copies of pi code the package root does not export (design B5). Source of every copy: the installed pi **1.8.0** (`node_modules/@earendil-works/pi-coding-agent/dist`). Imports only root-exported pi symbols (`buildSessionProjection`, `sessionEntryToContextMessages`, `estimateTokens`, `calculateContextTokens`, `DEFAULT_COMPACTION_SETTINGS`, types) plus pi-ai's root `getCurrentSystemMessage`; checked by `static-check.test.ts` (3.1).

| File | Copied from | What |
|---|---|---|
| `pi-vendor/prepare-compaction.ts` | `dist/core/compaction/compaction.js` | `prepareCompaction` and its private helpers: `findProjectedCutPoint`, `extractFileOperations`, `estimateProjectedContextTokens`, `getMessagesFromProjectedEntryForCompaction`, `isProjectedTurnStart`/`findProjectedTurnStartIndex`, `isCutPointMessage`/`isTurnStartMessage`, `estimateContextTokens`; its own `CompactionPreparation` type (pi's is not root-exported) |
| `pi-vendor/file-ops.ts` | `dist/core/compaction/utils.js` | `createFileOps`, `extractFileOpsFromMessage` (+ `addFileOp`) |
| `pi-vendor/compaction-settings.ts` | `dist/core/settings-manager.js` (`getCompactionSettings`, `getCompactionTokenSetting`) | per-field resolution (model override → ordinary setting → default; invalid values throw as in pi) over the public `pi.getSettings()` instead of a second `SettingsManager` |

Differences, recorded per task 4.27:

- The design (written against pi 1.7.0) says `estimateProjectedContextTokens` sizes `toolsAdded` system deltas (compaction.js:213). On the installed 1.8.0 that sizing is the `system` case of the root-exported `estimateTokens` (`sections` and `toolsAdded`, :~205-215, so no copy is needed), and `estimateProjectedContextTokens` (:137) replays the system messages with pi-ai's root `getCurrentSystemMessage(projection.messages)` before sizing the current one. The vendored copy follows 1.8.0. The line numbers the design cites for the helpers (`prepareCompaction` :612, `findProjectedCutPoint` :558, `extractFileOperations` :16, `getMessagesFromProjectedEntryForCompaction` :47, `estimateProjectedContextTokens` :137) match 1.8.0.
- `extractFileOpsFromMessage` (`utils.js:17`) also records the nested calls kept on a codemode tool result (`message.nestedCalls.calls`); the copy keeps that.
- 1.3.0's `compaction.js` is not available offline, so the 1.8.0-vs-1.3.0 diff the task asks for could not be produced; the 1.8.0 source is copied as is. Drift is caught by `preparation-parity.contract.test.ts` (six branch shapes, deep-equal against pi's real `session_before_compact` preparation), which runs on every pi bump.
- Re-vendor procedure: copy the new `compaction.js` / `utils.js` / `settings-manager.js` logic over these three files, update the headers and the version in `NOTICE`, run the parity test.
- Types: `CompactionSettings` has optional token fields in the schema, pi always resolves numbers; the vendored `prepareCompaction` falls back to `DEFAULT_COMPACTION_SETTINGS.keepRecentTokens` only to satisfy the type.

## Not ported: unreferenced upstream helpers

`tests/vcc-support/{load-session,real-sessions}.ts` are referenced by no upstream test or source at 0.5.20 or 0.6.0 (dead helpers for local real-session runs); dropped so the dead-code ratchet (`knip`) stays flat.

## Names kept for upstream path parity

`commands/blackhole-export.ts` keeps its upstream file name (path-for-path cherry-picks, B1); `index.ts` imports `./commands/blackhole-export.js`, the only remaining `/blackhole` text in non-test sources besides provenance headers. User-facing names are `/context export` and `--context-export`.

## Test port

Upstream tests of kept modules: 167 (193 minus 26 of dropped modules). The list is in `__tests__/upstream-test-list.ts`. Ported: 160; not ported: 7 (below). vitest 5.1 → 4: no idiom needed porting beyond the items below.

Changes made to ported tests (no assertion weakened to reach green; assertions that exercised a dropped module were removed with it):

- All: `../src/<x>` → `../<x>`; relative imports end in `.js`.
- `setup.ts`, `agent-dir-guard.ts`: ported unchanged (imports only); `setup.ts` registered via `setupFiles` in `packages/context-manager/vitest.config.ts` (upstream `testTimeout: 10000` also carried over).
- `agent-context.test.ts`: tests of `supportsTranscriptSystemMessages` and `buildLegacyAgentContext` removed with the legacy branch.
- `append-config.test.ts`, `config.test.ts`: modal-loader (`pi-base/blackhole-settings`) assertions removed, file-loader assertions kept; `saveUnifiedConfig`/`saveUnifiedConfigScoped` tests removed with the writers.
- `config-simplification.test.ts`: `saveUnifiedConfig`/`scaffoldConfig` describes removed with the writers.
- `lazy-command-imports.test.ts`: `settings`/`configure`/`changelog` cases removed; `getArgumentCompletions("set")` became `("clean")`, `handler("settings extra")` became `("cleanup extra")`.
- `example-config-completeness.test.ts`: reads `fixtures/example-config.json` (copied from upstream repo root).
- `test-environment.test.ts`, `pi-extension-api.test.ts`: child-process paths (vitest/tsc binary, fixture path, cwd) resolved from the package dir; `--ignoreConfig` (unknown to the repo's TypeScript 5.9) replaced by running tsc from the OS temp dir.
- `fixtures/pi-extension-api.ts`: the double gains `appendUsage` (required `ExtensionAPI` member in pi 1.8.0).
- `om-ledger-robust.test.ts`, `projection.test.ts`, `render-summary.test.ts`: `.map(observationToSummaryLine)` became `.map((item) => observationToSummaryLine(item))` (same for reflections): 0.6.0's optional second parameter does not type-check as a map callback, and the fork type-checks its tests.
- `fixtures/session.ts`: `observationsRecordedEntry` accepts `coversFromId` (type only; `observer-system-entry-exclusion.test.ts` passes it).
- `consolidation-stale-runtime.test.ts`: imports `vi` from `vitest` (upstream relied on `globals: true`).
- `provider-stream.test.ts`: global symbol renamed.
- `append-before-compact.test.ts`: the "real hook cycles retain prefixes…" case gets a 30 s timeout (about 3 s alone, over the 10 s default when the whole project runs in parallel); no assertion changed.

### Not ported tests

| Test | Reason |
|---|---|
| `vitest-agent-dir-isolation.test.ts` | imports the dropped `scaffoldConfig`; its role moved to `agent-dir-isolation.test.ts` (task 1.3a) |
| `config-scaffold.test.ts` | tests `scaffoldConfig`, a config writer not ported (B8: the fork never writes config) |
| `reflection-settings.test.ts` | tests reflection settings through `pi-base/config-manager` (dropped); the file-loader keys are covered by `config.test.ts` |
| `session-start-resilience.test.ts` | asserts the deferred `changelog/migration-notice` import in `index.ts`, removed with `changelog/` |
| `package-manifest.test.ts` | asserts upstream's own `package.json` (host-provided packages, typebox peer `*`); the fork's manifest is `packages/context-manager/package.json` |
| `dependabot-config.test.ts` | asserts upstream's `.github/dependabot.yml` (not part of the fork) |
| `install-config.test.ts` | asserts upstream's `.github/workflows/install.yml` (not part of the fork) |

### Ported tests rewritten for the chassis binding (task 5.9)

- `blackhole-command.test.ts`: now the `/context compact` command (compaction trigger, follow-up prompt, manual-mode pending flush, host refusals as information). Removed with their dropped code: the `configure`/`settings` completion and config-flow cases, the eligibility-probe cases (`getCompactionIneligibility`, design B6); `om-off`/`om-on` moved to `memory-command.test.ts` (`/context memory off|on`).
- `index-factory.test.ts`: asserts the shim wiring (no real `pi.on`/`registerTool`/`registerCommand`, consumers owned by `blackhole`, boundary hooks first) instead of the dropped adapter probe.
- `memory-command.test.ts`, `blackhole-recall.test.ts`, `blackhole-export.test.ts`, `blackhole-export-headless.test.ts`, `pool-consistency.test.ts`, `lazy-command-imports.test.ts`: command names `context memory|recall|export`, flag `context-export`; `lazy-command-imports` drives `cleanup` through `context memory`.

### Ported tests rewritten for the boundary consumer (group 4)

- `compaction-trigger.test.ts`: rewritten with the boundary consumer (`helpers/trigger-rig.ts`). "Compacts" now means the consumer returns a draft (persisted `pause` still calls `ctx.compact`). Removed with the machinery they exercised: the `agent_end` idle-wait loop (issue #31 race, abort on `agent_start`, pressure re-check, session-change-while-waiting), the stale-ctx cases that depended on the deferred loop (re-expressed as stale at the boundary), the inline-adapter classification/warning cases (`InlineCompactionUnavailableError`, `inlineCompactionAdapterStatus`, N4/N5/N8–N11 and the "inline adapter classification" describe) and the host-helper eligibility cases (re-expressed on the vendored `prepareCompaction` and pi's compaction settings). Kept: thresholds, derived thresholds (issue #60), guards, legacy guards, retry math, backoff, non-persisted behaviour, pause behaviour, stale surfacing.
- `auto-compact-permutations.test.ts`: same permutation matrices on the boundary consumer (fire = draft at `agent_before_settle`); the idle-wait/deferral cases were removed with the wait loop.
- `compact-failed.test.ts`: the "pending auto-compaction" integration case (an `agent_end` wait loop aborted by `session_compact_failed`) is replaced by its remaining counterpart (a failed persisted-`pause` `ctx.compact()` clears the in-flight latch).
- New tests (group 4): `boundary-compaction.contract.test.ts`, `boundary-continuation.contract.test.ts`, `subagent-child.contract.test.ts`, `manual-compaction.contract.test.ts`, `post-compaction.contract.test.ts`, `preparation-parity.contract.test.ts` (real `AgentSession`, faux provider; rig `helpers/load-fork.ts`), `boundary-gates.test.ts`, `boundary-draft.test.ts`, `boundary-failure.test.ts`, `context-replay-chassis.test.ts`, `context-compact-command.test.ts`, `boundary.perf.budget.test.ts` (nightly budget lane, named per the repo `*.budget.test.*` convention).

### Fork tests added for v0.6.0 (change: adopt-pi-blackhole-0-6)

- `recall-fork.test.ts` (scoped search, live-context refusal, `/context recall` budget, regex budget, chassis agreement), `observer-system-prompt.contract.test.ts` (system entries and the observer on a real `AgentSession`), `recall-latency.perf.budget.test.ts` (nightly lane). `recall-parity.contract.test.ts` is rewritten on compacted history, because 0.6.0 refuses entries that are still in the window. `upstream-compat.contract.test.ts` gains the `mN` alias case and `boundary-gates.test.ts` the system-entry estimate case.
