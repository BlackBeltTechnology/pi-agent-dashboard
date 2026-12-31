# DOX — scripts

Files in this directory. One row per file. Non-source area (migrated from `docs/file-index-skills-misc.md`; source of truth now here). See change: migrate-file-index-to-agents-tree.

| File | Purpose |
|------|---------|
| `_windows-introspection-probe.ts` | Probe child for Windows introspection smoke. Imports real… → see `_windows-introspection-probe.ts.AGENTS.md` |
| `announce-release.mjs` | Manual Discord re-announce of a published release, run by `announce-release.yml`. Validates `TAG` (`^v\d+.\d+.\d+(-pre)?$`) before any `gh` call; `gh release view` fail → "not found or still a draft"; refuses draft/prerelease; unset `DISCORD_WEBHOOK_URL` → skip exit 0; posts via `discord-release-announce.mjs` (exit code propagates). Webhook env-only, never on argv. Tests `__tests__/announce-release.test.mjs`. See change: release-pipeline-followups-0-12. |
| `assert-bundled-plugins-published.mjs` | Gate #X17. → see `assert-bundled-plugins-published.mjs.AGENTS.md` |
| `assert-runtime-release.mjs` | Release shape check #X16. → see `assert-runtime-release.mjs.AGENTS.md` |
| `build-plugin-client.mjs` | `build|prepack|postpack <pkgDir>`. Builds first-party plugin `dist/client/` with SDK preset (entry = manifest `client`, lazy chunk per claim `module`, utilities CSS). `prepack` rewrites packed claim `module` src→`./dist/client/<name>.js` (backup `package.json.prepack-backup`, `postpack` restores); workspace manifest unchanged. Exports `lazyModulesOf`, `rewriteManifest`. See change: externalize-flows-and-subagents (6.1). |
| `build-runtime-canary.mjs` | Builds the runtime canary fixture + variants with the SDK preset. → see `build-runtime-canary.mjs.AGENTS.md` |
| `build-claude-plugin-zip.mjs` | Zips `packages/claude-plugin/` (manifest at zip root) to… → see `build-claude-plugin-zip.mjs.AGENTS.md` |
| `build.sh` | Type-check + build dashboard. Flags: --check-only (tsc --noEmit only), --client-only (Vite build only). Auto-runs npm install if node_modules absent. |
| `build-runtime-asset.mjs` | Per-platform runtime asset. → see `build-runtime-asset.mjs.AGENTS.md` |
| `check-advisory-triage.mjs` | → `check-advisory-triage.mjs.AGENTS.md` |
| `check-budget-assertions.mjs` | Blocking budget assertion guard (ci.yml, ship-it step 4.4, `npm test` wrapper; `--warn` = diagnostic mode). → see `check-budget-assertions.mjs.AGENTS.md` |
| `check-budget-lane.mjs` | Blocking budget-lane check (ci.yml + `npm test`). → see `check-budget-lane.mjs.AGENTS.md` |
| `check-client-sinks.mjs` | Client sink guard. → see `check-client-sinks.mjs.AGENTS.md` |
| `check-conventions.mjs` | Deterministic half of the ship gate, run by `ship-it` step 4.4. → see `check-conventions.mjs.AGENTS.md` |
| `check-e2e-fixture-import.mjs` | Guard: every `tests/e2e/*.spec.ts` MUST import `test` from `./fixtures.js`… → see `check-e2e-fixture-import.mjs.AGENTS.md` |
| `check-fixed-tick-waits.mjs` | Fixed-tick wait guard, run by ci.yml (standalone step) + ship gate. → see `check-fixed-tick-waits.mjs.AGENTS.md` |
| `check-golden-immutability.mjs` | Golden immutability gate. `--base <ref>` (default `$GOLDEN_BASE`/`origin/develop`) `--head <ref>`/`--worktree` `--root`. Fails: base golden case id changed/removed and not in `alias-parity.divergences.json` (reason 1-4); `assert-golden.ts` / `alias-parity.json` changed or deleted (creation ok); divergence reason ∉ 1-4. Exit 0/1/2. CI step on PRs; `npm run check:goldens`. See change: extract-roles-from-core (task 1.13). |
| `check-kb-dist-fresh.mjs` | CI gate (ci.yml, ship-it 4.4-adjacent): recomputes kb srcHash+tsconfigHash vs the committed… → see `check-kb-dist-fresh.mjs.AGENTS.md` |
| `check-loader-neutral-source.mjs` | Loader-neutral source gate (AST; server scope). → see `check-loader-neutral-source.mjs.AGENTS.md` |
| `check-mockups.mjs` | → `check-mockups.mjs.AGENTS.md` |
| `check-pi-settings-paths.mjs` | Guard, run by ci.yml: no machine-specific path or empty resource filter in committed `.pi/settings.json`… → see `check-pi-settings-paths.mjs.AGENTS.md` |
| `check-flows-boundary.mjs` | Tree-wide gate: flows/subagents plugin ids as quoted literals, `/api/plugins/flows|subagents`, `flows.run`, `architect-prompt`, `toolCalls.agent`/`toolAgent`/`agent` key in a `toolCalls` default, `flows_control` outside `packages/{flows,subagents}-plugin` `src`. Exempt: tests, generated, i18n. Allowlist rows need a reason; stale rows warn. Wired: `npm test`, `check:flows-boundary`, ship-it 4.4, removal-tree CI. See change: externalize-flows-and-subagents. |
| `check-plugin-boundary.mjs` | Core/plugin import + plugin-literal ratchet (`--strict`, `--debt-base`, unique ids) for `ship-it` step 4.4 + `npm run… → see `check-plugin-boundary.mjs.AGENTS.md` |
| `check-slow-tier-lane.mjs` | Blocking slow-tier lane check (ci.yml `ci` job, after budget lane). → see `check-slow-tier-lane.mjs.AGENTS.md` |
| `check-subagent-boundary.mjs` | Tree-wide gate over `packages/{extension,server,shared,client,dashboard-plugin-runtime}/src`: D9… → see `check-subagent-boundary.mjs.AGENTS.md` |
| `codeql-anchor/plugin-routes.mjs` | → `codeql-anchor/plugin-routes.mjs.AGENTS.md` |
| `e2e-plugin-lane.sh` | Plugin E2E lanes: `runtime` (pack both plugins, removal-tree harness, `pi-package` install, trust+restart+pin, run specs) / `absent` (removal tree, neither plugin). Always tears down; `PI_LANE_PIN`, `PI_LANE_KEEP`, `PI_LANE_SKIP_BUILD`. See change: externalize-flows-and-subagents. |
| `host-api-surface.mjs` | Host API surface snapshot + bump gate. `--write` regenerates… → see `host-api-surface.mjs.AGENTS.md` |
| `check-skill-frontmatter.mjs` | Skill frontmatter guard, run by ci.yml. Exit non-zero iff >=1 error; warnings never fail. → see `check-skill-frontmatter.mjs.AGENTS.md` |
| `check-vendor-specifiers.mjs` | Static specifier guard for the vendored relay: every import under `relay/vendor/` mus… → see `check-vendor-specifiers.mjs.AGENTS.md` |
| `codeql-local.mjs` | Local CodeQL ratchet, `ship-it` 4.4b: snapshot → analyse → baseline ratchet (`codeql-baseline.json`). → see `codeql-local.mjs.AGENTS.md` |
| `commit-windows-parity.sh` | Stages and commits fix-windows-server-parity + consolidate-platform-handlers… → see `commit-windows-parity.sh.AGENTS.md` |
| `discord-release-announce.mjs` | Full release notes → Discord webhook. → see `discord-release-announce.mjs.AGENTS.md` |
| `dox-byte-gate.mjs` | AGENTS.md byte-cap gate for `ship-it` step 4.4. Filters `kb dox lint --json` to `kind:"over-threshold"` +… → see `dox-byte-gate.mjs.AGENTS.md` |
| `fix-pty-permissions.cjs` | Postinstall: fix node-pty spawn-helper execute permissions |
| `generate-plugin-registry.mjs` | Standalone generator for packages/client/src/generated/plug… → see `generate-plugin-registry.mjs.AGENTS.md` |
| `generate-runtime-lock.mjs` | Server lock gen. → see `generate-runtime-lock.mjs.AGENTS.md` |
| `lint-runtime-lock.mjs` | `--version X [--lock F]`: runs the bundle's `rebaseRuntimeLock` over the… → see `lint-runtime-lock.mjs.AGENTS.md` |
| `i18n-lint.mjs` | Hardcoded-UI-string lint. → see `i18n-lint.mjs.AGENTS.md` |
| `i18n-parity.mjs` | Catalog parity gate: every key in the union of zh-CN (`i18n-zh-CN.ts`) + hu + plugin catalogs exists in each. → see `i18n-parity.mjs.AGENTS.md` |
| `rebuild-and-restart.sh` | Build → verify served client → `pi-dashboard restart` → `npm run reload`. → see `rebuild-and-restart.sh.AGENTS.md` |
| `rebuild-restart.sh` | Build (+ optional `--check` tsc) → verify served client (`node scripts/sync-served-client.mjs`) →… → see `rebuild-restart.sh.AGENTS.md` |
| `refresh-vendor.mjs` | Owns the vendored-relay refresh: copy → verify upstream (in memory, before any write) → patch → rehash. → see `refresh-vendor.mjs.AGENTS.md` |
| `site-drift-decision.mjs` | Decision script of `.github/workflows/site-drift-check.yml`: live… → see `site-drift-decision.mjs.AGENTS.md` |
| `slow-tier-args.mjs` | Slow-tier manifest → `vitest run` `--exclude` args (`test:parallel`), `--list` (`test:slow`). → see `slow-tier-args.mjs.AGENTS.md` |
| `stage-runtime-canary.mjs` | Stages runtime canary for the harness. → see `stage-runtime-canary.mjs.AGENTS.md` |
| `sync-claude-plugin.mjs` | Derives the control skill's `references/api-reference.md` from the extension… → see `sync-claude-plugin.mjs.AGENTS.md` |
| `sync-served-client.mjs` | Resolves the served destination via the SERVER's `resolveStaticClientDir`… → see `sync-served-client.mjs.AGENTS.md` |
| `heap-probe.mjs` | CDP heap probe for a RUNNING dashboard: `SIGUSR1`s the pid (from `--pid` or `/api/health`), attaches to… → see `heap-probe.mjs.AGENTS.md` |
| `lib-jiti-scope.mjs` | Discovery rule + AST detector behind the `jiti-cjs-transpile-safety` gate. Scope is a DERIVED RULE… → see `lib-jiti-scope.mjs.AGENTS.md` |
| `lib/kb-engine-fingerprint.mjs` | Repo-facing re-export of `packages/kb/bin/lib/engine-fingerprint.mjs` (the… → see `lib/kb-engine-fingerprint.mjs.AGENTS.md` |
| `lib/plugin-boundary-env.mjs` | `gateArgsFromEnv`: `PLUGIN_BOUNDARY_STRICT`/`PLUGIN_BOUNDARY_BASE` → plugin-boundary gate args (fail closed). → see `lib/plugin-boundary-env.mjs.AGENTS.md` |
| `lib/runtime-release.mjs` | Runtime release shared helpers. → see `lib/runtime-release.mjs.AGENTS.md` |
| `lib/smoke-spawn-session.mjs` | Test helper: connects dashboard browser WS (`/ws`), sends spawn_session for cwd, waits for… → see `lib/smoke-spawn-session.mjs.AGENTS.md` |
| `lib/split-publish-tarballs.mjs` | Splits packed tarballs for the standalone smoke: root dependency closure vs separately published packages, each with its non-private workspace deps outside the closure (`siblings`). |
| `knip-config.mjs` | Derives Knip entry points from the project's own manifest conventions and fails when `knip.json` does not… → see `knip-config.mjs.AGENTS.md` |
| `knip-ratchet.mjs` | Per-class dead-code ratchet for `ship-it` step 4.4 and the nightly job. → see `knip-ratchet.mjs.AGENTS.md` |
| `tsc7-context-manager.mjs` | Type-checks `packages/context-manager` (kernel + blackhole fork + tests) against real pi types via `tsc7.mjs -p packages/context-manager/tsconfig.check.json`. Root program cannot: `packages/extension/src/pi-env.d.ts` shadows pi types. Run by `npm run lint` and `quality:changed`. Prints `tsc7-context-manager: ok`. Fails closed: any compiler stderr, diagnostic without file location, or error exit without located diagnostic → exit 1 + compiler output. See change: context-manager-blackhole-fork, upgrade-typescript-7. |
| `tsc7.mjs` | Single wrapper for the TypeScript 7 compiler (`typescript-7` = npm alias of `typescript@7.1.2`). → see `tsc7.mjs.AGENTS.md` |
| `windows-forbidden-subjects-smoke.ts` | Windows-only smoke (`_smoke.yml` Windows leg): `forbiddenG… → see `windows-forbidden-subjects-smoke.ts.AGENTS.md` |
| `z-layer-lint.mjs` | Overlay z-index ratchet (spec overlay-layering). Freezes raw numeric `z-[NNNN]`/`z-<n>` in… → see `z-layer-lint.mjs.AGENTS.md` |
| `z-layer-baseline.json` | Frozen baseline for `z-layer-lint.mjs` — the current raw-z occurrences (Tier-B inline popovers +… → see `z-layer-baseline.json.AGENTS.md` |
| `make-removal-tree.mjs` | Builds the removal tree: temp copy (`git ls-files -co`) without `packages/{flows,subagents}-plugin`; drops their `client/package.json` deps + `server/package.json#piDashboard.bundledPlugins` entries; regenerates the plugin registry with this checkout's runtime; `pnpm install --lockfile-only`. CLI `--out <dir> --skip-lockfile --keep-registry`, prints the tree path. Exports `makeRemovalTree`, `dropClientDeps`, `dropBundledPlugins`. Used by the on-demand `absent`/`runtime` E2E lanes (`e2e-plugin-lane.sh`); no per-PR CI job. See change: externalize-flows-and-subagents (D9, task 5.7). |
| `maybe-patch-package.cjs` | postinstall guard: runs patch-package only when module resolvable + patches/ dir exists. → see `maybe-patch-package.cjs.AGENTS.md` |
| `merge-latest-yml.py` | Merges per-arch `latest-mac.yml` / Windows `latest.yml` update-metadata legs (x64-first `.exe` order) + `--verify` of merged Windows `latest.yml`… → see `merge-latest-yml.py.AGENTS.md` |
| `measure-replay-compaction.mjs` | Measures the `compact-warm-replay-stream` (#399) win: events / bytes /… → see `measure-replay-compaction.mjs.AGENTS.md` |
| `measure-live-bandwidth.mjs` | Live `/ws` traffic of a headless tab that opened up to N sessions: decoded + wire bytes/s, `message_update` by sub-type; `--declare` adds a second socket sending `visible_transcripts`. Local proof or `PI_DASHBOARD_TOKEN` mints the ws ticket; run on the server's host. Manual, not a CI gate. See change: reduce-live-stream-bandwidth. |
| `migrate-child-process-imports.sh` | One-shot sed migration: rewrites `from "node:child_process"` to platform/exec wrapper. → see `migrate-child-process-imports.sh.AGENTS.md` |
| `mutation-harness.mjs` | Manifest-driven mutation runner for the promise-rule ladder: breaks a covered… → see `mutation-harness.mjs.AGENTS.md` |
| `mutation-journal-global-setup.mjs` | Root-level vitest `globalSetup` (registered in the ROOT `v… → see `mutation-journal-global-setup.mjs.AGENTS.md` |
| `nightly-verdaccio-publish.mjs` | Nightly Verdaccio publish: bump every non-private workspace + root t… → see `nightly-verdaccio-publish.mjs.AGENTS.md` |
| `nightly-verdaccio-serve.mjs` | Start an ephemeral Verdaccio as a detached background service (spawn… → see `nightly-verdaccio-serve.mjs.AGENTS.md` |
| `pack-jolteon.mjs` | Cross-OS helper for `.github/workflows/jolteon-runtime.yml`. CLI `check-sha` (env `UPSTREAM_SHA` 40-hex, exit 1), `pack --src --target --platform --arch --notices --out` (built-in ustar+gzip, members at root `jolteon`/`jolteon.exe` 0755, `LICENSE`, `OFL.txt` (upstream `OFL*` or `fonts/**/*licen[cs]e*`, fails if absent), `THIRD-PARTY-LICENSES.html`; writes `jolteon-<version>-<platform>-<arch>.tar.gz` + `.sha512`), `verify --dir` (re-hash per `RUNTIME_ASSET_TARGETS` pair, single version; `version=`/`tag=` → `$GITHUB_OUTPUT`). Exports `SHA_RE`, `VERSION_RE`, `checkSha`, `deriveVersion` (`<crate ver>-g<sha7>`, no `+`), `releaseTag`, `assetName`, `tarGz`, `pack`, `verifyDir`. Tested by `packages/shared/src/__tests__/jolteon-workflow-contract.test.ts`. See change: add-sculta-modelling. |
| `jolteon-runtime/` | cargo-about inputs for Jolteon notices: `about.toml` (accepted licences), `about.hbs` (HTML template). → see `jolteon-runtime/AGENTS.md`. See change: add-sculta-modelling. |
| `pin-companion.mjs` | `node scripts/pin-companion.mjs <sculta\|jolteon> <version>`: downloads every companion asset, sha512 SRI, lists tar members vs allowlist, asserts ≤ `MAX_ENTRIES` (read from `packages/blender/src/tar.ts`), checks `required`, prints `<RUNTIME>_PIN: CompanionPin` TS to stdout (diagnostics stderr). Output committed to `packages/blender/src/<runtime>/pin.ts`. Jolteon asset name assumed `jolteon-<version>-<platform>-<arch>.tar.gz`. See change: add-sculta-modelling. |
| `plugin-boundary-allowlist.json` | Ratcheting `(from, to)` edge rows + counted `pluginLiteralRows` (seeded `fix` debt) for `check-plugin-boundary.mjs`: 76 seed rows, each… → see `plugin-boundary-allowlist.json.AGENTS.md` |
| `probe-harness-memory.mjs` | Out-of-band harness memory probe (host side): `docker exec` reads cgroup v2… → see `probe-harness-memory.mjs.AGENTS.md` |
| `prune-memory-backups.mjs` | Recurring maintenance: trims `~/.pi/agent/pi-hermes-memory/`. Deletes all `sessions.db.corrupt-*` (incl. → see `prune-memory-backups.mjs.AGENTS.md` |
| `prune-orphan-worktrees.ts` | One-shot: `rm -rf` orphan `.worktrees/*` husk dirs (on disk, absent from `git… → see `prune-orphan-worktrees.ts.AGENTS.md` |
| `patch-vendor-specifiers.mjs` | Rewrites the vendored relay's playwright-internal specifiers to package-relative `shi… → see `patch-vendor-specifiers.mjs.AGENTS.md` |
| `reload-all.sh` | Build bridge + reload all pi sessions Inline per-request proof mint (byte-identical to shared `mintProof`,… → see `reload-all.sh.AGENTS.md` |
| `repair-main-specs.mjs` | Structural repair of corrupted `openspec/specs/**/spec.md`. → see `repair-main-specs.mjs.AGENTS.md` |
| `repair-meta-source.mjs` | Removes `source: "dashboard"` from every `~/.pi/agent/sessions/**/*.meta.json`. Atomic tmp+rename. → see `repair-meta-source.mjs.AGENTS.md` |
| `rerun-failed-tests.mjs` | Release-gate rerun-once (`publish.yml` ci-checks: `pnpm test || node scripts/rerun-failed-tests.mjs`). `selectRerunFiles(report, root, max=MAX_RERUN_FILES=5)` reads `test-results/vitest.json` failed files; re-runs only them once via `pnpm run test:parallel`, then the skipped `test:real-process`. Refuses (exit 1) on no report / no failed file / > 5 files; each re-run file → `::warning`. v0.12.0: full-suite gate hit 7 distinct timing flakes in 4 runs. Test: `__tests__/rerun-failed-tests.test.mjs`. PR mode (`--start-record`, `--pull-request --shard --exit-code`): ≤3 unchanged files, record. See change: prevent-flaky-tests. |
| `run-core-without-roles.mjs` | A11 core-without-roles run (CI step "Core without roles"): moves `packages/roles-plugin` + its `node_modules` link to a tmp stash, runs `npx vitest run` on `CORE_FILES` (core alias-seam tests incl. `extension/src/__tests__/model-resolve-core-without-roles.test.ts`) with `PI_DASHBOARD_CORE_WITHOUT_ROLES=1`, restores in `finally` + on SIGINT/SIGTERM. Exit = vitest's (2 when the plugin dir is missing). Root `vitest.config.ts` lists roles-plugin via `ifPresent`. See change: extract-roles-from-core (8.2, 8.7). |
| `runtime-e2e-registry.mjs` | E2E registry fixture. → see `runtime-e2e-registry.mjs.AGENTS.md` |
| `sanitizer-install-smoke.mjs` | Standalone-smoke step (`test-standalone-npm-install.{sh,ps1}`): sanitizes one SVG with the installed server's `isomorphic-dompurify` in its own process, logs the `@napi-rs/canvas` version. See change: upgrade-server-libs. |
| `seed-sessions-window.mjs` | E2E-only seed: writes >120 ended session `.meta.json`/`.jsonl` records across… → see `seed-sessions-window.mjs.AGENTS.md` |
| `seed-settings-compaction.mjs` | E2E-only seed: writes `compaction.keepRecentTokens` (default 1) into pi… → see `seed-settings-compaction.mjs.AGENTS.md` |
| `seed-settings-default-model.mjs` | Seeds pi `settings.json` with SPLIT `defaultProvider`+`def… → see `seed-settings-default-model.mjs.AGENTS.md` |
| `select-affected-tests.mjs` | Affected-test selector CLI → see `select-affected-tests.mjs.AGENTS.md` |
| `test-selection/` | Selector modules + data. → see `test-selection/AGENTS.md` |
| `settings-kit-baseline.json` | Shrink-only baseline for `settings-kit-guard.mjs`: `{counts}` map `<file>::<kind>` → count. → see `settings-kit-baseline.json.AGENTS.md` |
| `settings-kit-guard.mjs` | Settings-kit ratchet (design D7): scans every `.tsx` under each `settings-section` claim dir… → see `settings-kit-guard.mjs.AGENTS.md` |
| `spec-collateral.mjs` | Thin wrapper over `packages/openspec-pipeline` `spec-collateral` (imports `dist/spec-collateral.js`; re-exports its pure functions; exit 0/2, never 1). → see `spec-collateral.mjs.AGENTS.md` |
| `sync-vendored.mjs` | Generates `packages/openspec-pipeline/src/vendored/*` from `packages/shared/src` (`openspec-dependencies.ts`, dependency types of `types.ts`, `worktree-init-hook.ts`, `local-credential-proof.ts`) and `packages/electron/src/lib/vendored/trust-store.ts` (from `packages/openspec-pipeline/src/trust-store.ts`). `--check` exits 1 naming each drifted vendored file; `--src <dir>` / `--out <dir>` / `--trust-src <dir>` / `--electron-out <dir>` overrides (`--out` alone skips the Electron copy). Header line 1: `/* GENERATED by scripts/sync-vendored.mjs from <path> — do not edit */`. See change: add-portable-openspec-pipeline, dashboard-grant-pipeline-trust. |
| `split-large-agents.mjs` | One-off Node script. Splits over-large directory `AGENTS.md` file-based. → see `split-large-agents.mjs.AGENTS.md` |
| `stop-dashboard.sh` | Stops pi-dashboard server. Reads port from ~/.pi/dashboard/config.json (default 8000); lsof -ti :PORT; SIGTERM, SIGKILL fallback after 5s. |
| `flows-boundary-allowlist.json` | `{file, pattern, reason}` rows for `check-flows-boundary.mjs`. One row: catalog data `recommended-extensions.ts` `dashboardPlugin: "subagents"`. See change: externalize-flows-and-subagents. |
| `subagent-boundary-allowlist.json` | `{file, pattern, reason}` rows forgiving a hit line for `check-subagent-boundary.mjs`. → see `subagent-boundary-allowlist.json.AGENTS.md` |
| `sync-versions-spec.js` | Pure helper extracted from sync-versions.js for unit tests. → see `sync-versions-spec.js.AGENTS.md` |
| `sync-versions.js` | Post-bump release helper. Reads every workspace `package.json`, enforces lockstep versions, rewrites every… → see `sync-versions.js.AGENTS.md` |
| `test-standalone-npm-install-docker.sh` | Docker smoke: packs workspaces + root, launches clean Linu… → see `test-standalone-npm-install-docker.sh.AGENTS.md` |
| `test-standalone-npm-install.ps1` | Windows port of standalone-npm-install smoke. Packs workspaces… → see `test-standalone-npm-install.ps1.AGENTS.md` |
| `test-standalone-npm-install.sh` | Bash standalone-install smoke: packs workspaces, installs tarballs into… → see `test-standalone-npm-install.sh.AGENTS.md` |
| `theme-token-baseline.json` | Shrink-only baseline for `theme-token-guard.mjs`: `{fallback,undeclared,accentText}` maps. → see `theme-token-baseline.json.AGENTS.md` |
| `theme-token-guard.mjs` | Three-arm theme-token ratchet: fallback-form, undeclared colour token, accent-as-text. → see `theme-token-guard.mjs.AGENTS.md` |
| `verify-published-imports.mjs` | Publish-correctness checker, run by ci.yml. For every non-private… → see `verify-published-imports.mjs.AGENTS.md` |
| `verify-plugin-install-load.mjs` | Dynamic install-load check: pack → install OUTSIDE the rep… → see `verify-plugin-install-load.mjs.AGENTS.md` |
| `verify-docker-plugin-load.mjs` | Required Docker gate (X12): boot the image and assert the browser plugin loaded, with no alias crutch. → see `verify-docker-plugin-load.mjs.AGENTS.md` |
| `verify-lockfile-versions.mjs` | Sanity gate after `pnpm install --lockfile-only` in `publish.yml` (`tag-and-push`) + `_electron-build.yml`. → see `verify-lockfile-versions.mjs.AGENTS.md` |
| `verify-release-deps.mjs` | Pre-release dependency-shape gate. RULES assert server declares jiti… → see `verify-release-deps.mjs.AGENTS.md` |
| `vitest.config.ts` | Vitest config for repo-root /scripts project. Includes scripts/__tests__/**/*.test.mjs, node env, forks pool,… → see `vitest.config.ts.AGENTS.md` |
| `windows-liveness-smoke.ts` | Windows boot-parent-liveness smoke (CI: `_smoke.yml` standalone-install-smoke-windows). → see `windows-liveness-smoke.ts.AGENTS.md` |
| `windows-introspection-smoke.ts` | Windows introspection smoke driver (CI: `_smoke.yml` standalone-install-smoke-windows). → see `windows-introspection-smoke.ts.AGENTS.md` |
| `test-run.mjs` | Runner behind `npm test` + ci.yml unit shards: slot, calm wait, load record, exit code kept. See change: prevent-flaky-tests. |
| `stress-tests.mjs` | `npm run test:stress` + ci.yml `stress`: changed/named unit tests, ≤10 rounds under load. See change: prevent-flaky-tests. |
| `vitest-outside-errors.mjs` | Vitest reporter: count of errors outside tests → `outside-errors.json`. See change: prevent-flaky-tests. |
| `lib/test-slot.mjs` | Machine-wide slot on `127.0.0.1:28417`, untrusted holder line, gate env settings. See change: prevent-flaky-tests. |
| `lib/machine-load.mjs` | Load parsers, sampler, overload rule. Unknown = `null`. See change: prevent-flaky-tests. |
| `lib/process-tree.mjs` | `startCommand`: own process group, tree stop, SIGKILL watchdog. See change: prevent-flaky-tests. |
| `lib/test-report.mjs` | Report paths, results per file, load during a failed file. See change: prevent-flaky-tests. |
| `lib/load-worker.mjs` | One CPU/disk load process; ends when stdin closes. See change: prevent-flaky-tests. |
